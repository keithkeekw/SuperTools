import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Note } from '@supertools/shared';

export class NoteError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'NoteError';
    this.status = status;
  }
}

const MAX_TITLE_LENGTH = 200;
const MAX_CONTENT_LENGTH = 200_000;
const MAX_TAGS = 20;
const MAX_TAG_LENGTH = 32;

interface NoteRow {
  id: string;
  title: string;
  content: string;
  pinned: number;
  created_at: string;
  updated_at: string;
}

interface NoteTagRow {
  note_id: string;
  tag: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function normalizeTitle(value: unknown): string {
  if (value === undefined) {
    return '';
  }
  if (typeof value !== 'string') {
    throw new NoteError(400, 'Note title must be text.');
  }
  if (value.length > MAX_TITLE_LENGTH) {
    throw new NoteError(400, 'Note title must be 200 characters or fewer.');
  }
  return value;
}

function normalizeContent(value: unknown): string {
  if (value === undefined) {
    return '';
  }
  if (typeof value !== 'string') {
    throw new NoteError(400, 'Note content must be text.');
  }
  if (value.length > MAX_CONTENT_LENGTH) {
    throw new NoteError(400, 'Note content must be 200,000 characters or fewer.');
  }
  return value;
}

function normalizePinned(value: unknown): boolean {
  if (value === undefined) {
    return false;
  }
  if (typeof value !== 'boolean') {
    throw new NoteError(400, 'Pinned must be true or false.');
  }
  return value;
}

function normalizeTags(value: unknown): string[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new NoteError(400, 'Tags must be a list of text values.');
  }

  const tags: string[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (typeof raw !== 'string') {
      throw new NoteError(400, 'Tags must be a list of text values.');
    }
    const tag = raw.trim();
    if (tag.length === 0) {
      continue;
    }
    if (tag.length > MAX_TAG_LENGTH) {
      throw new NoteError(400, 'Tags must be 32 characters or fewer.');
    }
    const key = tag.toLocaleLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      tags.push(tag);
    }
  }

  if (tags.length > MAX_TAGS) {
    throw new NoteError(400, 'A note can have at most 20 tags.');
  }
  return tags;
}

function insertTags(db: DatabaseSync, noteId: string, tags: string[]): void {
  const statement = db.prepare(
    'INSERT INTO note_tags (note_id, tag, position) VALUES (?, ?, ?)',
  );
  tags.forEach((tag, index) => {
    statement.run(noteId, tag, index);
  });
}

function readTags(db: DatabaseSync, noteId: string): string[] {
  const rows = db
    .prepare('SELECT tag FROM note_tags WHERE note_id = ? ORDER BY position ASC')
    .all(noteId) as { tag: string }[];
  return rows.map((row) => row.tag);
}

function rowToNote(row: NoteRow, tags: string[]): Note {
  return {
    id: row.id,
    title: row.title,
    content: row.content,
    tags,
    pinned: row.pinned === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listNotes(db: DatabaseSync): Note[] {
  const rows = db
    .prepare(
      `SELECT * FROM notes
       ORDER BY pinned DESC, updated_at DESC, created_at DESC, id ASC`,
    )
    .all() as unknown as NoteRow[];
  const tagRows = db
    .prepare('SELECT note_id, tag FROM note_tags ORDER BY note_id, position ASC')
    .all() as unknown as NoteTagRow[];

  const tagsByNote = new Map<string, string[]>();
  for (const row of tagRows) {
    const tags = tagsByNote.get(row.note_id) ?? [];
    tags.push(row.tag);
    tagsByNote.set(row.note_id, tags);
  }

  return rows.map((row) => rowToNote(row, tagsByNote.get(row.id) ?? []));
}

export function getNote(db: DatabaseSync, id: string): Note | undefined {
  const row = db.prepare('SELECT * FROM notes WHERE id = ?').get(id) as
    | NoteRow
    | undefined;
  if (!row) {
    return undefined;
  }
  return rowToNote(row, readTags(db, id));
}

export function createNote(db: DatabaseSync, input: unknown): Note {
  if (input !== undefined && !isRecord(input)) {
    throw new NoteError(400, 'Note details must be an object.');
  }
  const record = (input ?? {}) as Record<string, unknown>;
  const title = normalizeTitle(record.title);
  const content = normalizeContent(record.content);
  const pinned = normalizePinned(record.pinned);
  const tags = normalizeTags(record.tags);
  const id = randomUUID();
  const now = new Date().toISOString();

  inTransaction(db, () => {
    db.prepare(
      `INSERT INTO notes (id, title, content, pinned, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(id, title, content, pinned ? 1 : 0, now, now);
    insertTags(db, id, tags);
  });

  return getNote(db, id)!;
}

export function updateNote(db: DatabaseSync, id: string, input: unknown): Note | undefined {
  const current = getNote(db, id);
  if (!current) {
    return undefined;
  }
  if (!isRecord(input)) {
    throw new NoteError(400, 'Note update must be an object.');
  }

  const title = 'title' in input ? normalizeTitle(input.title) : current.title;
  const content = 'content' in input ? normalizeContent(input.content) : current.content;
  const pinned = 'pinned' in input ? normalizePinned(input.pinned) : current.pinned;
  const tags = 'tags' in input ? normalizeTags(input.tags) : current.tags;
  const touchesContent = 'title' in input || 'content' in input || 'tags' in input;
  const updatedAt = touchesContent ? new Date().toISOString() : current.updatedAt;

  inTransaction(db, () => {
    db.prepare(
      `UPDATE notes SET title = ?, content = ?, pinned = ?, updated_at = ?
       WHERE id = ?`,
    ).run(title, content, pinned ? 1 : 0, updatedAt, id);

    if ('tags' in input) {
      db.prepare('DELETE FROM note_tags WHERE note_id = ?').run(id);
      insertTags(db, id, tags);
    }
  });

  return getNote(db, id);
}

export function deleteNote(db: DatabaseSync, id: string): boolean {
  const result = db.prepare('DELETE FROM notes WHERE id = ?').run(id);
  return Number(result.changes) > 0;
}

import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  EmsAttachmentEmbeddingStatus,
  EmsAttachmentExtractStatus,
  EmsEmbeddingStatus,
  EmsNote,
  EmsNoteAttachment,
  EmsNoteSentiment,
  EmsNoteStatus,
  EmsNoteType,
  NewEmsNoteAttachment,
} from '@supertools/shared';
import { getStoredAiSettings } from '../../ai/settings.ts';
import { EmsError } from './repository.ts';

const MAX_NAME_LENGTH = 100;
const MAX_TITLE_LENGTH = 200;
const MAX_BODY_LENGTH = 100_000;
const MAX_ATTACHMENTS = 5;
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

interface NoteTypeRow {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

interface NoteRow {
  id: string;
  employee_id: string;
  note_type_id: string;
  note_type_name: string;
  note_date: string;
  title: string | null;
  body: string;
  sentiment: EmsNoteSentiment;
  status: EmsNoteStatus;
  embedding_status: EmsEmbeddingStatus;
  embedding_error: string | null;
  embedding_model: string | null;
  embedded_at: string | null;
  created_at: string;
  updated_at: string;
}

interface AttachmentMetaRow {
  id: string;
  note_id: string;
  file_name: string;
  mime_type: string;
  size: number;
  extract_status: EmsAttachmentExtractStatus;
  extract_error: string | null;
  embedding_status: EmsAttachmentEmbeddingStatus;
  embedding_error: string | null;
  created_at: string;
}

interface ParsedAttachment {
  name: string;
  mimeType: string;
  data: Buffer;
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

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function rowToNoteType(row: NoteTypeRow): EmsNoteType {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToAttachment(row: AttachmentMetaRow): EmsNoteAttachment {
  return {
    id: row.id,
    name: row.file_name,
    mimeType: row.mime_type,
    size: row.size,
    extractStatus: row.extract_status,
    extractError: row.extract_error,
    embeddingStatus: row.embedding_status,
    embeddingError: row.embedding_error,
    createdAt: row.created_at,
  };
}

// --- Note types -------------------------------------------------------------

function normalizeNoteTypeName(value: unknown): string {
  if (typeof value !== 'string') {
    throw new EmsError(400, 'Note type name is required.');
  }
  const name = value.trim();
  if (name.length === 0) {
    throw new EmsError(400, 'Note type name is required.');
  }
  if (name.length > MAX_NAME_LENGTH) {
    throw new EmsError(400, 'Note type name must be 100 characters or fewer.');
  }
  return name;
}

function noteTypeNameExists(
  db: DatabaseSync,
  name: string,
  excludeId: string,
): boolean {
  const row = db
    .prepare('SELECT id FROM note_types WHERE lower(name) = lower(?) AND id <> ?')
    .get(name, excludeId) as { id: string } | undefined;
  return row !== undefined;
}

export function listNoteTypes(db: DatabaseSync): EmsNoteType[] {
  const rows = db
    .prepare('SELECT * FROM note_types ORDER BY lower(name) ASC, id ASC')
    .all() as unknown as NoteTypeRow[];
  return rows.map(rowToNoteType);
}

export function createNoteType(db: DatabaseSync, input: unknown): EmsNoteType {
  if (!isRecord(input)) {
    throw new EmsError(400, 'Note type name is required.');
  }
  const name = normalizeNoteTypeName(input.name);
  if (noteTypeNameExists(db, name, '')) {
    throw new EmsError(409, 'Note type already exists.');
  }
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO note_types (id, name, created_at, updated_at)
     VALUES (?, ?, ?, ?)`,
  ).run(id, name, now, now);
  const row = db.prepare('SELECT * FROM note_types WHERE id = ?').get(id) as
    | NoteTypeRow
    | undefined;
  return rowToNoteType(row!);
}

export function renameNoteType(
  db: DatabaseSync,
  id: string,
  input: unknown,
): EmsNoteType | undefined {
  const current = db.prepare('SELECT * FROM note_types WHERE id = ?').get(id) as
    | NoteTypeRow
    | undefined;
  if (!current) {
    return undefined;
  }
  if (!isRecord(input)) {
    throw new EmsError(400, 'Note type name is required.');
  }
  const name = normalizeNoteTypeName(input.name);
  if (noteTypeNameExists(db, name, id)) {
    throw new EmsError(409, 'Note type already exists.');
  }
  const now = new Date().toISOString();
  db.prepare(
    'UPDATE note_types SET name = ?, updated_at = ? WHERE id = ?',
  ).run(name, now, id);
  const row = db.prepare('SELECT * FROM note_types WHERE id = ?').get(id) as
    | NoteTypeRow
    | undefined;
  return row ? rowToNoteType(row) : undefined;
}

export function deleteNoteType(db: DatabaseSync, id: string): boolean {
  const current = db.prepare('SELECT id FROM note_types WHERE id = ?').get(id);
  if (!current) {
    return false;
  }
  const usage = db
    .prepare('SELECT COUNT(*) AS count FROM employee_notes WHERE note_type_id = ?')
    .get(id) as { count: number };
  if (usage.count > 0) {
    throw new EmsError(
      409,
      'Cannot delete this note type while notes use it.',
    );
  }
  db.prepare('DELETE FROM note_types WHERE id = ?').run(id);
  return true;
}

// --- Note validation --------------------------------------------------------

function parseNoteDate(value: unknown, required: boolean): string | null {
  if ((value === undefined || value === null) && !required) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new EmsError(400, 'Note date must be a valid DD/MM/YYYY date.');
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new EmsError(400, 'Note date is required.');
  }
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (!match) {
    throw new EmsError(400, 'Note date must be a valid DD/MM/YYYY date.');
  }
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (year < 1900 || year > 9999 || month < 1 || month > 12) {
    throw new EmsError(400, 'Note date must be a valid DD/MM/YYYY date.');
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new EmsError(400, 'Note date must be a valid DD/MM/YYYY date.');
  }
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function normalizeSentiment(value: unknown): EmsNoteSentiment {
  if (typeof value !== 'string') {
    throw new EmsError(400, 'Sentiment must be Positive, Neutral, or Negative.');
  }
  const normalized = value.trim().toLowerCase();
  if (
    normalized === 'positive' ||
    normalized === 'neutral' ||
    normalized === 'negative'
  ) {
    return normalized;
  }
  throw new EmsError(400, 'Sentiment must be Positive, Neutral, or Negative.');
}

function normalizeNoteStatus(value: unknown): EmsNoteStatus {
  if (typeof value !== 'string') {
    throw new EmsError(
      400,
      'Status must be Backlog, Ongoing, Pending, or Completed.',
    );
  }
  const normalized = value.trim().toLowerCase();
  if (
    normalized === 'backlog' ||
    normalized === 'ongoing' ||
    normalized === 'pending' ||
    normalized === 'completed'
  ) {
    return normalized;
  }
  throw new EmsError(
    400,
    'Status must be Backlog, Ongoing, Pending, or Completed.',
  );
}

function normalizeTitle(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new EmsError(400, 'Title must be text.');
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (trimmed.length > MAX_TITLE_LENGTH) {
    throw new EmsError(400, 'Title must be 200 characters or fewer.');
  }
  return trimmed;
}

function normalizeBody(value: unknown): string {
  if (typeof value !== 'string') {
    throw new EmsError(400, 'Note body is required.');
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new EmsError(400, 'Note body is required.');
  }
  if (trimmed.length > MAX_BODY_LENGTH) {
    throw new EmsError(400, 'Note body must be 100,000 characters or fewer.');
  }
  return trimmed;
}

function normalizeNoteTypeId(db: DatabaseSync, value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new EmsError(400, 'Select a valid note type.');
  }
  const id = value.trim();
  const row = db.prepare('SELECT id FROM note_types WHERE id = ?').get(id);
  if (!row) {
    throw new EmsError(400, 'Select a valid note type.');
  }
  return id;
}

function normalizeMimeType(value: unknown): string {
  if (typeof value !== 'string') {
    return 'application/octet-stream';
  }
  const candidate = value.trim().toLowerCase();
  if (
    candidate.length <= 100 &&
    /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/.test(candidate)
  ) {
    return candidate;
  }
  return 'application/octet-stream';
}

function normalizeAttachments(value: unknown): ParsedAttachment[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new EmsError(400, 'Attachments must be a list of files.');
  }
  if (value.length > MAX_ATTACHMENTS) {
    throw new EmsError(400, 'A note can have at most 5 attachments.');
  }
  return value.map((raw) => {
    if (!isRecord(raw)) {
      throw new EmsError(400, 'Attachments must be a list of files.');
    }
    const content = raw as Partial<NewEmsNoteAttachment>;
    if (typeof content.name !== 'string') {
      throw new EmsError(400, 'Attachment must include a file name.');
    }
    const baseName = content.name.trim().split(/[\\/]/).pop() ?? '';
    if (baseName.length === 0) {
      throw new EmsError(400, 'Attachment must include a file name.');
    }
    if (baseName.length > 255) {
      throw new EmsError(400, 'Attachment names must be 255 characters or fewer.');
    }
    if (
      typeof content.dataBase64 !== 'string' ||
      content.dataBase64.length === 0
    ) {
      throw new EmsError(400, 'Attachment file is empty.');
    }
    const data = Buffer.from(content.dataBase64, 'base64');
    if (data.length === 0) {
      throw new EmsError(400, 'Attachment file is empty.');
    }
    if (data.length > MAX_ATTACHMENT_BYTES) {
      throw new EmsError(400, 'Attachments must be 5 MB or smaller.');
    }
    return {
      name: baseName,
      mimeType: normalizeMimeType(content.mimeType),
      data,
    };
  });
}

function normalizeAttachmentIds(value: unknown): string[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value) || value.some((id) => typeof id !== 'string')) {
    throw new EmsError(400, 'Attachment IDs must be a list of text values.');
  }
  return [...new Set(value as string[])];
}

function employeeExists(db: DatabaseSync, employeeId: string): boolean {
  const row = db
    .prepare('SELECT id FROM employees WHERE id = ?')
    .get(employeeId);
  return row !== undefined;
}

// --- Notes ------------------------------------------------------------------

function currentEmbeddingModel(db: DatabaseSync): string | null {
  return getStoredAiSettings(db)?.embeddingModel ?? null;
}

function rowToNote(
  row: NoteRow,
  attachments: EmsNoteAttachment[],
  activeModel: string | null,
): EmsNote {
  return {
    id: row.id,
    employeeId: row.employee_id,
    noteTypeId: row.note_type_id,
    noteTypeName: row.note_type_name,
    noteDate: row.note_date,
    title: row.title,
    body: row.body,
    sentiment: row.sentiment,
    status: row.status,
    embeddingStatus: row.embedding_status,
    embeddingError: row.embedding_error,
    embeddingModel: row.embedding_model,
    embeddedAt: row.embedded_at,
    needsReembed:
      row.embedding_status === 'embedded' &&
      row.embedding_model !== activeModel,
    attachments,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const NOTE_SELECT = `
  SELECT n.*, t.name AS note_type_name
  FROM employee_notes n
  JOIN note_types t ON t.id = n.note_type_id
`;

function readAttachmentsByNote(
  db: DatabaseSync,
  noteIds: string[],
): Map<string, EmsNoteAttachment[]> {
  const result = new Map<string, EmsNoteAttachment[]>();
  if (noteIds.length === 0) {
    return result;
  }
  const placeholders = noteIds.map(() => '?').join(', ');
  const rows = db
    .prepare(
      `SELECT id, note_id, file_name, mime_type, size, extract_status,
              extract_error, embedding_status, embedding_error, created_at
       FROM note_attachments
       WHERE note_id IN (${placeholders})
       ORDER BY created_at ASC, rowid ASC`,
    )
    .all(...noteIds) as unknown as AttachmentMetaRow[];
  for (const row of rows) {
    const list = result.get(row.note_id) ?? [];
    list.push(rowToAttachment(row));
    result.set(row.note_id, list);
  }
  return result;
}

function hydrateNotes(db: DatabaseSync, rows: NoteRow[]): EmsNote[] {
  const attachments = readAttachmentsByNote(
    db,
    rows.map((row) => row.id),
  );
  const activeModel = currentEmbeddingModel(db);
  return rows.map((row) =>
    rowToNote(row, attachments.get(row.id) ?? [], activeModel),
  );
}

export function listEmployeeNotes(
  db: DatabaseSync,
  employeeId: string,
): EmsNote[] | undefined {
  if (!employeeExists(db, employeeId)) {
    return undefined;
  }
  const rows = db
    .prepare(
      `${NOTE_SELECT}
       WHERE n.employee_id = ?
       ORDER BY n.note_date DESC, n.created_at DESC, n.id DESC`,
    )
    .all(employeeId) as unknown as NoteRow[];
  return hydrateNotes(db, rows);
}

export function listNotesForEmployees(
  db: DatabaseSync,
  employeeIds: string[],
): EmsNote[] {
  const allowed = new Set(employeeIds);
  if (allowed.size === 0) {
    return [];
  }
  const rows = db
    .prepare(
      `${NOTE_SELECT}
       ORDER BY n.employee_id ASC, n.note_date DESC, n.created_at DESC, n.id DESC`,
    )
    .all() as unknown as NoteRow[];
  return hydrateNotes(
    db,
    rows.filter((row) => allowed.has(row.employee_id)),
  );
}

export function getNote(db: DatabaseSync, id: string): EmsNote | undefined {
  const row = db
    .prepare(`${NOTE_SELECT} WHERE n.id = ?`)
    .get(id) as NoteRow | undefined;
  if (!row) {
    return undefined;
  }
  return hydrateNotes(db, [row])[0];
}

export function createNote(
  db: DatabaseSync,
  employeeId: string,
  input: unknown,
): EmsNote {
  if (!employeeExists(db, employeeId)) {
    throw new EmsError(404, 'Employee not found.');
  }
  if (!isRecord(input)) {
    throw new EmsError(400, 'Note details must be an object.');
  }
  const noteTypeId = normalizeNoteTypeId(db, input.noteTypeId);
  const noteDate = parseNoteDate(input.noteDate, true)!;
  const title = normalizeTitle(input.title);
  const body = normalizeBody(input.body);
  const sentiment = normalizeSentiment(input.sentiment);
  const status =
    input.status === undefined || input.status === null
      ? 'backlog'
      : normalizeNoteStatus(input.status);
  const attachments = normalizeAttachments(input.attachments);
  const id = randomUUID();
  const now = new Date().toISOString();

  inTransaction(db, () => {
    db.prepare(
      `INSERT INTO employee_notes (
        id, employee_id, note_type_id, note_date, title, body, sentiment,
        status, embedding_status, embedding_error, embedding_model, embedded_at,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, NULL, ?, ?)`,
    ).run(
      id,
      employeeId,
      noteTypeId,
      noteDate,
      title,
      body,
      sentiment,
      status,
      now,
      now,
    );
    insertAttachments(db, id, attachments, now);
  });

  return getNote(db, id)!;
}

function insertAttachments(
  db: DatabaseSync,
  noteId: string,
  attachments: ParsedAttachment[],
  now: string,
): void {
  const statement = db.prepare(
    `INSERT INTO note_attachments (
      id, note_id, file_name, mime_type, size, data, extract_status,
      extracted_text, extract_error, embedding_status, embedding_error,
      embedding_model, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'pending', NULL, NULL, 'pending', NULL, NULL, ?, ?)`,
  );
  for (const attachment of attachments) {
    statement.run(
      randomUUID(),
      noteId,
      attachment.name,
      attachment.mimeType,
      attachment.data.length,
      attachment.data,
      now,
      now,
    );
  }
}

export function updateNote(
  db: DatabaseSync,
  id: string,
  input: unknown,
): EmsNote | undefined {
  const row = db
    .prepare('SELECT * FROM employee_notes WHERE id = ?')
    .get(id) as
    | {
        id: string;
        employee_id: string;
        note_type_id: string;
        note_date: string;
        title: string | null;
        body: string;
        sentiment: EmsNoteSentiment;
        status: EmsNoteStatus;
        created_at: string;
      }
    | undefined;
  if (!row) {
    return undefined;
  }
  if (!isRecord(input)) {
    throw new EmsError(400, 'Note details must be an object.');
  }

  const noteTypeId =
    'noteTypeId' in input
      ? normalizeNoteTypeId(db, input.noteTypeId)
      : row.note_type_id;
  const noteDate =
    'noteDate' in input
      ? parseNoteDate(input.noteDate, true)!
      : row.note_date;
  const title =
    'title' in input ? normalizeTitle(input.title) : row.title;
  const body = 'body' in input ? normalizeBody(input.body) : row.body;
  const sentiment =
    'sentiment' in input
      ? normalizeSentiment(input.sentiment)
      : row.sentiment;
  const status =
    'status' in input ? normalizeNoteStatus(input.status) : row.status;
  const newAttachments = normalizeAttachments(input.attachments);
  const removeIds = normalizeAttachmentIds(input.removeAttachmentIds);

  const existingRows = db
    .prepare('SELECT id FROM note_attachments WHERE note_id = ?')
    .all(id) as { id: string }[];
  const existingIds = new Set(existingRows.map((item) => item.id));
  const validRemoveIds = removeIds.filter((item) => existingIds.has(item));
  const remainingCount = existingRows.length - validRemoveIds.length;
  if (remainingCount + newAttachments.length > MAX_ATTACHMENTS) {
    throw new EmsError(400, 'A note can have at most 5 attachments.');
  }

  const now = new Date().toISOString();
  inTransaction(db, () => {
    db.prepare(
      `UPDATE employee_notes SET
        note_type_id = ?, note_date = ?, title = ?, body = ?, sentiment = ?,
        status = ?, embedding_status = 'pending', embedding_error = NULL,
        embedding_model = NULL, embedded_at = NULL, updated_at = ?
       WHERE id = ?`,
    ).run(noteTypeId, noteDate, title, body, sentiment, status, now, id);

    for (const attachmentId of validRemoveIds) {
      db.prepare(
        'DELETE FROM note_attachments WHERE note_id = ? AND id = ?',
      ).run(id, attachmentId);
    }

    // Remaining attachments will be re-embedded with the note.
    db.prepare(
      `UPDATE note_attachments SET embedding_status = 'pending',
        embedding_error = NULL, embedding_model = NULL, updated_at = ?
       WHERE note_id = ?`,
    ).run(now, id);

    insertAttachments(db, id, newAttachments, now);
    db.prepare('DELETE FROM note_chunks WHERE note_id = ?').run(id);
  });

  return getNote(db, id);
}

export function deleteNote(db: DatabaseSync, id: string): boolean {
  const result = db
    .prepare('DELETE FROM employee_notes WHERE id = ?')
    .run(id);
  return Number(result.changes) > 0;
}

export function getNoteAttachment(
  db: DatabaseSync,
  noteId: string,
  attachmentId: string,
): {
  attachment: { name: string; mimeType: string };
  data: Buffer;
} | undefined {
  const row = db
    .prepare(
      `SELECT file_name, mime_type, data FROM note_attachments
       WHERE id = ? AND note_id = ?`,
    )
    .get(attachmentId, noteId) as
    | { file_name: string; mime_type: string; data: Uint8Array }
    | undefined;
  if (!row) {
    return undefined;
  }
  return {
    attachment: { name: row.file_name, mimeType: row.mime_type },
    data: Buffer.from(row.data),
  };
}

export function markNoteForRetry(
  db: DatabaseSync,
  noteId: string,
): boolean {
  const existing = db
    .prepare('SELECT id FROM employee_notes WHERE id = ?')
    .get(noteId);
  if (!existing) {
    return false;
  }
  const now = new Date().toISOString();
  inTransaction(db, () => {
    db.prepare(
      `UPDATE employee_notes SET embedding_status = 'pending',
        embedding_error = NULL, embedding_model = NULL, embedded_at = NULL,
        updated_at = ?
       WHERE id = ?`,
    ).run(now, noteId);
    db.prepare(
      `UPDATE note_attachments SET embedding_status = 'pending',
        embedding_error = NULL, embedding_model = NULL, updated_at = ?
       WHERE note_id = ?`,
    ).run(now, noteId);
    db.prepare('DELETE FROM note_chunks WHERE note_id = ?').run(noteId);
  });
  return true;
}

export function markAllNotesForReembed(db: DatabaseSync): number {
  const rows = db
    .prepare('SELECT id FROM employee_notes')
    .all() as { id: string }[];
  if (rows.length === 0) {
    return 0;
  }
  const now = new Date().toISOString();
  inTransaction(db, () => {
    db.prepare(
      `UPDATE employee_notes SET embedding_status = 'pending',
        embedding_error = NULL, embedding_model = NULL, embedded_at = NULL,
        updated_at = ?`,
    ).run(now);
    db.prepare(
      `UPDATE note_attachments SET embedding_status = 'pending',
        embedding_error = NULL, embedding_model = NULL, updated_at = ?`,
    ).run(now);
    db.prepare('DELETE FROM note_chunks').run();
  });
  return rows.length;
}

export interface NoteEmbeddingJobRow {
  id: string;
  title: string | null;
  body: string;
  created_at: string;
}

export function getNoteForEmbedding(
  db: DatabaseSync,
  noteId: string,
): NoteEmbeddingJobRow | undefined {
  return db
    .prepare(
      'SELECT id, title, body, created_at FROM employee_notes WHERE id = ?',
    )
    .get(noteId) as NoteEmbeddingJobRow | undefined;
}

export interface AttachmentEmbeddingRow {
  id: string;
  file_name: string;
  data: Uint8Array;
  extract_status: EmsAttachmentExtractStatus;
  extracted_text: string | null;
  extract_error: string | null;
  embedding_status: EmsAttachmentEmbeddingStatus;
}

export function getNoteAttachmentsForEmbedding(
  db: DatabaseSync,
  noteId: string,
): AttachmentEmbeddingRow[] {
  return db
    .prepare(
      `SELECT id, file_name, data, extract_status, extracted_text,
              extract_error, embedding_status
       FROM note_attachments
       WHERE note_id = ?
       ORDER BY created_at ASC, rowid ASC`,
    )
    .all(noteId) as unknown as AttachmentEmbeddingRow[];
}

export function listPendingNoteIds(db: DatabaseSync): string[] {
  const rows = db
    .prepare(
      `SELECT id FROM employee_notes
       WHERE embedding_status = 'pending' OR embedding_status = 'failed'
       ORDER BY updated_at ASC`,
    )
    .all() as { id: string }[];
  return rows.map((row) => row.id);
}

export function listAllNoteIds(db: DatabaseSync): string[] {
  const rows = db
    .prepare('SELECT id FROM employee_notes ORDER BY updated_at ASC')
    .all() as { id: string }[];
  return rows.map((row) => row.id);
}

import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  NewTodoAttachment,
  Todo,
  TodoAttachment,
  TodoPriority,
  TodoProgress,
  TodoStatus,
} from '@supertools/shared';

export class TodoError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'TodoError';
    this.status = status;
  }
}

interface TodoRow {
  id: string;
  title: string;
  notes: string | null;
  todo_date: string | null;
  due_date: string | null;
  priority: TodoPriority;
  status: TodoStatus;
  progress: TodoProgress;
  position: number;
  ems_note_id: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

interface TagRow {
  todo_id: string;
  tag: string;
}

interface AttachmentRow {
  id: string;
  todo_id: string;
  file_name: string;
  mime_type: string;
  size: number;
  data: Uint8Array;
  created_at: string;
}

export interface ParsedAttachment {
  name: string;
  mimeType: string;
  data: Buffer;
}

export interface TodoAttachmentWithData {
  attachment: TodoAttachment;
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

function normalizeTitle(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new TodoError(400, 'Task title is required.');
  }
  const title = value.trim();
  if (title.length > 200) {
    throw new TodoError(400, 'Task title must be 200 characters or fewer.');
  }
  return title;
}

function normalizeNotes(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new TodoError(400, 'Notes must be text.');
  }
  const notes = value.trim();
  if (notes.length === 0) {
    return null;
  }
  if (notes.length > 5000) {
    throw new TodoError(400, 'Notes must be 5,000 characters or fewer.');
  }
  return notes;
}

function isValidDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function normalizeOptionalDate(value: unknown, label: string): string | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value !== 'string' || !isValidDate(value)) {
    throw new TodoError(400, `${label} must be a valid date (YYYY-MM-DD).`);
  }
  return value;
}

function normalizePriority(value: unknown): TodoPriority {
  if (value === undefined) {
    return 'medium';
  }
  if (value === 'high' || value === 'medium' || value === 'low') {
    return value;
  }
  throw new TodoError(400, 'Priority must be high, medium, or low.');
}

function normalizeStatus(value: unknown): TodoStatus {
  if (value === undefined) {
    return 'active';
  }
  if (value === 'active' || value === 'done') {
    return value;
  }
  throw new TodoError(400, 'Status must be active or done.');
}

function normalizeProgress(value: unknown): TodoProgress {
  if (value === undefined) {
    return 'open';
  }
  if (
    value === 'open' ||
    value === 'in_progress' ||
    value === 'pending' ||
    value === 'on_hold'
  ) {
    return value;
  }
  throw new TodoError(
    400,
    'Progress must be Open, In Progress, Pending, or On-Hold.',
  );
}

function normalizeEmsNoteId(db: DatabaseSync, value: unknown): string | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value !== 'string') {
    throw new TodoError(400, 'Linked note ID must be text.');
  }
  const id = value.trim();
  if (id.length === 0) {
    return null;
  }
  const row = db.prepare('SELECT id FROM employee_notes WHERE id = ?').get(id);
  if (!row) {
    throw new TodoError(400, 'Linked note was not found.');
  }
  return id;
}

function normalizeTags(value: unknown): string[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new TodoError(400, 'Tags must be a list of text values.');
  }

  const tags: string[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (typeof raw !== 'string') {
      throw new TodoError(400, 'Tags must be a list of text values.');
    }
    const tag = raw.trim();
    if (tag.length === 0) {
      continue;
    }
    if (tag.length > 32) {
      throw new TodoError(400, 'Tags must be 32 characters or fewer.');
    }
    const key = tag.toLocaleLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      tags.push(tag);
    }
  }

  if (tags.length > 20) {
    throw new TodoError(400, 'A task can have at most 20 tags.');
  }
  return tags;
}

function insertTags(db: DatabaseSync, todoId: string, tags: string[]): void {
  const statement = db.prepare(
    'INSERT INTO todo_tags (todo_id, tag, position) VALUES (?, ?, ?)',
  );
  tags.forEach((tag, index) => {
    statement.run(todoId, tag, index);
  });
}

function readTags(db: DatabaseSync, todoId: string): string[] {
  const rows = db
    .prepare('SELECT tag FROM todo_tags WHERE todo_id = ? ORDER BY position ASC')
    .all(todoId) as { tag: string }[];
  return rows.map((row) => row.tag);
}

const MAX_ATTACHMENTS = 5;
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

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
    throw new TodoError(400, 'Attachments must be a list of files.');
  }
  if (value.length > MAX_ATTACHMENTS) {
    throw new TodoError(400, 'A task can have at most 5 attachments.');
  }

  return value.map((raw) => {
    if (!isRecord(raw)) {
      throw new TodoError(400, 'Attachments must be a list of files.');
    }
    const content = raw as Partial<NewTodoAttachment>;
    if (typeof content.name !== 'string') {
      throw new TodoError(400, 'Attachment must include a file name.');
    }
    const baseName = content.name.trim().split(/[\\/]/).pop() ?? '';
    if (baseName.length === 0) {
      throw new TodoError(400, 'Attachment must include a file name.');
    }
    if (baseName.length > 255) {
      throw new TodoError(400, 'Attachment names must be 255 characters or fewer.');
    }
    if (typeof content.dataBase64 !== 'string' || content.dataBase64.length === 0) {
      throw new TodoError(400, 'Attachment file is empty.');
    }
    const data = Buffer.from(content.dataBase64, 'base64');
    if (data.length === 0) {
      throw new TodoError(400, 'Attachment file is empty.');
    }
    if (data.length > MAX_ATTACHMENT_BYTES) {
      throw new TodoError(400, 'Attachments must be 5 MB or smaller.');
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
    throw new TodoError(400, 'Attachment IDs must be a list of text values.');
  }
  return [...new Set(value as string[])];
}

function insertAttachments(
  db: DatabaseSync,
  todoId: string,
  attachments: ParsedAttachment[],
): void {
  const statement = db.prepare(
    `INSERT INTO todo_attachments (id, todo_id, file_name, mime_type, size, data, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const now = new Date().toISOString();
  for (const attachment of attachments) {
    statement.run(
      randomUUID(),
      todoId,
      attachment.name,
      attachment.mimeType,
      attachment.data.length,
      attachment.data,
      now,
    );
  }
}

function readAttachments(db: DatabaseSync, todoId: string): TodoAttachment[] {
  const rows = db
    .prepare(
      `SELECT id, file_name, mime_type, size, created_at
       FROM todo_attachments
       WHERE todo_id = ?
       ORDER BY created_at ASC, id ASC`,
    )
    .all(todoId) as unknown as Omit<AttachmentRow, 'todo_id' | 'data'>[];
  return rows.map((row) => ({
    id: row.id,
    name: row.file_name,
    mimeType: row.mime_type,
    size: row.size,
    createdAt: row.created_at,
  }));
}

function rowToTodo(row: TodoRow, tags: string[], attachments: TodoAttachment[]): Todo {
  return {
    id: row.id,
    title: row.title,
    notes: row.notes,
    todoDate: row.todo_date,
    dueDate: row.due_date,
    priority: row.priority,
    status: row.status,
    progress: row.progress,
    tags,
    attachments,
    position: row.position,
    emsNoteId: row.ems_note_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

export function listTodos(
  db: DatabaseSync,
  options?: { emsNoteId?: string },
): Todo[] {
  const rows = options?.emsNoteId
    ? (db
        .prepare(
          'SELECT * FROM todos WHERE ems_note_id = ? ORDER BY position ASC, created_at ASC',
        )
        .all(options.emsNoteId) as unknown as TodoRow[])
    : (db
        .prepare('SELECT * FROM todos ORDER BY position ASC, created_at ASC')
        .all() as unknown as TodoRow[]);
  const tagRows = db
    .prepare('SELECT todo_id, tag FROM todo_tags ORDER BY todo_id, position ASC')
    .all() as unknown as TagRow[];
  const attachmentRows = db
    .prepare(
      `SELECT id, todo_id, file_name, mime_type, size, created_at
       FROM todo_attachments
       ORDER BY todo_id, created_at ASC, id ASC`,
    )
    .all() as unknown as Omit<AttachmentRow, 'data'>[];

  const tagsByTodo = new Map<string, string[]>();
  for (const row of tagRows) {
    const tags = tagsByTodo.get(row.todo_id) ?? [];
    tags.push(row.tag);
    tagsByTodo.set(row.todo_id, tags);
  }

  const attachmentsByTodo = new Map<string, TodoAttachment[]>();
  for (const row of attachmentRows) {
    const attachments = attachmentsByTodo.get(row.todo_id) ?? [];
    attachments.push({
      id: row.id,
      name: row.file_name,
      mimeType: row.mime_type,
      size: row.size,
      createdAt: row.created_at,
    });
    attachmentsByTodo.set(row.todo_id, attachments);
  }

  return rows.map((row) =>
    rowToTodo(
      row,
      tagsByTodo.get(row.id) ?? [],
      attachmentsByTodo.get(row.id) ?? [],
    ),
  );
}

export function getTodo(db: DatabaseSync, id: string): Todo | undefined {
  const row = db.prepare('SELECT * FROM todos WHERE id = ?').get(id) as
    | TodoRow
    | undefined;
  if (!row) {
    return undefined;
  }
  return rowToTodo(row, readTags(db, id), readAttachments(db, id));
}

export function createTodo(db: DatabaseSync, input: unknown): Todo {
  if (!isRecord(input)) {
    throw new TodoError(400, 'Task title is required.');
  }

  const title = normalizeTitle(input.title);
  const notes = normalizeNotes(input.notes);
  const todoDate = normalizeOptionalDate(input.todoDate, 'Todo date');
  const dueDate = normalizeOptionalDate(input.dueDate, 'Due date');
  if (todoDate !== null && dueDate !== null && todoDate > dueDate) {
    throw new TodoError(400, 'Todo date cannot be later than due date.');
  }
  const priority = normalizePriority(input.priority);
  const progress = normalizeProgress(input.progress);
  const tags = normalizeTags(input.tags);
  const attachments = normalizeAttachments(input.attachments);
  const emsNoteId = normalizeEmsNoteId(db, input.emsNoteId);
  const id = randomUUID();
  const now = new Date().toISOString();
  const positionRow = db
    .prepare('SELECT COALESCE(MAX(position), 0) + 1 AS next FROM todos')
    .get() as { next: number };

  inTransaction(db, () => {
    db.prepare(
      `INSERT INTO todos (
        id, title, notes, todo_date, due_date, priority, status, progress,
        position, ems_note_id, created_at, updated_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, NULL)`,
    ).run(
      id,
      title,
      notes,
      todoDate,
      dueDate,
      priority,
      progress,
      positionRow.next,
      emsNoteId,
      now,
      now,
    );
    insertTags(db, id, tags);
    insertAttachments(db, id, attachments);
  });

  return getTodo(db, id)!;
}

export function updateTodo(db: DatabaseSync, id: string, input: unknown): Todo | undefined {
  const current = getTodo(db, id);
  if (!current) {
    return undefined;
  }
  if (!isRecord(input)) {
    throw new TodoError(400, 'Task update must be an object.');
  }

  let title = current.title;
  let notes = current.notes;
  let todoDate = current.todoDate;
  let dueDate = current.dueDate;
  let priority = current.priority;
  let status = current.status;
  let progress = current.progress;
  let tags = current.tags;

  if (input.title !== undefined) {
    title = normalizeTitle(input.title);
  }
  if ('notes' in input) {
    notes = normalizeNotes(input.notes);
  }
  if ('todoDate' in input) {
    todoDate = normalizeOptionalDate(input.todoDate, 'Todo date');
  }
  if ('dueDate' in input) {
    dueDate = normalizeOptionalDate(input.dueDate, 'Due date');
  }
  if (
    ('todoDate' in input || 'dueDate' in input) &&
    todoDate !== null &&
    dueDate !== null &&
    todoDate > dueDate
  ) {
    throw new TodoError(400, 'Todo date cannot be later than due date.');
  }
  if (input.priority !== undefined) {
    priority = normalizePriority(input.priority);
  }
  if (input.status !== undefined) {
    status = normalizeStatus(input.status);
  }
  if (input.progress !== undefined) {
    progress = normalizeProgress(input.progress);
  }
  if ('tags' in input) {
    tags = normalizeTags(input.tags);
  }
  const newAttachments =
    'attachments' in input ? normalizeAttachments(input.attachments) : [];
  const removeAttachmentIds =
    'removeAttachmentIds' in input
      ? normalizeAttachmentIds(input.removeAttachmentIds)
      : [];
  const removeSet = new Set(removeAttachmentIds);
  const remainingAttachments = current.attachments.filter(
    (attachment) => !removeSet.has(attachment.id),
  ).length;
  if (remainingAttachments + newAttachments.length > MAX_ATTACHMENTS) {
    throw new TodoError(400, 'A task can have at most 5 attachments.');
  }

  const now = new Date().toISOString();
  let completedAt = current.completedAt;
  if (status === 'active') {
    completedAt = null;
  } else if (completedAt === null || current.status !== 'done') {
    completedAt = now;
  }

  inTransaction(db, () => {
    db.prepare(
      `UPDATE todos SET
        title = ?, notes = ?, todo_date = ?, due_date = ?, priority = ?,
        status = ?, progress = ?, updated_at = ?, completed_at = ?
       WHERE id = ?`,
    ).run(
      title,
      notes,
      todoDate,
      dueDate,
      priority,
      status,
      progress,
      now,
      completedAt,
      id,
    );

    if ('tags' in input) {
      db.prepare('DELETE FROM todo_tags WHERE todo_id = ?').run(id);
      insertTags(db, id, tags);
    }

    if (removeAttachmentIds.length > 0) {
      const deleteAttachment = db.prepare(
        'DELETE FROM todo_attachments WHERE todo_id = ? AND id = ?',
      );
      for (const attachmentId of removeAttachmentIds) {
        deleteAttachment.run(id, attachmentId);
      }
    }

    if (newAttachments.length > 0) {
      insertAttachments(db, id, newAttachments);
    }
  });

  return getTodo(db, id);
}

export function getTodoAttachment(
  db: DatabaseSync,
  todoId: string,
  attachmentId: string,
): TodoAttachmentWithData | undefined {
  const row = db
    .prepare(
      `SELECT id, todo_id, file_name, mime_type, size, data, created_at
       FROM todo_attachments
       WHERE todo_id = ? AND id = ?`,
    )
    .get(todoId, attachmentId) as AttachmentRow | undefined;
  if (!row) {
    return undefined;
  }
  return {
    attachment: {
      id: row.id,
      name: row.file_name,
      mimeType: row.mime_type,
      size: row.size,
      createdAt: row.created_at,
    },
    data: Buffer.from(row.data),
  };
}

export function deleteTodo(db: DatabaseSync, id: string): boolean {
  const result = db.prepare('DELETE FROM todos WHERE id = ?').run(id);
  return Number(result.changes) > 0;
}

export function reorderTodos(db: DatabaseSync, input: unknown): Todo[] {
  if (
    !isRecord(input) ||
    !Array.isArray(input.ids) ||
    input.ids.some((id) => typeof id !== 'string')
  ) {
    throw new TodoError(400, 'Task order must be a list of task IDs.');
  }

  const ids = input.ids as string[];
  if (new Set(ids).size !== ids.length) {
    throw new TodoError(400, 'Task order contains duplicate task IDs.');
  }

  const existingRows = db.prepare('SELECT id FROM todos').all() as unknown as {
    id: string;
  }[];
  const existingIds = new Set(existingRows.map((row) => row.id));
  if (ids.length !== existingRows.length || ids.some((id) => !existingIds.has(id))) {
    throw new TodoError(409, 'The task list changed. Reload and try again.');
  }

  inTransaction(db, () => {
    const statement = db.prepare('UPDATE todos SET position = ? WHERE id = ?');
    ids.forEach((id, index) => {
      statement.run(index + 1, id);
    });
  });

  return listTodos(db);
}

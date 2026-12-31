import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  AddChatAttachmentRequest,
  ChatAttachment,
  ChatCheckpoint,
  ChatMessage,
  ChatSource,
  ChatThread,
  ChatThreadSummary,
  ChatToolCall,
  ChatTraceStep,
  CreateChatThreadRequest,
  UpdateChatThreadRequest,
} from '@supertools/shared';
import { extractAttachmentText } from '../../ai/extract.ts';
import {
  getVaultFileStorage,
  readVaultFileContent,
} from '../vault/repository.ts';

export const MAX_CHAT_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const CHAT_ATTACHMENT_BODY_LIMIT = 20 * 1024 * 1024;
const MAX_CHAT_TITLE_LENGTH = 120;
const MAX_CHAT_MESSAGE_LENGTH = 100_000;
const MAX_CHAT_ATTACHMENT_NAME_LENGTH = 255;

export class ChatError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ChatError';
    this.status = status;
  }
}

interface ChatThreadRow {
  id: string;
  title: string;
  pinned: number;
  web_enabled: number;
  created_at: string;
  updated_at: string;
  message_count?: number;
}

interface ChatMessageRow {
  id: string;
  thread_id: string;
  role: 'user' | 'assistant';
  kind: 'message' | 'plan';
  content: string;
  reasoning: string | null;
  status: 'streaming' | 'complete' | 'error' | 'stopped';
  error: string | null;
  plan_status: 'pending' | 'approved' | null;
  trace_json: string;
  tools_json: string;
  sources_json: string;
  server_tool_calls_json: string;
  annotations_json: string;
  created_at: string;
  updated_at: string;
}

interface ChatAttachmentRow {
  id: string;
  thread_id: string;
  message_id: string | null;
  kind: 'vault' | 'upload' | 'note';
  vault_file_id: string | null;
  note_id: string | null;
  name: string;
  mime_type: string;
  size: number;
  data: Uint8Array | null;
  extracted_text: string | null;
  extract_status: ChatAttachment['extractStatus'];
  extract_error: string | null;
  created_at: string;
}

interface ChatCheckpointRow {
  id: string;
  thread_id: string;
  message_id: string;
  label: string;
  snapshot_json: string;
  created_at: string;
}

export interface ChatCheckpointSnapshot {
  messages: ChatMessage[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJsonArray<T>(value: string): T[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function rowToThreadSummary(row: ChatThreadRow): ChatThreadSummary {
  return {
    id: row.id,
    title: row.title,
    pinned: row.pinned === 1,
    webEnabled: row.web_enabled === 1,
    messageCount: Number(row.message_count ?? 0),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToAttachment(row: ChatAttachmentRow): ChatAttachment {
  return {
    id: row.id,
    threadId: row.thread_id,
    messageId: row.message_id,
    kind: row.kind,
    vaultFileId: row.vault_file_id,
    noteId: row.note_id,
    name: row.name,
    mimeType: row.mime_type,
    size: row.size,
    extractStatus: row.extract_status,
    extractError: row.extract_error,
    createdAt: row.created_at,
  };
}

function rowToMessage(
  row: ChatMessageRow,
  attachments: ChatAttachment[],
): ChatMessage {
  const serverToolCalls = parseJsonArray<unknown>(
    row.server_tool_calls_json,
  );
  const annotations = parseJsonArray<unknown>(row.annotations_json);
  return {
    id: row.id,
    threadId: row.thread_id,
    role: row.role,
    kind: row.kind,
    content: row.content,
    reasoning: row.reasoning,
    status: row.status,
    error: row.error,
    planStatus: row.plan_status,
    trace: parseJsonArray<ChatTraceStep>(row.trace_json),
    tools: parseJsonArray<ChatToolCall>(row.tools_json),
    sources: parseJsonArray<ChatSource>(row.sources_json),
    ...(serverToolCalls.length > 0 ? { serverToolCalls } : {}),
    ...(annotations.length > 0 ? { annotations } : {}),
    attachments,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToCheckpoint(row: ChatCheckpointRow): ChatCheckpoint {
  return {
    id: row.id,
    threadId: row.thread_id,
    messageId: row.message_id,
    label: row.label,
    createdAt: row.created_at,
  };
}

function getThreadRow(
  db: DatabaseSync,
  id: string,
): ChatThreadRow | undefined {
  return db
    .prepare(
      `SELECT t.id, t.title, t.pinned, t.web_enabled, t.created_at, t.updated_at,
              (SELECT COUNT(*) FROM chat_messages m WHERE m.thread_id = t.id) AS message_count
       FROM chat_threads t WHERE t.id = ?`,
    )
    .get(id) as ChatThreadRow | undefined;
}

function getAttachmentRow(
  db: DatabaseSync,
  id: string,
): ChatAttachmentRow | undefined {
  return db
    .prepare(
      `SELECT id, thread_id, message_id, kind, vault_file_id, note_id, name, mime_type,
              size, data, extracted_text, extract_status, extract_error, created_at
       FROM chat_attachments WHERE id = ?`,
    )
    .get(id) as ChatAttachmentRow | undefined;
}

function readAttachmentsByMessage(
  db: DatabaseSync,
  threadId: string,
): Map<string, ChatAttachment[]> {
  const rows = db
    .prepare(
      `SELECT id, thread_id, message_id, kind, vault_file_id, note_id, name, mime_type,
              size, data, extracted_text, extract_status, extract_error, created_at
       FROM chat_attachments
       WHERE thread_id = ? AND message_id IS NOT NULL
       ORDER BY created_at ASC, rowid ASC`,
    )
    .all(threadId) as unknown as ChatAttachmentRow[];
  const map = new Map<string, ChatAttachment[]>();
  for (const row of rows) {
    if (!row.message_id) continue;
    const list = map.get(row.message_id);
    const attachment = rowToAttachment(row);
    if (list) list.push(attachment);
    else map.set(row.message_id, [attachment]);
  }
  return map;
}

function listMessageRows(db: DatabaseSync, threadId: string): ChatMessageRow[] {
  return db
    .prepare(
      `SELECT id, thread_id, role, kind, content, reasoning, status, error,
              plan_status, trace_json, tools_json, sources_json,
              server_tool_calls_json, annotations_json, created_at, updated_at
       FROM chat_messages
       WHERE thread_id = ?
       ORDER BY created_at ASC, rowid ASC`,
    )
    .all(threadId) as unknown as ChatMessageRow[];
}

export function listChatThreads(db: DatabaseSync): ChatThreadSummary[] {
  const rows = db
    .prepare(
      `SELECT t.id, t.title, t.pinned, t.web_enabled, t.created_at, t.updated_at,
              (SELECT COUNT(*) FROM chat_messages m WHERE m.thread_id = t.id) AS message_count
       FROM chat_threads t
       ORDER BY t.pinned DESC, t.updated_at DESC, t.created_at DESC`,
    )
    .all() as unknown as ChatThreadRow[];
  return rows.map(rowToThreadSummary);
}

export function getChatThreadSummary(
  db: DatabaseSync,
  id: string,
): ChatThreadSummary | null {
  const row = getThreadRow(db, id);
  return row ? rowToThreadSummary(row) : null;
}

export function getChatMessage(
  db: DatabaseSync,
  id: string,
): ChatMessage | null {
  const row = db
    .prepare(
      `SELECT id, thread_id, role, kind, content, reasoning, status, error,
              plan_status, trace_json, tools_json, sources_json,
              server_tool_calls_json, annotations_json, created_at, updated_at
       FROM chat_messages WHERE id = ?`,
    )
    .get(id) as ChatMessageRow | undefined;
  if (!row) return null;
  const attachmentRows = db
    .prepare(
      `SELECT id, thread_id, message_id, kind, vault_file_id, note_id, name, mime_type,
              size, data, extracted_text, extract_status, extract_error, created_at
       FROM chat_attachments WHERE message_id = ? ORDER BY created_at ASC, rowid ASC`,
    )
    .all(id) as unknown as ChatAttachmentRow[];
  return rowToMessage(
    row,
    attachmentRows.map(rowToAttachment),
  );
}

export function getChatThread(
  db: DatabaseSync,
  id: string,
): ChatThread | null {
  const summary = getChatThreadSummary(db, id);
  if (!summary) return null;
  const attachments = readAttachmentsByMessage(db, id);
  const messages = listMessageRows(db, id).map((row) =>
    rowToMessage(row, attachments.get(row.id) ?? []),
  );
  return {
    ...summary,
    messages,
    checkpoints: listChatCheckpoints(db, id),
  };
}

export function createChatThread(
  db: DatabaseSync,
  input: unknown,
): ChatThreadSummary {
  const body =
    input === undefined || input === null
      ? {}
      : isRecord(input)
        ? (input as Partial<CreateChatThreadRequest>)
        : null;
  if (body === null) {
    throw new ChatError(400, 'Thread details must be an object.');
  }
  let title = 'New Chat';
  if (body.title !== undefined) {
    if (typeof body.title !== 'string' || body.title.trim().length === 0) {
      throw new ChatError(400, 'Thread title is required.');
    }
    title = body.title.trim().slice(0, MAX_CHAT_TITLE_LENGTH);
  }
  let webEnabled = false;
  if (body.webEnabled !== undefined) {
    if (typeof body.webEnabled !== 'boolean') {
      throw new ChatError(400, 'webEnabled must be true or false.');
    }
    webEnabled = body.webEnabled;
  }
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO chat_threads (id, title, pinned, web_enabled, created_at, updated_at)
     VALUES (?, ?, 0, ?, ?, ?)`,
  ).run(id, title, webEnabled ? 1 : 0, now, now);
  return getChatThreadSummary(db, id)!;
}

export function updateChatThread(
  db: DatabaseSync,
  id: string,
  input: unknown,
): ChatThreadSummary | null {
  const existing = getThreadRow(db, id);
  if (!existing) return null;
  if (!isRecord(input)) {
    throw new ChatError(400, 'Thread details must be an object.');
  }
  const body = input as Partial<UpdateChatThreadRequest>;
  let title = existing.title;
  if (body.title !== undefined) {
    if (typeof body.title !== 'string' || body.title.trim().length === 0) {
      throw new ChatError(400, 'Thread title is required.');
    }
    const trimmed = body.title.trim();
    if (trimmed.length > MAX_CHAT_TITLE_LENGTH) {
      throw new ChatError(
        400,
        `Thread title must be ${MAX_CHAT_TITLE_LENGTH} characters or fewer.`,
      );
    }
    title = trimmed;
  }
  let pinned = existing.pinned === 1;
  if (body.pinned !== undefined) {
    if (typeof body.pinned !== 'boolean') {
      throw new ChatError(400, 'pinned must be true or false.');
    }
    pinned = body.pinned;
  }
  let webEnabled = existing.web_enabled === 1;
  if (body.webEnabled !== undefined) {
    if (typeof body.webEnabled !== 'boolean') {
      throw new ChatError(400, 'webEnabled must be true or false.');
    }
    webEnabled = body.webEnabled;
  }
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE chat_threads
     SET title = ?, pinned = ?, web_enabled = ?, updated_at = ?
     WHERE id = ?`,
  ).run(title, pinned ? 1 : 0, webEnabled ? 1 : 0, now, id);
  return getChatThreadSummary(db, id);
}

export function deleteChatThread(db: DatabaseSync, id: string): boolean {
  const existing = db.prepare('SELECT id FROM chat_threads WHERE id = ?').get(id);
  if (!existing) return false;
  db.prepare('DELETE FROM chat_threads WHERE id = ?').run(id);
  return true;
}

export function touchChatThread(db: DatabaseSync, threadId: string): void {
  db.prepare('UPDATE chat_threads SET updated_at = ? WHERE id = ?').run(
    new Date().toISOString(),
    threadId,
  );
}

export function autoTitleChatThread(
  db: DatabaseSync,
  threadId: string,
  content: string,
): ChatThreadSummary | null {
  const existing = getThreadRow(db, threadId);
  if (!existing) return null;
  if (existing.title !== 'New Chat') {
    return rowToThreadSummary(existing);
  }
  const snippet = content.replace(/\s+/g, ' ').trim().slice(0, 72);
  if (snippet.length === 0) {
    return rowToThreadSummary(existing);
  }
  const now = new Date().toISOString();
  db.prepare(
    'UPDATE chat_threads SET title = ?, updated_at = ? WHERE id = ?',
  ).run(snippet, now, threadId);
  return getChatThreadSummary(db, threadId);
}

export function normalizeChatMessageContent(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ChatError(400, 'Enter a message.');
  }
  const content = value.trim();
  if (content.length > MAX_CHAT_MESSAGE_LENGTH) {
    throw new ChatError(
      400,
      `Message must be ${MAX_CHAT_MESSAGE_LENGTH} characters or fewer.`,
    );
  }
  return content;
}

export function createChatMessage(
  db: DatabaseSync,
  threadId: string,
  input: {
    role: 'user' | 'assistant';
    kind?: 'message' | 'plan';
    content?: string;
    reasoning?: string | null;
    status?: ChatMessage['status'];
    error?: string | null;
    planStatus?: ChatMessage['planStatus'];
    trace?: ChatTraceStep[];
    tools?: ChatToolCall[];
    sources?: ChatSource[];
  },
): ChatMessage {
  const thread = db.prepare('SELECT id FROM chat_threads WHERE id = ?').get(threadId);
  if (!thread) {
    throw new ChatError(404, 'Chat thread not found.');
  }
  const id = randomUUID();
  const now = new Date().toISOString();
  const kind = input.kind ?? 'message';
  db.prepare(
    `INSERT INTO chat_messages (
       id, thread_id, role, kind, content, reasoning, status, error,
       plan_status, trace_json, tools_json, sources_json, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    threadId,
    input.role,
    kind,
    input.content ?? '',
    input.reasoning ?? null,
    input.status ?? 'complete',
    input.error ?? null,
    input.planStatus ?? null,
    JSON.stringify(input.trace ?? []),
    JSON.stringify(input.tools ?? []),
    JSON.stringify(input.sources ?? []),
    now,
    now,
  );
  touchChatThread(db, threadId);
  return getChatMessage(db, id)!;
}

export interface ChatMessagePatch {
  kind?: 'message' | 'plan';
  content?: string;
  reasoning?: string | null;
  status?: ChatMessage['status'];
  error?: string | null;
  planStatus?: ChatMessage['planStatus'];
  trace?: ChatTraceStep[];
  tools?: ChatToolCall[];
  sources?: ChatSource[];
  serverToolCalls?: unknown[];
  annotations?: unknown[];
}

export function updateChatMessage(
  db: DatabaseSync,
  id: string,
  patch: ChatMessagePatch,
): ChatMessage | null {
  const existing = db
    .prepare(
      `SELECT id, thread_id, role, kind, content, reasoning, status, error,
              plan_status, trace_json, tools_json, sources_json,
              server_tool_calls_json, annotations_json, created_at, updated_at
       FROM chat_messages WHERE id = ?`,
    )
    .get(id) as ChatMessageRow | undefined;
  if (!existing) return null;
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE chat_messages
     SET kind = ?, content = ?, reasoning = ?, status = ?, error = ?,
         plan_status = ?, trace_json = ?, tools_json = ?, sources_json = ?,
         server_tool_calls_json = ?, annotations_json = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    patch.kind ?? existing.kind,
    patch.content ?? existing.content,
    patch.reasoning === undefined ? existing.reasoning : patch.reasoning,
    patch.status ?? existing.status,
    patch.error === undefined ? existing.error : patch.error,
    patch.planStatus === undefined ? existing.plan_status : patch.planStatus,
    JSON.stringify(
      patch.trace ?? parseJsonArray<ChatTraceStep>(existing.trace_json),
    ),
    JSON.stringify(
      patch.tools ?? parseJsonArray<ChatToolCall>(existing.tools_json),
    ),
    JSON.stringify(
      patch.sources ?? parseJsonArray<ChatSource>(existing.sources_json),
    ),
    JSON.stringify(
      patch.serverToolCalls ??
        parseJsonArray<unknown>(existing.server_tool_calls_json),
    ),
    JSON.stringify(
      patch.annotations ?? parseJsonArray<unknown>(existing.annotations_json),
    ),
    now,
    id,
  );
  touchChatThread(db, existing.thread_id);
  return getChatMessage(db, id);
}

export function deleteChatMessage(db: DatabaseSync, id: string): boolean {
  const existing = db
    .prepare('SELECT thread_id FROM chat_messages WHERE id = ?')
    .get(id) as { thread_id: string } | undefined;
  if (!existing) return false;
  db.prepare('DELETE FROM chat_messages WHERE id = ?').run(id);
  touchChatThread(db, existing.thread_id);
  return true;
}

export function deleteMessagesAfter(
  db: DatabaseSync,
  threadId: string,
  messageId: string,
): void {
  const target = db
    .prepare(
      'SELECT rowid AS seq FROM chat_messages WHERE id = ? AND thread_id = ?',
    )
    .get(messageId, threadId) as { seq: number } | undefined;
  if (!target) {
    throw new ChatError(404, 'Message not found.');
  }
  db.prepare(
    `DELETE FROM chat_messages
     WHERE thread_id = ?
       AND rowid > ?`,
  ).run(threadId, target.seq);
  touchChatThread(db, threadId);
}

function sanitizeAttachmentName(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ChatError(400, 'Attachment name is required.');
  }
  const base = value.trim().split(/[\\/]/).pop() ?? '';
  if (base.length === 0 || base === '.' || base === '..') {
    throw new ChatError(400, 'Attachment name is invalid.');
  }
  const safe = Array.from(base)
    .map((char) => (char.charCodeAt(0) < 32 ? '_' : char))
    .join('');
  if (safe.length > MAX_CHAT_ATTACHMENT_NAME_LENGTH) {
    throw new ChatError(
      400,
      `Attachment name must be ${MAX_CHAT_ATTACHMENT_NAME_LENGTH} characters or fewer.`,
    );
  }
  return safe;
}

function sanitizeMimeType(value: unknown): string {
  if (typeof value !== 'string') return 'application/octet-stream';
  const candidate = value.trim().toLowerCase();
  if (
    candidate.length > 0 &&
    candidate.length <= 100 &&
    /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/.test(candidate)
  ) {
    return candidate;
  }
  return 'application/octet-stream';
}

export async function addChatAttachment(
  db: DatabaseSync,
  dataDir: string,
  threadId: string,
  input: unknown,
): Promise<ChatAttachment> {
  const thread = db.prepare('SELECT id FROM chat_threads WHERE id = ?').get(threadId);
  if (!thread) {
    throw new ChatError(404, 'Chat thread not found.');
  }
  if (!isRecord(input)) {
    throw new ChatError(400, 'Attachment details are required.');
  }
  const body = input as Partial<AddChatAttachmentRequest>;
  let kind: 'vault' | 'upload' | 'note';
  let name: string;
  let mimeType: string;
  let size: number;
  let data: Buffer | null = null;
  let vaultFileId: string | null = null;
  let noteId: string | null = null;
  let extraction: {
    status: 'extracted' | 'empty' | 'unsupported' | 'failed';
    text: string | null;
    error: string | null;
  } | null = null;

  if (body.kind === 'vault') {
    if (typeof body.vaultFileId !== 'string' || body.vaultFileId.length === 0) {
      throw new ChatError(400, 'Vault file is required.');
    }
    const storage = getVaultFileStorage(db, body.vaultFileId);
    if (!storage) {
      throw new ChatError(404, 'Vault file not found.');
    }
    const fileRow = db
      .prepare('SELECT size FROM vault_files WHERE id = ?')
      .get(body.vaultFileId) as { size: number } | undefined;
    name = storage.originalName;
    mimeType = storage.mimeType;
    size = fileRow?.size ?? 0;
    vaultFileId = body.vaultFileId;
    try {
      data = readVaultFileContent(dataDir, storage.storedName);
    } catch {
      throw new ChatError(404, 'Vault file content could not be found.');
    }
    kind = 'vault';
  } else if (body.kind === 'note') {
    if (typeof body.noteId !== 'string' || body.noteId.length === 0) {
      throw new ChatError(400, 'Note is required.');
    }
    const note = db
      .prepare('SELECT id, title, content FROM notes WHERE id = ?')
      .get(body.noteId) as
      | { id: string; title: string; content: string }
      | undefined;
    if (!note) {
      throw new ChatError(404, 'Note not found.');
    }
    const content = note.content ?? '';
    name = note.title.trim().length > 0 ? note.title.trim() : 'Untitled Note';
    mimeType = 'text/markdown';
    data = Buffer.from(content, 'utf8');
    size = data.length;
    noteId = note.id;
    kind = 'note';
    extraction =
      content.trim().length > 0
        ? { status: 'extracted', text: content.slice(0, 500_000), error: null }
        : { status: 'empty', text: null, error: null };
  } else if (body.kind === 'upload') {
    name = sanitizeAttachmentName(body.name);
    mimeType = sanitizeMimeType(body.mimeType);
    if (typeof body.dataBase64 !== 'string' || body.dataBase64.length === 0) {
      throw new ChatError(400, 'Choose a file to attach.');
    }
    const decoded = Buffer.from(body.dataBase64, 'base64');
    if (decoded.length === 0) {
      throw new ChatError(400, 'Choose a non-empty file to attach.');
    }
    if (decoded.length > MAX_CHAT_ATTACHMENT_BYTES) {
      throw new ChatError(
        400,
        `Attachments must be ${MAX_CHAT_ATTACHMENT_BYTES / (1024 * 1024)} MB or smaller.`,
      );
    }
    data = decoded;
    size = decoded.length;
    kind = 'upload';
  } else {
    throw new ChatError(400, 'Attachment kind must be vault, upload, or note.');
  }

  const finalExtraction =
    extraction ??
    (data
      ? await extractAttachmentText(name, data)
      : { status: 'empty' as const, text: null, error: null });
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO chat_attachments (
       id, thread_id, message_id, kind, vault_file_id, note_id, name, mime_type, size,
       data, extracted_text, extract_status, extract_error, created_at
     ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    threadId,
    kind,
    vaultFileId,
    noteId,
    name,
    mimeType,
    size,
    kind !== 'vault' && data ? data : null,
    finalExtraction.text,
    finalExtraction.status,
    finalExtraction.error,
    now,
  );
  return rowToAttachment(getAttachmentRow(db, id)!);
}

export function linkChatAttachments(
  db: DatabaseSync,
  threadId: string,
  messageId: string,
  ids: unknown,
): ChatAttachment[] {
  if (ids === undefined || ids === null) {
    return [];
  }
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== 'string')) {
    throw new ChatError(400, 'Attachment IDs must be a list of text values.');
  }
  const uniqueIds = [...new Set(ids as string[])];
  const attachments: ChatAttachment[] = [];
  for (const id of uniqueIds) {
    const row = getAttachmentRow(db, id);
    if (!row || row.thread_id !== threadId) {
      throw new ChatError(400, 'Attachment not found for this chat.');
    }
    if (row.message_id !== null && row.message_id !== messageId) {
      throw new ChatError(400, 'Attachment is already attached to another message.');
    }
    db.prepare('UPDATE chat_attachments SET message_id = ? WHERE id = ?').run(
      messageId,
      id,
    );
    attachments.push(rowToAttachment({ ...row, message_id: messageId }));
  }
  return attachments;
}

export function deletePendingChatAttachment(
  db: DatabaseSync,
  id: string,
): boolean {
  const row = getAttachmentRow(db, id);
  if (!row || row.message_id !== null) return false;
  db.prepare('DELETE FROM chat_attachments WHERE id = ?').run(id);
  return true;
}

export function getChatAttachmentExtractedText(
  db: DatabaseSync,
  id: string,
): string | null {
  const row = db
    .prepare('SELECT extracted_text FROM chat_attachments WHERE id = ?')
    .get(id) as { extracted_text: string | null } | undefined;
  return row?.extracted_text ?? null;
}

export function getChatAttachmentDownload(
  db: DatabaseSync,
  id: string,
): { name: string; mimeType: string; data: Buffer } | null {
  const row = getAttachmentRow(db, id);
  if (!row || !row.data) return null;
  return {
    name: row.name,
    mimeType: row.mime_type,
    data: Buffer.from(row.data),
  };
}

export function listChatCheckpoints(
  db: DatabaseSync,
  threadId: string,
): ChatCheckpoint[] {
  const rows = db
    .prepare(
      `SELECT id, thread_id, message_id, label, snapshot_json, created_at
       FROM chat_checkpoints
       WHERE thread_id = ?
       ORDER BY created_at DESC, rowid DESC`,
    )
    .all(threadId) as unknown as ChatCheckpointRow[];
  return rows.map(rowToCheckpoint);
}

function getCheckpointRow(
  db: DatabaseSync,
  id: string,
): ChatCheckpointRow | undefined {
  return db
    .prepare(
      `SELECT id, thread_id, message_id, label, snapshot_json, created_at
       FROM chat_checkpoints WHERE id = ?`,
    )
    .get(id) as ChatCheckpointRow | undefined;
}

function parseCheckpointSnapshot(raw: string): ChatCheckpointSnapshot {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      isRecord(parsed) &&
      Array.isArray((parsed as { messages?: unknown }).messages)
    ) {
      return { messages: (parsed as { messages: ChatMessage[] }).messages };
    }
  } catch {
    // Fall through to empty snapshot.
  }
  return { messages: [] };
}

export function createChatCheckpoint(
  db: DatabaseSync,
  threadId: string,
  messageId: string,
  labelInput?: unknown,
): ChatCheckpoint {
  const thread = getChatThread(db, threadId);
  if (!thread) {
    throw new ChatError(404, 'Chat thread not found.');
  }
  const index = thread.messages.findIndex((message) => message.id === messageId);
  if (index === -1) {
    throw new ChatError(404, 'Message not found.');
  }
  const target = thread.messages[index]!;
  let label: string;
  if (labelInput !== undefined && labelInput !== null) {
    if (typeof labelInput !== 'string' || labelInput.trim().length === 0) {
      throw new ChatError(400, 'Checkpoint label is required.');
    }
    const trimmed = labelInput.trim();
    if (trimmed.length > 120) {
      throw new ChatError(400, 'Checkpoint label must be 120 characters or fewer.');
    }
    label = trimmed;
  } else {
    const snippet = target.content.replace(/\s+/g, ' ').trim().slice(0, 60);
    label =
      snippet.length > 0
        ? snippet
        : `${target.role === 'user' ? 'User' : 'Assistant'} checkpoint`;
  }
  const snapshot: ChatCheckpointSnapshot = {
    messages: thread.messages.slice(0, index + 1),
  };
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO chat_checkpoints
       (id, thread_id, message_id, label, snapshot_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(id, threadId, messageId, label, JSON.stringify(snapshot), now);
  return {
    id,
    threadId,
    messageId,
    label,
    createdAt: now,
  };
}

function insertSnapshotMessage(
  db: DatabaseSync,
  threadId: string,
  message: ChatMessage,
  options: { newId: string },
): string {
  const id = options.newId;
  db.prepare(
    `INSERT INTO chat_messages (
       id, thread_id, role, kind, content, reasoning, status, error,
       plan_status, trace_json, tools_json, sources_json,
       server_tool_calls_json, annotations_json, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    threadId,
    message.role,
    message.kind,
    message.content,
    message.reasoning,
    message.status === 'streaming' ? 'stopped' : message.status,
    message.error,
    message.planStatus,
    JSON.stringify(message.trace ?? []),
    JSON.stringify(message.tools ?? []),
    JSON.stringify(message.sources ?? []),
    JSON.stringify(message.serverToolCalls ?? []),
    JSON.stringify(message.annotations ?? []),
    message.createdAt,
    message.updatedAt,
  );
  return id;
}

function relinkSnapshotAttachments(
  db: DatabaseSync,
  threadId: string,
  messageId: string,
  attachments: ChatAttachment[],
): void {
  for (const attachment of attachments) {
    db.prepare(
      `UPDATE chat_attachments SET message_id = ?
       WHERE id = ? AND thread_id = ?`,
    ).run(messageId, attachment.id, threadId);
  }
}

function copySnapshotAttachments(
  db: DatabaseSync,
  sourceThreadId: string,
  targetThreadId: string,
  targetMessageId: string,
  attachments: ChatAttachment[],
): ChatAttachment[] {
  const result: ChatAttachment[] = [];
  for (const attachment of attachments) {
    const row = getAttachmentRow(db, attachment.id);
    if (!row || row.thread_id !== sourceThreadId) {
      continue;
    }
    const newId = randomUUID();
    db.prepare(
      `INSERT INTO chat_attachments (
         id, thread_id, message_id, kind, vault_file_id, note_id, name, mime_type, size,
         data, extracted_text, extract_status, extract_error, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      newId,
      targetThreadId,
      targetMessageId,
      row.kind,
      row.vault_file_id,
      row.note_id,
      row.name,
      row.mime_type,
      row.size,
      row.data,
      row.extracted_text,
      row.extract_status,
      row.extract_error,
      row.created_at,
    );
    result.push({ ...rowToAttachment(row), id: newId, threadId: targetThreadId, messageId: targetMessageId });
  }
  return result;
}

export function restoreChatCheckpoint(
  db: DatabaseSync,
  checkpointId: string,
): ChatThread {
  const checkpoint = getCheckpointRow(db, checkpointId);
  if (!checkpoint) {
    throw new ChatError(404, 'Checkpoint not found.');
  }
  const thread = getChatThread(db, checkpoint.thread_id);
  if (!thread) {
    throw new ChatError(404, 'Chat thread not found.');
  }
  const snapshot = parseCheckpointSnapshot(checkpoint.snapshot_json);
  const latest = thread.messages[thread.messages.length - 1];
  if (latest && latest.id !== checkpoint.message_id) {
    createChatCheckpoint(db, checkpoint.thread_id, latest.id, 'Before restore');
  }
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM chat_messages WHERE thread_id = ?').run(
      checkpoint.thread_id,
    );
    for (const message of snapshot.messages) {
      insertSnapshotMessage(db, checkpoint.thread_id, message, {
        newId: message.id,
      });
      relinkSnapshotAttachments(
        db,
        checkpoint.thread_id,
        message.id,
        message.attachments ?? [],
      );
    }
    touchChatThread(db, checkpoint.thread_id);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return getChatThread(db, checkpoint.thread_id)!;
}

export function branchChatCheckpoint(
  db: DatabaseSync,
  checkpointId: string,
): ChatThread {
  const checkpoint = getCheckpointRow(db, checkpointId);
  if (!checkpoint) {
    throw new ChatError(404, 'Checkpoint not found.');
  }
  const sourceThread = getChatThread(db, checkpoint.thread_id);
  if (!sourceThread) {
    throw new ChatError(404, 'Chat thread not found.');
  }
  const snapshot = parseCheckpointSnapshot(checkpoint.snapshot_json);
  const baseTitle = `${sourceThread.title} (branch)`;
  const title =
    baseTitle.length > MAX_CHAT_TITLE_LENGTH
      ? baseTitle.slice(0, MAX_CHAT_TITLE_LENGTH)
      : baseTitle;
  const newThreadId = randomUUID();
  const now = new Date().toISOString();
  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO chat_threads (id, title, pinned, web_enabled, created_at, updated_at)
       VALUES (?, ?, 0, ?, ?, ?)`,
    ).run(
      newThreadId,
      title,
      sourceThread.webEnabled ? 1 : 0,
      now,
      now,
    );
    for (const message of snapshot.messages) {
      const newMessageId = randomUUID();
      insertSnapshotMessage(db, newThreadId, message, { newId: newMessageId });
      const newAttachments = copySnapshotAttachments(
        db,
        checkpoint.thread_id,
        newThreadId,
        newMessageId,
        message.attachments ?? [],
      );
      // The attachments were copied above; update any metadata if needed.
      if (newAttachments.length === 0) continue;
    }
    touchChatThread(db, newThreadId);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return getChatThread(db, newThreadId)!;
}

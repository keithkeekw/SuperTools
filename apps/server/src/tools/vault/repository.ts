import { randomUUID } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type {
  RenameVaultTagRequest,
  UpdateVaultFileRequest,
  UpdateVaultFolderRequest,
  UploadVaultFileRequest,
  VaultFile,
  VaultFolder,
  VaultTag,
} from '@supertools/shared';

export const MAX_VAULT_FILE_BYTES = 50 * 1024 * 1024;
export const VAULT_FILE_BODY_LIMIT = 72 * 1024 * 1024;

const MAX_FOLDER_NAME_LENGTH = 100;
const MAX_FILE_NAME_LENGTH = 255;
const MAX_TAG_LENGTH = 32;
const MAX_TAGS = 20;
const MAX_NOTES_LENGTH = 10000;

export class VaultError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'VaultError';
    this.status = status;
  }
}

interface VaultFolderRow {
  id: string;
  name: string;
  parent_id: string | null;
  created_at: string;
  updated_at: string;
}

interface VaultTagRow {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

interface VaultTagWithCountRow extends VaultTagRow {
  file_count: number;
}

interface VaultFileRow {
  id: string;
  original_name: string;
  stored_name: string;
  mime_type: string;
  extension: string;
  size: number;
  created_at: string;
  last_modified_at: string;
  updated_at: string;
  folder_id: string | null;
  folder_name: string | null;
  notes: string | null;
  favorite: number;
}

interface VaultFileStorageRow {
  stored_name: string;
  original_name: string;
  mime_type: string;
  extension: string;
}

interface VaultFileTagNameRow {
  file_id: string;
  name: string;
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

function rowToFolder(row: VaultFolderRow): VaultFolder {
  return {
    id: row.id,
    name: row.name,
    parentId: row.parent_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToTag(row: VaultTagWithCountRow): VaultTag {
  return {
    id: row.id,
    name: row.name,
    fileCount: Number(row.file_count),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeFolderName(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new VaultError(400, 'Folder name is required.');
  }
  const name = value.trim();
  if (name.length > MAX_FOLDER_NAME_LENGTH) {
    throw new VaultError(
      400,
      `Folder name must be ${MAX_FOLDER_NAME_LENGTH} characters or fewer.`,
    );
  }
  return name;
}

function parseFolderId(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new VaultError(400, 'Folder selection is invalid.');
  }
  const id = value.trim();
  return id.length > 0 ? id : null;
}

function assertFolderExists(db: DatabaseSync, folderId: string | null): void {
  if (folderId === null) {
    return;
  }
  const row = db
    .prepare('SELECT id FROM vault_folders WHERE id = ?')
    .get(folderId);
  if (!row) {
    throw new VaultError(400, 'Selected folder does not exist.');
  }
}

function assertUniqueFolderName(
  db: DatabaseSync,
  name: string,
  parentId: string | null,
  excludeId: string | null,
): void {
  const row = excludeId
    ? db
        .prepare(
          `SELECT id FROM vault_folders
           WHERE lower(name) = lower(?)
             AND ((parent_id IS NULL AND ? IS NULL) OR parent_id = ?)
             AND id != ?`,
        )
        .get(name, parentId, parentId, excludeId)
    : db
        .prepare(
          `SELECT id FROM vault_folders
           WHERE lower(name) = lower(?)
             AND ((parent_id IS NULL AND ? IS NULL) OR parent_id = ?)`,
        )
        .get(name, parentId, parentId);
  if (row) {
    throw new VaultError(409, 'A folder with that name already exists here.');
  }
}

function getVaultFolder(db: DatabaseSync, id: string): VaultFolder | null {
  const row = db
    .prepare(
      `SELECT id, name, parent_id, created_at, updated_at
       FROM vault_folders WHERE id = ?`,
    )
    .get(id) as VaultFolderRow | undefined;
  return row ? rowToFolder(row) : null;
}

export function listVaultFolders(db: DatabaseSync): VaultFolder[] {
  const rows = db
    .prepare(
      `SELECT id, name, parent_id, created_at, updated_at
       FROM vault_folders
       ORDER BY lower(name) ASC, name ASC`,
    )
    .all() as unknown as VaultFolderRow[];
  return rows.map(rowToFolder);
}

export function createVaultFolder(
  db: DatabaseSync,
  input: unknown,
): VaultFolder {
  if (!isRecord(input)) {
    throw new VaultError(400, 'Folder details are required.');
  }
  const body = input as Partial<{ name: unknown; parentId: unknown }>;
  const name = normalizeFolderName(body.name);
  const parentId = parseFolderId(body.parentId);
  assertFolderExists(db, parentId);
  assertUniqueFolderName(db, name, parentId, null);

  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO vault_folders (id, name, parent_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(id, name, parentId, now, now);
  return getVaultFolder(db, id)!;
}

export function updateVaultFolder(
  db: DatabaseSync,
  id: string,
  input: unknown,
): VaultFolder | null {
  const existing = db
    .prepare(
      `SELECT id, name, parent_id, created_at, updated_at
       FROM vault_folders WHERE id = ?`,
    )
    .get(id) as VaultFolderRow | undefined;
  if (!existing) {
    return null;
  }
  if (!isRecord(input)) {
    throw new VaultError(400, 'Folder details are required.');
  }
  const body = input as Partial<UpdateVaultFolderRequest>;
  const nextName =
    body.name === undefined ? existing.name : normalizeFolderName(body.name);
  const nextParentId =
    body.parentId === undefined
      ? existing.parent_id
      : parseFolderId(body.parentId);

  if (nextParentId === id) {
    throw new VaultError(400, 'A folder cannot be its own parent.');
  }
  assertFolderExists(db, nextParentId);
  if (nextParentId !== null) {
    const descendant = db
      .prepare(
        `WITH RECURSIVE descendants(id) AS (
           SELECT id FROM vault_folders WHERE parent_id = ?
           UNION ALL
           SELECT f.id FROM vault_folders f
           JOIN descendants d ON f.parent_id = d.id
         )
         SELECT id FROM descendants WHERE id = ?`,
      )
      .get(id, nextParentId);
    if (descendant) {
      throw new VaultError(
        400,
        'A folder cannot be moved into its own subfolder.',
      );
    }
  }
  assertUniqueFolderName(db, nextName, nextParentId, id);

  const now = new Date().toISOString();
  db.prepare(
    `UPDATE vault_folders
     SET name = ?, parent_id = ?, updated_at = ?
     WHERE id = ?`,
  ).run(nextName, nextParentId, now, id);
  return getVaultFolder(db, id);
}

export function deleteVaultFolder(db: DatabaseSync, id: string): boolean {
  const existing = db
    .prepare('SELECT id FROM vault_folders WHERE id = ?')
    .get(id);
  if (!existing) {
    return false;
  }
  const now = new Date().toISOString();
  inTransaction(db, () => {
    db.prepare(
      `WITH RECURSIVE descendants(id) AS (
         SELECT id FROM vault_folders WHERE id = ?
         UNION ALL
         SELECT f.id FROM vault_folders f
         JOIN descendants d ON f.parent_id = d.id
       )
       UPDATE vault_files
       SET folder_id = NULL, updated_at = ?
       WHERE folder_id IN (SELECT id FROM descendants)`,
    ).run(id, now);
    db.prepare('DELETE FROM vault_folders WHERE id = ?').run(id);
  });
  return true;
}

function getVaultTag(db: DatabaseSync, id: string): VaultTag | null {
  const row = db
    .prepare(
      `SELECT t.id, t.name, t.created_at, t.updated_at,
              COUNT(ft.file_id) AS file_count
       FROM vault_tags t
       LEFT JOIN vault_file_tags ft ON ft.tag_id = t.id
       WHERE t.id = ?
       GROUP BY t.id`,
    )
    .get(id) as VaultTagWithCountRow | undefined;
  return row ? rowToTag(row) : null;
}

export function listVaultTags(db: DatabaseSync): VaultTag[] {
  const rows = db
    .prepare(
      `SELECT t.id, t.name, t.created_at, t.updated_at,
              COUNT(ft.file_id) AS file_count
       FROM vault_tags t
       LEFT JOIN vault_file_tags ft ON ft.tag_id = t.id
       GROUP BY t.id
       ORDER BY lower(t.name) ASC, t.name ASC`,
    )
    .all() as unknown as VaultTagWithCountRow[];
  return rows.map(rowToTag);
}

function normalizeTags(value: unknown): string[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new VaultError(400, 'Tags must be a list of text values.');
  }
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (typeof raw !== 'string') {
      throw new VaultError(400, 'Tags must be a list of text values.');
    }
    const tag = raw.trim();
    if (tag.length === 0) {
      continue;
    }
    if (tag.length > MAX_TAG_LENGTH) {
      throw new VaultError(
        400,
        `Tags must be ${MAX_TAG_LENGTH} characters or fewer.`,
      );
    }
    const key = tag.toLocaleLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      tags.push(tag);
    }
  }
  if (tags.length > MAX_TAGS) {
    throw new VaultError(
      400,
      `A vault file can have at most ${MAX_TAGS} tags.`,
    );
  }
  return tags;
}

function resolveTags(
  db: DatabaseSync,
  tags: string[],
): { id: string; name: string }[] {
  const now = new Date().toISOString();
  const result: { id: string; name: string }[] = [];
  for (const tag of tags) {
    const existing = db
      .prepare(
        `SELECT id, name FROM vault_tags WHERE lower(name) = lower(?)`,
      )
      .get(tag) as { id: string; name: string } | undefined;
    if (existing) {
      result.push(existing);
      continue;
    }
    const id = randomUUID();
    db.prepare(
      `INSERT INTO vault_tags (id, name, created_at, updated_at)
       VALUES (?, ?, ?, ?)`,
    ).run(id, tag, now, now);
    result.push({ id, name: tag });
  }
  return result;
}

function replaceFileTags(
  db: DatabaseSync,
  fileId: string,
  tags: string[],
): void {
  const resolved = resolveTags(db, tags);
  db.prepare('DELETE FROM vault_file_tags WHERE file_id = ?').run(fileId);
  const insert = db.prepare(
    `INSERT INTO vault_file_tags (file_id, tag_id, position)
     VALUES (?, ?, ?)`,
  );
  resolved.forEach((tag, index) => {
    insert.run(fileId, tag.id, index);
  });
  db.prepare(
    `DELETE FROM vault_tags
     WHERE NOT EXISTS (
       SELECT 1 FROM vault_file_tags ft WHERE ft.tag_id = vault_tags.id
     )`,
  ).run();
}

function cleanupOrphanTags(db: DatabaseSync): void {
  db.prepare(
    `DELETE FROM vault_tags
     WHERE NOT EXISTS (
       SELECT 1 FROM vault_file_tags ft WHERE ft.tag_id = vault_tags.id
     )`,
  ).run();
}

export function renameVaultTag(
  db: DatabaseSync,
  id: string,
  input: unknown,
): VaultTag | null {
  const existing = db
    .prepare('SELECT id FROM vault_tags WHERE id = ?')
    .get(id);
  if (!existing) {
    return null;
  }
  if (!isRecord(input)) {
    throw new VaultError(400, 'Tag name is required.');
  }
  const body = input as Partial<RenameVaultTagRequest>;
  if (typeof body.name !== 'string' || body.name.trim().length === 0) {
    throw new VaultError(400, 'Tag name is required.');
  }
  const name = body.name.trim();
  if (name.length > MAX_TAG_LENGTH) {
    throw new VaultError(
      400,
      `Tags must be ${MAX_TAG_LENGTH} characters or fewer.`,
    );
  }
  const duplicate = db
    .prepare(
      'SELECT id FROM vault_tags WHERE lower(name) = lower(?) AND id != ?',
    )
    .get(name, id);
  if (duplicate) {
    throw new VaultError(409, 'A tag with that name already exists.');
  }
  const now = new Date().toISOString();
  db.prepare(
    'UPDATE vault_tags SET name = ?, updated_at = ? WHERE id = ?',
  ).run(name, now, id);
  return getVaultTag(db, id);
}

export function deleteVaultTag(db: DatabaseSync, id: string): boolean {
  const existing = db
    .prepare('SELECT id FROM vault_tags WHERE id = ?')
    .get(id);
  if (!existing) {
    return false;
  }
  db.prepare('DELETE FROM vault_tags WHERE id = ?').run(id);
  return true;
}

function normalizeFileName(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new VaultError(400, 'File name is required.');
  }
  const base = value.trim().split(/[\\/]/).pop() ?? '';
  if (base.length === 0 || base === '.' || base === '..') {
    throw new VaultError(400, 'File name is invalid.');
  }
  const safe = Array.from(base)
    .map((char) => (char.charCodeAt(0) < 32 ? '_' : char))
    .join('');
  if (safe.length > MAX_FILE_NAME_LENGTH) {
    throw new VaultError(
      400,
      `File name must be ${MAX_FILE_NAME_LENGTH} characters or fewer.`,
    );
  }
  return safe;
}

function extensionFromName(name: string): string {
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot >= name.length - 1) {
    return '';
  }
  const candidate = name.slice(dot + 1).toLowerCase();
  if (/^[a-z0-9]{1,20}$/.test(candidate)) {
    return candidate;
  }
  return '';
}

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
  xml: 'application/xml',
  zip: 'application/zip',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
};

function inferMimeType(extension: string): string {
  if (extension.length === 0) {
    return 'application/octet-stream';
  }
  return MIME_BY_EXTENSION[extension] ?? 'application/octet-stream';
}

function normalizeMimeType(value: unknown, extension: string): string {
  if (typeof value !== 'string') {
    return inferMimeType(extension);
  }
  const candidate = value.trim().toLowerCase();
  if (
    candidate.length > 0 &&
    candidate.length <= 100 &&
    /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/.test(candidate)
  ) {
    return candidate;
  }
  return inferMimeType(extension);
}

function normalizeLastModified(value: unknown): string {
  let date: Date;
  if (typeof value === 'number' && Number.isFinite(value)) {
    date = new Date(value);
  } else if (typeof value === 'string' && value.trim().length > 0) {
    date = new Date(value.trim());
  } else {
    throw new VaultError(400, 'Last modified date is invalid.');
  }
  if (Number.isNaN(date.getTime())) {
    throw new VaultError(400, 'Last modified date is invalid.');
  }
  return date.toISOString();
}

function normalizeFavorite(value: unknown, fallback: boolean): boolean {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== 'boolean') {
    throw new VaultError(400, 'Favorite must be true or false.');
  }
  return value;
}

function normalizeNotes(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new VaultError(400, 'Notes must be text.');
  }
  if (value.length > MAX_NOTES_LENGTH) {
    throw new VaultError(
      400,
      `Notes must be ${MAX_NOTES_LENGTH} characters or fewer.`,
    );
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function readAllFileTags(db: DatabaseSync): Map<string, string[]> {
  const rows = db
    .prepare(
      `SELECT ft.file_id, t.name
       FROM vault_file_tags ft
       JOIN vault_tags t ON t.id = ft.tag_id
       ORDER BY ft.file_id ASC, ft.position ASC, lower(t.name) ASC`,
    )
    .all() as unknown as VaultFileTagNameRow[];
  const map = new Map<string, string[]>();
  for (const row of rows) {
    const list = map.get(row.file_id);
    if (list) {
      list.push(row.name);
    } else {
      map.set(row.file_id, [row.name]);
    }
  }
  return map;
}

function rowToVaultFile(row: VaultFileRow, tags: string[]): VaultFile {
  return {
    id: row.id,
    originalName: row.original_name,
    mimeType: row.mime_type,
    extension: row.extension,
    size: row.size,
    createdAt: row.created_at,
    lastModifiedAt: row.last_modified_at,
    updatedAt: row.updated_at,
    folderId: row.folder_id,
    folderName: row.folder_name,
    tags,
    notes: row.notes,
    favorite: row.favorite === 1,
  };
}

const VAULT_FILE_SELECT = `
  SELECT f.id, f.original_name, f.stored_name, f.mime_type, f.extension,
         f.size, f.created_at, f.last_modified_at, f.updated_at,
         f.folder_id, fo.name AS folder_name, f.notes, f.favorite
  FROM vault_files f
  LEFT JOIN vault_folders fo ON fo.id = f.folder_id
`;

function getVaultFileRow(
  db: DatabaseSync,
  id: string,
): VaultFileRow | undefined {
  return db
    .prepare(`${VAULT_FILE_SELECT} WHERE f.id = ?`)
    .get(id) as VaultFileRow | undefined;
}

export function getVaultFile(
  db: DatabaseSync,
  id: string,
): VaultFile | null {
  const row = getVaultFileRow(db, id);
  if (!row) {
    return null;
  }
  const tags =
    readAllFileTags(db).get(row.id) ?? [];
  return rowToVaultFile(row, tags);
}

export function listVaultFiles(db: DatabaseSync): VaultFile[] {
  const rows = db
    .prepare(
      `${VAULT_FILE_SELECT}
       ORDER BY lower(f.original_name) ASC, f.id ASC`,
    )
    .all() as unknown as VaultFileRow[];
  const tagsByFile = readAllFileTags(db);
  return rows.map((row) =>
    rowToVaultFile(row, tagsByFile.get(row.id) ?? []),
  );
}

export function uploadVaultFile(
  db: DatabaseSync,
  dataDir: string,
  input: unknown,
): VaultFile {
  if (!isRecord(input)) {
    throw new VaultError(400, 'File upload details are required.');
  }
  const body = input as Partial<UploadVaultFileRequest>;
  const originalName = normalizeFileName(body.name);
  const extension = extensionFromName(originalName);
  const mimeType = normalizeMimeType(body.mimeType, extension);
  const lastModifiedAt = normalizeLastModified(body.lastModified);
  const folderId = parseFolderId(body.folderId);
  assertFolderExists(db, folderId);
  const tags = normalizeTags(body.tags);
  const notes = normalizeNotes(body.notes);
  if (typeof body.dataBase64 !== 'string' || body.dataBase64.length === 0) {
    throw new VaultError(400, 'Choose a file to upload.');
  }
  const data = Buffer.from(body.dataBase64, 'base64');
  if (data.length === 0) {
    throw new VaultError(400, 'Choose a non-empty file to upload.');
  }
  if (data.length > MAX_VAULT_FILE_BYTES) {
    throw new VaultError(
      400,
      `Files must be ${MAX_VAULT_FILE_BYTES / (1024 * 1024)} MB or smaller.`,
    );
  }

  const id = randomUUID();
  const storedName = extension.length > 0 ? `${id}.${extension}` : id;
  const vaultDir = join(dataDir, 'vault');
  mkdirSync(vaultDir, { recursive: true });
  const filePath = join(vaultDir, storedName);
  writeFileSync(filePath, data);

  const now = new Date().toISOString();
  try {
    inTransaction(db, () => {
      db.prepare(
        `INSERT INTO vault_files (
           id, original_name, stored_name, mime_type, extension, size,
           created_at, last_modified_at, updated_at, folder_id, notes
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        originalName,
        storedName,
        mimeType,
        extension,
        data.length,
        now,
        lastModifiedAt,
        now,
        folderId,
        notes,
      );
      replaceFileTags(db, id, tags);
    });
  } catch (error) {
    try {
      unlinkSync(filePath);
    } catch {
      // Ignore cleanup failure and surface the original error.
    }
    throw error;
  }

  return getVaultFile(db, id)!;
}

export function updateVaultFile(
  db: DatabaseSync,
  id: string,
  input: unknown,
): VaultFile | null {
  const existing = getVaultFileRow(db, id);
  if (!existing) {
    return null;
  }
  if (!isRecord(input)) {
    throw new VaultError(400, 'File details are required.');
  }
  const body = input as Partial<UpdateVaultFileRequest>;
  const nextName =
    body.name === undefined
      ? existing.original_name
      : normalizeFileName(body.name);
  const nextExtension =
    body.name === undefined ? existing.extension : extensionFromName(nextName);
  const nextFolderId =
    body.folderId === undefined
      ? existing.folder_id
      : parseFolderId(body.folderId);
  assertFolderExists(db, nextFolderId);
  const nextTags =
    body.tags === undefined ? null : normalizeTags(body.tags);
  const nextNotes =
    body.notes === undefined ? existing.notes : normalizeNotes(body.notes);
  const nextFavorite = normalizeFavorite(
    body.favorite,
    existing.favorite === 1,
  );
  const now = new Date().toISOString();

  inTransaction(db, () => {
    db.prepare(
      `UPDATE vault_files
       SET original_name = ?, extension = ?, folder_id = ?, notes = ?,
           favorite = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      nextName,
      nextExtension,
      nextFolderId,
      nextNotes,
      nextFavorite ? 1 : 0,
      now,
      id,
    );
    if (nextTags !== null) {
      replaceFileTags(db, id, nextTags);
    }
  });

  return getVaultFile(db, id);
}

export function deleteVaultFile(
  db: DatabaseSync,
  dataDir: string,
  id: string,
): boolean {
  const row = db
    .prepare('SELECT stored_name FROM vault_files WHERE id = ?')
    .get(id) as { stored_name: string } | undefined;
  if (!row) {
    return false;
  }
  const filePath = join(dataDir, 'vault', row.stored_name);
  if (existsSync(filePath)) {
    try {
      unlinkSync(filePath);
    } catch {
      throw new VaultError(500, 'Unable to remove the stored vault file.');
    }
  }
  inTransaction(db, () => {
    db.prepare('DELETE FROM vault_files WHERE id = ?').run(id);
    cleanupOrphanTags(db);
  });
  return true;
}

export function getVaultFileStorage(
  db: DatabaseSync,
  id: string,
): {
  storedName: string;
  originalName: string;
  mimeType: string;
  extension: string;
} | null {
  const row = db
    .prepare(
      `SELECT stored_name, original_name, mime_type, extension
       FROM vault_files WHERE id = ?`,
    )
    .get(id) as VaultFileStorageRow | undefined;
  if (!row) {
    return null;
  }
  return {
    storedName: row.stored_name,
    originalName: row.original_name,
    mimeType: row.mime_type,
    extension: row.extension,
  };
}

export function isPreviewableMimeType(mimeType: string): boolean {
  const normalized = mimeType.toLowerCase();
  if (normalized === 'application/pdf') {
    return true;
  }
  if (
    normalized === 'image/png' ||
    normalized === 'image/jpeg' ||
    normalized === 'image/webp' ||
    normalized === 'image/gif' ||
    normalized === 'image/bmp' ||
    normalized === 'image/avif'
  ) {
    return true;
  }
  return (
    normalized === 'text/plain' ||
    normalized === 'text/markdown' ||
    normalized === 'text/csv' ||
    normalized === 'application/json'
  );
}

export function readVaultFileContent(
  dataDir: string,
  storedName: string,
): Buffer {
  const filePath = join(dataDir, 'vault', storedName);
  if (!existsSync(filePath)) {
    throw new VaultError(404, 'Vault file content could not be found.');
  }
  try {
    return readFileSync(filePath);
  } catch {
    throw new VaultError(404, 'Vault file content could not be found.');
  }
}

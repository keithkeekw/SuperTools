import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  Bookmark,
  BookmarkCategory,
  BookmarkLoginType,
  BookmarkType,
} from '@supertools/shared';

export class BookmarkError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'BookmarkError';
    this.status = status;
  }
}

const MAX_TITLE_LENGTH = 200;
const MAX_URL_LENGTH = 2048;
const MAX_TAGS = 20;
const MAX_TAG_LENGTH = 32;
const MAX_CATEGORY_NAME_LENGTH = 100;

interface BookmarkRow {
  id: string;
  title: string;
  url: string;
  url_key: string;
  type_id: string;
  type_name: string;
  category_id: string;
  category_name: string;
  login_type: BookmarkLoginType;
  favorite: number;
  created_at: string;
  updated_at: string;
}

interface BookmarkTagRow {
  bookmark_id: string;
  tag: string;
  position: number;
}

interface CategoryRow {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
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

function rowToCategory(row: CategoryRow): BookmarkCategory {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToType(row: CategoryRow): BookmarkType {
  return {
    id: row.id,
    name: row.name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToBookmark(row: BookmarkRow, tags: string[]): Bookmark {
  return {
    id: row.id,
    title: row.title,
    url: row.url,
    typeId: row.type_id,
    typeName: row.type_name,
    categoryId: row.category_id,
    categoryName: row.category_name,
    loginType: row.login_type,
    tags,
    favorite: row.favorite === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function normalizeTitle(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new BookmarkError(400, 'Bookmark title is required.');
  }
  const title = value.trim();
  if (title.length > MAX_TITLE_LENGTH) {
    throw new BookmarkError(400, 'Bookmark title must be 200 characters or fewer.');
  }
  return title;
}

function normalizeUrl(value: unknown): { url: string; urlKey: string } {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new BookmarkError(400, 'Bookmark URL is required.');
  }
  const raw = value.trim();
  if (raw.length > MAX_URL_LENGTH) {
    throw new BookmarkError(400, 'Bookmark URL must be 2,048 characters or fewer.');
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new BookmarkError(
      400,
      'Bookmark URL must be a valid http:// or https:// address.',
    );
  }
  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.hostname.length === 0
  ) {
    throw new BookmarkError(
      400,
      'Bookmark URL must be a valid http:// or https:// address.',
    );
  }
  return { url: parsed.href, urlKey: parsed.href };
}

function normalizeFavorite(value: unknown, fallback: boolean): boolean {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== 'boolean') {
    throw new BookmarkError(400, 'Favorite must be true or false.');
  }
  return value;
}

const BOOKMARK_LOGIN_TYPES: readonly BookmarkLoginType[] = [
  'ms_sso',
  'freeipa',
  'normal_login',
];

function normalizeLoginType(
  value: unknown,
  fallback: BookmarkLoginType,
): BookmarkLoginType {
  if (value === undefined) {
    return fallback;
  }
  if (
    typeof value !== 'string' ||
    !BOOKMARK_LOGIN_TYPES.includes(value as BookmarkLoginType)
  ) {
    throw new BookmarkError(
      400,
      'Login type must be MS SSO, FreeIPA, or Normal Login.',
    );
  }
  return value as BookmarkLoginType;
}

function normalizeTags(value: unknown): string[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new BookmarkError(400, 'Tags must be a list of text values.');
  }

  const tags: string[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (typeof raw !== 'string') {
      throw new BookmarkError(400, 'Tags must be a list of text values.');
    }
    const tag = raw.trim();
    if (tag.length === 0) {
      continue;
    }
    if (tag.length > MAX_TAG_LENGTH) {
      throw new BookmarkError(400, 'Tags must be 32 characters or fewer.');
    }
    const key = tag.toLocaleLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      tags.push(tag);
    }
  }

  if (tags.length > MAX_TAGS) {
    throw new BookmarkError(400, 'A bookmark can have at most 20 tags.');
  }
  return tags;
}

function normalizeListName(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new BookmarkError(400, `${label} name is required.`);
  }
  const name = value.trim();
  if (name.length > MAX_CATEGORY_NAME_LENGTH) {
    throw new BookmarkError(400, `${label} name must be 100 characters or fewer.`);
  }
  return name;
}

function insertTags(db: DatabaseSync, bookmarkId: string, tags: string[]): void {
  const statement = db.prepare(
    'INSERT INTO bookmark_tags (bookmark_id, tag, position) VALUES (?, ?, ?)',
  );
  tags.forEach((tag, index) => {
    statement.run(bookmarkId, tag, index);
  });
}

function readTags(db: DatabaseSync, bookmarkId: string): string[] {
  const rows = db
    .prepare(
      'SELECT bookmark_id, tag, position FROM bookmark_tags WHERE bookmark_id = ? ORDER BY position ASC',
    )
    .all(bookmarkId) as unknown as BookmarkTagRow[];
  return rows.map((row) => row.tag);
}

const BOOKMARK_SELECT = `
  SELECT b.id, b.title, b.url, b.url_key, b.type_id, t.name AS type_name,
         b.category_id, c.name AS category_name, b.login_type, b.favorite,
         b.created_at, b.updated_at
  FROM bookmarks b
  JOIN bookmark_types t ON t.id = b.type_id
  JOIN bookmark_categories c ON c.id = b.category_id
`;

export function listBookmarks(db: DatabaseSync): Bookmark[] {
  const rows = db
    .prepare(
      `${BOOKMARK_SELECT}
       ORDER BY b.favorite DESC, b.title COLLATE NOCASE ASC, b.created_at DESC`,
    )
    .all() as unknown as BookmarkRow[];

  const tagRows = db
    .prepare(
      'SELECT bookmark_id, tag, position FROM bookmark_tags ORDER BY bookmark_id ASC, position ASC',
    )
    .all() as unknown as BookmarkTagRow[];
  const tagsByBookmark = new Map<string, string[]>();
  for (const row of tagRows) {
    const list = tagsByBookmark.get(row.bookmark_id);
    if (list) {
      list.push(row.tag);
    } else {
      tagsByBookmark.set(row.bookmark_id, [row.tag]);
    }
  }

  return rows.map((row) =>
    rowToBookmark(row, tagsByBookmark.get(row.id) ?? []),
  );
}

export function getBookmark(db: DatabaseSync, id: string): Bookmark | undefined {
  const row = db
    .prepare(`${BOOKMARK_SELECT} WHERE b.id = ?`)
    .get(id) as unknown as BookmarkRow | undefined;
  if (!row) {
    return undefined;
  }
  return rowToBookmark(row, readTags(db, id));
}

function assertUniqueUrl(
  db: DatabaseSync,
  urlKey: string,
  excludeId: string | null,
): void {
  const existing = excludeId
    ? db
        .prepare('SELECT id FROM bookmarks WHERE url_key = ? AND id <> ?')
        .get(urlKey, excludeId)
    : db.prepare('SELECT id FROM bookmarks WHERE url_key = ?').get(urlKey);
  if (existing) {
    throw new BookmarkError(409, 'A bookmark with this URL already exists.');
  }
}

export function getCategory(
  db: DatabaseSync,
  id: string,
): BookmarkCategory | undefined {
  const row = db
    .prepare(
      'SELECT id, name, created_at, updated_at FROM bookmark_categories WHERE id = ?',
    )
    .get(id) as unknown as CategoryRow | undefined;
  return row ? rowToCategory(row) : undefined;
}

export function listCategories(db: DatabaseSync): BookmarkCategory[] {
  const rows = db
    .prepare(
      `SELECT id, name, created_at, updated_at
       FROM bookmark_categories
       ORDER BY name COLLATE NOCASE ASC`,
    )
    .all() as unknown as CategoryRow[];
  return rows.map(rowToCategory);
}

function createNamedListEntry(
  db: DatabaseSync,
  table: 'bookmark_categories' | 'bookmark_types',
  label: 'Category' | 'Type',
  input: unknown,
): BookmarkCategory {
  if (!isRecord(input)) {
    throw new BookmarkError(400, `${label} details are required.`);
  }
  const name = normalizeListName(input.name, label);
  const existing = db
    .prepare(`SELECT id FROM ${table} WHERE lower(name) = lower(?)`)
    .get(name);
  if (existing) {
    throw new BookmarkError(
      409,
      `A ${label.toLocaleLowerCase()} with this name already exists.`,
    );
  }

  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO ${table} (id, name, created_at, updated_at)
     VALUES (?, ?, ?, ?)`,
  ).run(id, name, now, now);
  const row = db
    .prepare(
      `SELECT id, name, created_at, updated_at FROM ${table} WHERE id = ?`,
    )
    .get(id) as unknown as CategoryRow;
  return rowToCategory(row);
}

function deleteNamedListEntry(
  db: DatabaseSync,
  table: 'bookmark_categories' | 'bookmark_types',
  usageColumn: 'category_id' | 'type_id',
  label: 'category' | 'type',
  id: string,
): boolean {
  const existing = db
    .prepare(`SELECT id FROM ${table} WHERE id = ?`)
    .get(id);
  if (!existing) {
    return false;
  }
  const usage = db
    .prepare(`SELECT COUNT(*) AS count FROM bookmarks WHERE ${usageColumn} = ?`)
    .get(id) as unknown as { count: number };
  if (usage.count > 0) {
    throw new BookmarkError(
      409,
      `This ${label} is in use by bookmarks and cannot be deleted.`,
    );
  }
  const result = db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(id);
  return Number(result.changes) > 0;
}

export function createCategory(
  db: DatabaseSync,
  input: unknown,
): BookmarkCategory {
  return createNamedListEntry(db, 'bookmark_categories', 'Category', input);
}

export function deleteCategory(db: DatabaseSync, id: string): boolean {
  return deleteNamedListEntry(
    db,
    'bookmark_categories',
    'category_id',
    'category',
    id,
  );
}

export function getType(
  db: DatabaseSync,
  id: string,
): BookmarkType | undefined {
  const row = db
    .prepare(
      'SELECT id, name, created_at, updated_at FROM bookmark_types WHERE id = ?',
    )
    .get(id) as unknown as CategoryRow | undefined;
  return row ? rowToType(row) : undefined;
}

export function listTypes(db: DatabaseSync): BookmarkType[] {
  const rows = db
    .prepare(
      `SELECT id, name, created_at, updated_at
       FROM bookmark_types
       ORDER BY CASE id
         WHEN 'bookmark-type-tool' THEN 0
         WHEN 'bookmark-type-confluence' THEN 1
         WHEN 'bookmark-type-website' THEN 2
         ELSE 3
       END, name COLLATE NOCASE ASC`,
    )
    .all() as unknown as CategoryRow[];
  return rows.map(rowToType);
}

export function createType(db: DatabaseSync, input: unknown): BookmarkType {
  const created = createNamedListEntry(db, 'bookmark_types', 'Type', input);
  return rowToType({
    id: created.id,
    name: created.name,
    created_at: created.createdAt,
    updated_at: created.updatedAt,
  });
}

export function deleteType(db: DatabaseSync, id: string): boolean {
  return deleteNamedListEntry(db, 'bookmark_types', 'type_id', 'type', id);
}

function normalizeCategoryId(db: DatabaseSync, value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new BookmarkError(400, 'Bookmark category is required.');
  }
  const categoryId = value.trim();
  if (!getCategory(db, categoryId)) {
    throw new BookmarkError(400, 'Selected bookmark category does not exist.');
  }
  return categoryId;
}

function normalizeTypeId(db: DatabaseSync, value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new BookmarkError(400, 'Bookmark type is required.');
  }
  const typeId = value.trim();
  if (!getType(db, typeId)) {
    throw new BookmarkError(400, 'Selected bookmark type does not exist.');
  }
  return typeId;
}

export function createBookmark(db: DatabaseSync, input: unknown): Bookmark {
  if (!isRecord(input)) {
    throw new BookmarkError(400, 'Bookmark details are required.');
  }

  const title = normalizeTitle(input.title);
  const typeId = normalizeTypeId(db, input.typeId);
  const { url, urlKey } = normalizeUrl(input.url);
  const categoryId = normalizeCategoryId(db, input.categoryId);
  const loginType = normalizeLoginType(input.loginType, 'normal_login');
  const favorite = normalizeFavorite(input.favorite, false);
  const tags = normalizeTags(input.tags);
  assertUniqueUrl(db, urlKey, null);

  const id = randomUUID();
  const now = new Date().toISOString();
  inTransaction(db, () => {
    db.prepare(
      `INSERT INTO bookmarks
         (id, title, url, url_key, type_id, category_id, login_type, favorite, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      title,
      url,
      urlKey,
      typeId,
      categoryId,
      loginType,
      favorite ? 1 : 0,
      now,
      now,
    );
    insertTags(db, id, tags);
  });
  return getBookmark(db, id)!;
}

export function updateBookmark(
  db: DatabaseSync,
  id: string,
  input: unknown,
): Bookmark | undefined {
  const current = getBookmark(db, id);
  if (!current) {
    return undefined;
  }
  if (!isRecord(input)) {
    throw new BookmarkError(400, 'Bookmark update must be an object.');
  }

  const title = 'title' in input ? normalizeTitle(input.title) : current.title;
  const typeId =
    'typeId' in input ? normalizeTypeId(db, input.typeId) : current.typeId;
  const { url, urlKey } = normalizeUrl(
    'url' in input ? input.url : current.url,
  );
  const categoryId =
    'categoryId' in input
      ? normalizeCategoryId(db, input.categoryId)
      : current.categoryId;
  const loginType =
    'loginType' in input
      ? normalizeLoginType(input.loginType, current.loginType)
      : current.loginType;
  const favorite =
    'favorite' in input
      ? normalizeFavorite(input.favorite, current.favorite)
      : current.favorite;
  const tags = 'tags' in input ? normalizeTags(input.tags) : current.tags;
  assertUniqueUrl(db, urlKey, id);

  const updatedAt = new Date().toISOString();
  inTransaction(db, () => {
    db.prepare(
      `UPDATE bookmarks
       SET title = ?, url = ?, url_key = ?, type_id = ?, category_id = ?,
           login_type = ?, favorite = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      title,
      url,
      urlKey,
      typeId,
      categoryId,
      loginType,
      favorite ? 1 : 0,
      updatedAt,
      id,
    );
    if ('tags' in input) {
      db.prepare('DELETE FROM bookmark_tags WHERE bookmark_id = ?').run(id);
      insertTags(db, id, tags);
    }
  });
  return getBookmark(db, id);
}

export function deleteBookmark(db: DatabaseSync, id: string): boolean {
  const result = db.prepare('DELETE FROM bookmarks WHERE id = ?').run(id);
  return Number(result.changes) > 0;
}

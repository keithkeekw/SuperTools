import type { DatabaseSync } from 'node:sqlite';

const FAILURE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_FAVICON_BYTES = 1024 * 1024;
const MAX_HTML_BYTES = 256 * 1024;
const FETCH_TIMEOUT_MS = 6000;
const MAX_ICON_CANDIDATES = 5;

interface FaviconRow {
  origin: string;
  status: 'ok' | 'missing';
  mime_type: string | null;
  data: Uint8Array | null;
  fetched_at: string;
}

export type BookmarkFaviconResult =
  | { status: 'ok'; mimeType: string; data: Buffer }
  | { status: 'missing' };

function normalizeBookmarkOrigin(value: unknown): string | null {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return null;
  }
  try {
    const parsed = new URL(value.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function hasValidIconData(row: FaviconRow | undefined): boolean {
  return Boolean(
    row &&
      row.status === 'ok' &&
      row.mime_type &&
      row.data &&
      row.data.byteLength > 0,
  );
}

function isFresh(row: FaviconRow): boolean {
  if (hasValidIconData(row)) {
    return true;
  }
  const fetchedAt = Date.parse(row.fetched_at);
  if (Number.isNaN(fetchedAt)) {
    return false;
  }
  return Date.now() - fetchedAt < FAILURE_TTL_MS;
}

function startsWithBytes(
  bytes: Uint8Array,
  pattern: readonly number[],
  offset = 0,
): boolean {
  if (bytes.byteLength < offset + pattern.length) {
    return false;
  }
  return pattern.every((value, index) => bytes[offset + index] === value);
}

function asciiAt(bytes: Uint8Array, offset: number, length: number): string {
  if (bytes.byteLength < offset + length) {
    return '';
  }
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

function detectFaviconMime(
  bytes: Uint8Array,
  contentType: string | null,
): string | null {
  const headerType =
    (contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';

  if (startsWithBytes(bytes, [0, 0, 1, 0])) {
    return 'image/x-icon';
  }
  if (
    startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  ) {
    return 'image/png';
  }
  if (startsWithBytes(bytes, [0xff, 0xd8, 0xff])) {
    return 'image/jpeg';
  }
  const signature = asciiAt(bytes, 0, 6);
  if (signature === 'GIF87a' || signature === 'GIF89a') {
    return 'image/gif';
  }
  if (asciiAt(bytes, 0, 4) === 'RIFF' && asciiAt(bytes, 8, 4) === 'WEBP') {
    return 'image/webp';
  }
  if (
    headerType === 'image/svg+xml' ||
    asciiAt(bytes, 0, 4).toLowerCase() === '<svg'
  ) {
    return 'image/svg+xml';
  }
  if (
    headerType === 'image/x-icon' ||
    headerType === 'image/vnd.microsoft.icon'
  ) {
    return headerType;
  }
  if (/^image\/[a-z0-9.+-]+$/.test(headerType)) {
    return headerType;
  }
  return null;
}

async function readLimitedBody(
  response: Response,
  maxBytes: number,
): Promise<Uint8Array | null> {
  const lengthHeader = response.headers.get('content-length');
  if (lengthHeader) {
    const length = Number(lengthHeader);
    if (Number.isFinite(length) && length > maxBytes) {
      void response.body?.cancel().catch(() => undefined);
      return null;
    }
  }
  if (!response.body) {
    const buffer = new Uint8Array(await response.arrayBuffer());
    return buffer.byteLength > maxBytes ? null : buffer;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    if (!value) {
      continue;
    }
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

function isHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.hostname.length > 0
    );
  } catch {
    return false;
  }
}

async function fetchFaviconImage(
  url: string,
): Promise<{ mimeType: string; data: Buffer } | null> {
  if (!isHttpUrl(url)) {
    return null;
  }
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      redirect: 'follow',
      headers: {
        Accept:
          'image/avif,image/webp,image/png,image/svg+xml,image/*,*/*;q=0.8',
        'User-Agent': 'SuperTools Bookmark Favicon Fetcher',
      },
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      return null;
    }
    const bytes = await readLimitedBody(response, MAX_FAVICON_BYTES);
    if (!bytes || bytes.byteLength === 0) {
      return null;
    }
    const mimeType = detectFaviconMime(
      bytes,
      response.headers.get('content-type'),
    );
    if (!mimeType) {
      return null;
    }
    return { mimeType, data: Buffer.from(bytes) };
  } catch {
    return null;
  }
}

async function fetchPageHtml(origin: string): Promise<string | null> {
  try {
    const response = await fetch(`${origin}/`, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      redirect: 'follow',
      headers: {
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
        'User-Agent': 'SuperTools Bookmark Favicon Fetcher',
      },
    });
    if (!response.ok) {
      void response.body?.cancel().catch(() => undefined);
      return null;
    }
    const contentType =
      response.headers.get('content-type')?.toLowerCase() ?? '';
    if (
      contentType.length > 0 &&
      !contentType.includes('text/html') &&
      !contentType.includes('application/xhtml+xml')
    ) {
      void response.body?.cancel().catch(() => undefined);
      return null;
    }
    const bytes = await readLimitedBody(response, MAX_HTML_BYTES);
    if (!bytes || bytes.byteLength === 0) {
      return null;
    }
    const html = Buffer.from(bytes).toString('utf8');
    if (!/<(?:!doctype\s+html|html|head|link)\b/i.test(html)) {
      return null;
    }
    return html;
  } catch {
    return null;
  }
}

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function parseAttributes(tag: string): Map<string, string> {
  const attributes = new Map<string, string>();
  const pattern =
    /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  for (const match of tag.matchAll(pattern)) {
    const name = match[1]?.toLowerCase();
    if (!name) {
      continue;
    }
    attributes.set(name, decodeHtmlEntities(match[2] ?? match[3] ?? match[4] ?? ''));
  }
  return attributes;
}

function extractIconCandidates(html: string, origin: string): string[] {
  const primary: string[] = [];
  const secondary: string[] = [];
  const seen = new Set<string>();
  for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
    const attributes = parseAttributes(match[0]);
    const rel = (attributes.get('rel') ?? '').toLowerCase().split(/\s+/);
    const href = attributes.get('href')?.trim();
    if (!href) {
      continue;
    }
    const isIcon = rel.includes('icon');
    const isAppleIcon = rel.includes('apple-touch-icon');
    if (!isIcon && !isAppleIcon) {
      continue;
    }
    let resolved: string;
    try {
      resolved = new URL(href, `${origin}/`).href;
    } catch {
      continue;
    }
    if (!isHttpUrl(resolved) || seen.has(resolved)) {
      continue;
    }
    seen.add(resolved);
    (isIcon ? primary : secondary).push(resolved);
  }
  return [...primary, ...secondary].slice(0, MAX_ICON_CANDIDATES);
}

async function fetchFavicon(
  origin: string,
): Promise<{ mimeType: string; data: Buffer } | null> {
  const direct = await fetchFaviconImage(`${origin}/favicon.ico`);
  if (direct) {
    return direct;
  }
  const html = await fetchPageHtml(origin);
  if (!html) {
    return null;
  }
  for (const candidate of extractIconCandidates(html, origin)) {
    const icon = await fetchFaviconImage(candidate);
    if (icon) {
      return icon;
    }
  }
  return null;
}

export class BookmarkFaviconCache {
  private readonly db: DatabaseSync;
  private readonly inFlight = new Map<
    string,
    Promise<BookmarkFaviconResult>
  >();

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  private isKnownOrigin(origin: string): boolean {
    const rows = this.db.prepare('SELECT url FROM bookmarks').all() as {
      url: string;
    }[];
    return rows.some((row) => normalizeBookmarkOrigin(row.url) === origin);
  }

  private readRow(origin: string): FaviconRow | undefined {
    return this.db
      .prepare(
        `SELECT origin, status, mime_type, data, fetched_at
         FROM bookmark_favicons WHERE origin = ?`,
      )
      .get(origin) as FaviconRow | undefined;
  }

  private saveRow(
    origin: string,
    status: 'ok' | 'missing',
    mimeType: string | null,
    data: Uint8Array | null,
    fetchedAt: string,
  ): void {
    this.db
      .prepare(
        `INSERT INTO bookmark_favicons (
          origin, status, mime_type, data, fetched_at
        ) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(origin) DO UPDATE SET
          status = excluded.status,
          mime_type = excluded.mime_type,
          data = excluded.data,
          fetched_at = excluded.fetched_at`,
      )
      .run(origin, status, mimeType, data, fetchedAt);
  }

  private rowResult(row: FaviconRow | undefined): BookmarkFaviconResult {
    if (row && hasValidIconData(row)) {
      return {
        status: 'ok',
        mimeType: row.mime_type!,
        data: Buffer.from(row.data!),
      };
    }
    return { status: 'missing' };
  }

  private async refresh(
    origin: string,
    existing: FaviconRow | undefined,
  ): Promise<BookmarkFaviconResult> {
    const fetched = await fetchFavicon(origin);
    const now = new Date().toISOString();
    if (fetched) {
      this.saveRow(origin, 'ok', fetched.mimeType, fetched.data, now);
      return { status: 'ok', ...fetched };
    }
    if (existing && hasValidIconData(existing)) {
      this.saveRow(
        origin,
        'ok',
        existing.mime_type!,
        existing.data!,
        now,
      );
      return this.rowResult(existing);
    }
    this.saveRow(origin, 'missing', null, null, now);
    return { status: 'missing' };
  }

  async get(rawUrl: unknown): Promise<BookmarkFaviconResult> {
    const origin = normalizeBookmarkOrigin(rawUrl);
    if (!origin || !this.isKnownOrigin(origin)) {
      return { status: 'missing' };
    }
    const row = this.readRow(origin);
    if (row && isFresh(row)) {
      return this.rowResult(row);
    }
    const pending = this.inFlight.get(origin);
    if (pending) {
      return pending;
    }
    const refresh = this.refresh(origin, row).finally(() => {
      this.inFlight.delete(origin);
    });
    this.inFlight.set(origin, refresh);
    return refresh;
  }
}

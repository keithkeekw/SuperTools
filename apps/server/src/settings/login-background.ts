import type { DatabaseSync } from 'node:sqlite';
import type {
  LoginBackgroundSettings,
  UpdateLoginBackgroundRequest,
} from '@supertools/shared';

export const MAX_LOGIN_BACKGROUND_BYTES = 10 * 1024 * 1024;
export const LOGIN_BACKGROUND_BODY_LIMIT = 20 * 1024 * 1024;
export const LOGIN_BACKGROUND_URL = '/api/login/background';

export class LoginBackgroundError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'LoginBackgroundError';
    this.status = status;
  }
}

interface LoginBackgroundMetaRow {
  mime_type: string;
  size: number;
  updated_at: string;
}

interface LoginBackgroundRow {
  mime_type: string;
  data: Uint8Array;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function detectImageMimeType(data: Buffer): string | null {
  if (
    data.length >= 8 &&
    data[0] === 0x89 &&
    data[1] === 0x50 &&
    data[2] === 0x4e &&
    data[3] === 0x47 &&
    data[4] === 0x0d &&
    data[5] === 0x0a &&
    data[6] === 0x1a &&
    data[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    data.length >= 3 &&
    data[0] === 0xff &&
    data[1] === 0xd8 &&
    data[2] === 0xff
  ) {
    return 'image/jpeg';
  }
  if (data.length >= 6) {
    const signature = data.toString('ascii', 0, 6);
    if (signature === 'GIF87a' || signature === 'GIF89a') {
      return 'image/gif';
    }
  }
  if (
    data.length >= 12 &&
    data.toString('ascii', 0, 4) === 'RIFF' &&
    data.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export function getLoginBackgroundSettings(
  db: DatabaseSync,
): LoginBackgroundSettings {
  const row = db
    .prepare(
      `SELECT mime_type, length(data) AS size, updated_at
       FROM login_background WHERE id = 1`,
    )
    .get() as LoginBackgroundMetaRow | undefined;
  if (!row) {
    return {
      custom: false,
      mimeType: null,
      size: null,
      updatedAt: null,
      url: LOGIN_BACKGROUND_URL,
    };
  }
  return {
    custom: true,
    mimeType: row.mime_type,
    size: row.size,
    updatedAt: row.updated_at,
    url: LOGIN_BACKGROUND_URL,
  };
}

export function getLoginBackgroundImage(
  db: DatabaseSync,
): { mimeType: string; data: Buffer } | null {
  const row = db
    .prepare('SELECT mime_type, data FROM login_background WHERE id = 1')
    .get() as LoginBackgroundRow | undefined;
  if (!row) {
    return null;
  }
  return {
    mimeType: row.mime_type,
    data: Buffer.from(row.data),
  };
}

export function saveLoginBackground(
  db: DatabaseSync,
  input: unknown,
): LoginBackgroundSettings {
  if (!isRecord(input)) {
    throw new LoginBackgroundError(
      400,
      'Login image settings must be an object.',
    );
  }
  const body = input as Partial<UpdateLoginBackgroundRequest>;
  if (
    typeof body.dataBase64 !== 'string' ||
    body.dataBase64.length === 0
  ) {
    throw new LoginBackgroundError(400, 'Choose an image to upload.');
  }
  const data = Buffer.from(body.dataBase64, 'base64');
  if (data.length === 0) {
    throw new LoginBackgroundError(400, 'Choose an image to upload.');
  }
  if (data.length > MAX_LOGIN_BACKGROUND_BYTES) {
    throw new LoginBackgroundError(
      400,
      'Login image must be 10 MB or smaller.',
    );
  }
  const mimeType = detectImageMimeType(data);
  if (!mimeType) {
    throw new LoginBackgroundError(
      400,
      'Login image must be a PNG, JPEG, WebP, or GIF file.',
    );
  }
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO login_background (id, mime_type, data, updated_at)
     VALUES (1, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       mime_type = excluded.mime_type,
       data = excluded.data,
       updated_at = excluded.updated_at`,
  ).run(mimeType, data, now);
  return getLoginBackgroundSettings(db);
}

export function deleteLoginBackground(
  db: DatabaseSync,
): LoginBackgroundSettings {
  db.prepare('DELETE FROM login_background WHERE id = 1').run();
  return getLoginBackgroundSettings(db);
}

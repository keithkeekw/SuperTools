import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export const DEFAULT_ADMIN_USERNAME = 'admin';
export const DEFAULT_ADMIN_PASSWORD = 'supertools@2810';

const HASH_KEY_LENGTH = 64;

interface CredentialRow {
  password_hash: string;
  password_salt: string;
}

/**
 * Returns the first password-rule violation, or `null` when the password meets
 * the admin policy: at least 12 characters with a letter, a number, and a
 * special (non-alphanumeric) character.
 */
export function validateNewPassword(password: string): string | null {
  if (password.length < 12) {
    return 'Password must be at least 12 characters long.';
  }
  if (!/[A-Za-z]/.test(password)) {
    return 'Password must include at least one letter.';
  }
  if (!/[0-9]/.test(password)) {
    return 'Password must include at least one number.';
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return 'Password must include at least one special character.';
  }
  return null;
}

export function hashPassword(
  password: string,
  salt: string = randomBytes(16).toString('hex'),
): { hash: string; salt: string } {
  const hash = scryptSync(password, salt, HASH_KEY_LENGTH).toString('hex');
  return { hash, salt };
}

export function verifyPasswordHash(password: string, hash: string, salt: string): boolean {
  const expected = Buffer.from(hash, 'hex');
  const actual = scryptSync(password, salt, expected.length);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function readCredentials(db: DatabaseSync): CredentialRow | undefined {
  return db
    .prepare('SELECT password_hash, password_salt FROM admin_credentials WHERE id = 1')
    .get() as CredentialRow | undefined;
}

export function verifyAdminCredentials(
  db: DatabaseSync,
  username: string,
  password: string,
): boolean {
  if (username !== DEFAULT_ADMIN_USERNAME) {
    return false;
  }

  const row = readCredentials(db);
  if (!row) {
    return password === DEFAULT_ADMIN_PASSWORD;
  }

  return verifyPasswordHash(password, row.password_hash, row.password_salt);
}

export function storeAdminPassword(db: DatabaseSync, newPassword: string): void {
  const { hash, salt } = hashPassword(newPassword);
  db.prepare(
    `INSERT INTO admin_credentials (id, password_hash, password_salt, updated_at)
     VALUES (1, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       password_hash = excluded.password_hash,
       password_salt = excluded.password_salt,
       updated_at = excluded.updated_at`,
  ).run(hash, salt, new Date().toISOString());
}

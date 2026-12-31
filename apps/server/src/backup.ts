import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { DatabaseSync, backup as sqliteBackup } from 'node:sqlite';
import { runMigrations } from './db/migrate.ts';

export const MAX_BACKUP_BYTES = 200 * 1024 * 1024;

const SQLITE_HEADER = 'SQLite format 3\u0000';

export class BackupError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'BackupError';
    this.status = status;
  }
}

function timestampForFilename(date: Date): string {
  return date.toISOString().replace(/[:.]/g, '-');
}

export function buildBackupFilename(date = new Date()): string {
  return `supertools-backup-${timestampForFilename(date)}.db`;
}

function isSafeVaultStoredName(name: string): boolean {
  return (
    name.length > 0 &&
    name !== '.' &&
    name !== '..' &&
    !name.includes('..') &&
    /^[A-Za-z0-9._-]+$/.test(name)
  );
}

function embedVaultFilesInBackup(
  snapshotFile: string,
  dataDir: string,
): void {
  const snapshot = new DatabaseSync(snapshotFile);
  try {
    const hasVaultFiles = snapshot
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'vault_files'",
      )
      .get();
    if (!hasVaultFiles) {
      return;
    }
    snapshot.exec(
      `CREATE TABLE backup_vault_files (
         stored_name TEXT PRIMARY KEY,
         data BLOB NOT NULL
       )`,
    );
    const rows = snapshot
      .prepare('SELECT stored_name FROM vault_files')
      .all() as { stored_name: string }[];
    const insert = snapshot.prepare(
      'INSERT OR REPLACE INTO backup_vault_files (stored_name, data) VALUES (?, ?)',
    );
    const vaultDir = join(dataDir, 'vault');
    for (const row of rows) {
      if (!isSafeVaultStoredName(row.stored_name)) {
        continue;
      }
      const path = join(vaultDir, row.stored_name);
      if (existsSync(path)) {
        insert.run(row.stored_name, readFileSync(path));
      }
    }
  } finally {
    snapshot.close();
  }
}

function restoreVaultFilesFromBackup(
  db: DatabaseSync,
  dataDir: string,
): void {
  const hasBackupVaultFiles = db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'backup_vault_files'",
    )
    .get();
  if (!hasBackupVaultFiles) {
    return;
  }
  const rows = db
    .prepare('SELECT stored_name, data FROM backup_vault_files')
    .all() as { stored_name: string; data: Uint8Array }[];
  const vaultDir = join(dataDir, 'vault');
  mkdirSync(vaultDir, { recursive: true });
  const restoredNames = new Set<string>();
  for (const row of rows) {
    if (!isSafeVaultStoredName(row.stored_name)) {
      continue;
    }
    writeFileSync(join(vaultDir, row.stored_name), Buffer.from(row.data));
    restoredNames.add(row.stored_name);
  }
  for (const existing of readdirSync(vaultDir)) {
    if (!restoredNames.has(existing)) {
      rmSync(join(vaultDir, existing), { recursive: true, force: true });
    }
  }
  db.exec('DROP TABLE backup_vault_files');
}

export async function createBackupBuffer(
  db: DatabaseSync,
  dataDir?: string,
): Promise<Buffer> {
  const dir = mkdtempSync(join(tmpdir(), 'supertools-backup-'));
  const file = join(dir, 'backup.db');
  try {
    await sqliteBackup(db, file);
    if (dataDir) {
      embedVaultFilesInBackup(file, dataDir);
    }
    return readFileSync(file);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function validateBackupBuffer(buffer: Buffer): void {
  if (buffer.length === 0) {
    throw new BackupError(400, 'Choose a non-empty SQLite backup file.');
  }
  if (buffer.length > MAX_BACKUP_BYTES) {
    throw new BackupError(413, 'Backup file must be 200 MB or smaller.');
  }
  if (
    buffer.length < 16 ||
    buffer.subarray(0, 16).toString('utf8') !== SQLITE_HEADER
  ) {
    throw new BackupError(
      400,
      'Choose a valid SuperTools SQLite backup file.',
    );
  }

  const dir = mkdtempSync(join(tmpdir(), 'supertools-restore-'));
  const file = join(dir, 'backup.db');
  writeFileSync(file, buffer);
  let testDb: DatabaseSync | null = null;
  try {
    testDb = new DatabaseSync(file, { readOnly: true });
    const integrityRows = testDb
      .prepare('PRAGMA integrity_check')
      .all() as Record<string, unknown>[];
    const integrityValue =
      integrityRows.length === 1
        ? Object.values(integrityRows[0] ?? {})[0]
        : null;
    if (integrityValue !== 'ok') {
      throw new BackupError(
        400,
        'Backup file failed the SQLite integrity check.',
      );
    }

    const tables = testDb
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all() as { name: string }[];
    const tableNames = new Set(tables.map((table) => table.name));
    for (const required of [
      'schema_migrations',
      'app_meta',
      'admin_credentials',
      'tool_settings',
    ]) {
      if (!tableNames.has(required)) {
        throw new BackupError(
          400,
          'This SQLite file is not a valid SuperTools backup.',
        );
      }
    }

    const migrations = testDb
      .prepare('SELECT name FROM schema_migrations')
      .all() as { name: string }[];
    if (!migrations.some((row) => row.name === '0001_init.sql')) {
      throw new BackupError(
        400,
        'This SQLite file is not a valid SuperTools backup.',
      );
    }
  } catch (error) {
    if (error instanceof BackupError) {
      throw error;
    }
    throw new BackupError(
      400,
      'This SQLite file is not a valid SuperTools backup.',
    );
  } finally {
    testDb?.close();
    rmSync(dir, { recursive: true, force: true });
  }
}

async function createSafetyBackup(
  db: DatabaseSync,
  dbPath: string,
): Promise<string> {
  const backupsDir = join(dirname(dbPath), 'backups');
  mkdirSync(backupsDir, { recursive: true });
  const filename = `pre-restore-${timestampForFilename(new Date())}.db`;
  await sqliteBackup(db, join(backupsDir, filename));
  return `backups/${filename}`;
}

function removeDatabaseSidecars(dbPath: string): void {
  for (const suffix of ['-wal', '-shm']) {
    const path = `${dbPath}${suffix}`;
    if (existsSync(path)) {
      unlinkSync(path);
    }
  }
}

function openRestoredDatabase(db: DatabaseSync): void {
  db.open();
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');
  runMigrations(db);
}

export async function restoreBackupFromBuffer({
  db,
  dbPath,
  dataDir,
  buffer,
  stopService,
  startService,
}: {
  db: DatabaseSync;
  dbPath: string;
  dataDir?: string;
  buffer: Buffer;
  stopService: () => Promise<void>;
  startService: () => void;
}): Promise<{ safetyBackup: string; restoredAt: string }> {
  validateBackupBuffer(buffer);
  if (dbPath === ':memory:') {
    throw new BackupError(
      400,
      'Restoring backups is not supported for in-memory databases.',
    );
  }

  const safetyBackup = await createSafetyBackup(db, dbPath);
  const safetyBackupPath = join(dirname(dbPath), safetyBackup);
  const tempDir = mkdtempSync(join(dirname(dbPath), '.restore-'));
  const uploadPath = join(tempDir, 'upload.db');
  writeFileSync(uploadPath, buffer);

  try {
    await stopService();
    db.close();
    removeDatabaseSidecars(dbPath);
    copyFileSync(uploadPath, dbPath);
    openRestoredDatabase(db);
    restoreVaultFilesFromBackup(db, dataDir ?? dirname(dbPath));
    startService();
    return {
      safetyBackup,
      restoredAt: new Date().toISOString(),
    };
  } catch (error) {
    try {
      if (db.isOpen) {
        db.close();
      }
      removeDatabaseSidecars(dbPath);
      copyFileSync(safetyBackupPath, dbPath);
      openRestoredDatabase(db);
      startService();
    } catch {
      // If rollback also fails, surface the original restore error.
    }
    if (error instanceof BackupError) {
      throw error;
    }
    throw new BackupError(
      500,
      'Unable to restore the backup. The previous database was kept.',
    );
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

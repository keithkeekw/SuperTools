import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { runMigrations } from './migrate.ts';

export interface OpenDatabaseOptions {
  /** Path to the SQLite database file, or `:memory:` for an in-memory DB. */
  dbPath: string;
  /** Override the migrations directory (mainly for tests). */
  migrationsDir?: string;
}

/**
 * Opens the SQLite database, sets the pragmas we rely on, and applies pending
 * migrations. Works with the built-in `node:sqlite` module on Node 24.16+ and
 * Node 26 (where `DatabaseSync` remains available as a deprecated alias of
 * `Database`).
 */
export function openDatabase({ dbPath, migrationsDir }: OpenDatabaseOptions): DatabaseSync {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);

  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec('PRAGMA busy_timeout = 5000');

  runMigrations(db, migrationsDir);

  return db;
}

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

const DEFAULT_MIGRATIONS_DIR = join(import.meta.dirname, 'migrations');

interface MigrationRow {
  name: string;
}

/**
 * Applies every `*.sql` file in `migrationsDir` that has not been recorded in
 * `schema_migrations`, in filename order. Each migration runs inside its own
 * transaction together with its bookkeeping row.
 *
 * Returns the names of the migrations that were applied in this call.
 */
export function runMigrations(
  db: DatabaseSync,
  migrationsDir: string = DEFAULT_MIGRATIONS_DIR,
): string[] {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    ) STRICT
  `);

  const applied = new Set(
    (db.prepare('SELECT name FROM schema_migrations').all() as unknown as MigrationRow[]).map(
      (row) => row.name,
    ),
  );

  const files = readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  const newlyApplied: string[] = [];
  const record = db.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)');

  for (const file of files) {
    if (applied.has(file)) {
      continue;
    }

    const sql = readFileSync(join(migrationsDir, file), 'utf8');

    db.exec('BEGIN');
    try {
      db.exec(sql);
      record.run(file, new Date().toISOString());
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw new Error(`Migration failed: ${file}`, { cause: error });
    }

    newlyApplied.push(file);
  }

  return newlyApplied;
}

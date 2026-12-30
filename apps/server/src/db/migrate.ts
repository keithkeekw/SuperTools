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

  // Table rebuilds (for example, changing a CHECK constraint on a parent table
  // referenced by child tables) need foreign key enforcement disabled so DROP
  // TABLE does not cascade-delete child rows. Re-enable and verify integrity
  // after every migration.
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    for (const file of files) {
      if (applied.has(file)) {
        continue;
      }

      const sql = readFileSync(join(migrationsDir, file), 'utf8');

      db.exec('BEGIN');
      try {
        db.exec(sql);
        record.run(file, new Date().toISOString());
        const violations = db.prepare('PRAGMA foreign_key_check').all();
        if (violations.length > 0) {
          throw new Error('Foreign key check failed after migration.');
        }
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw new Error(`Migration failed: ${file}`, { cause: error });
      }

      newlyApplied.push(file);
    }
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }

  return newlyApplied;
}

import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  UpdateWorldClockSettingsRequest,
  WorldClock,
  WorldClockSettings,
} from '@supertools/shared';

export const MAX_WORLD_CLOCKS = 5;

export class WorldClockSettingsError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'WorldClockSettingsError';
    this.status = status;
  }
}

interface WorldClockRow {
  id: string;
  label: string;
  time_zone: string;
  updated_at: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

function clockFromRow(row: WorldClockRow): WorldClock {
  return {
    id: row.id,
    label: row.label,
    timeZone: row.time_zone,
  };
}

export function getWorldClockSettings(db: DatabaseSync): WorldClockSettings {
  const rows = db
    .prepare(
      `SELECT id, label, time_zone, updated_at
       FROM world_clocks
       ORDER BY position ASC, created_at ASC`,
    )
    .all() as unknown as WorldClockRow[];
  let updatedAt: string | null = null;
  for (const row of rows) {
    if (updatedAt === null || row.updated_at > updatedAt) {
      updatedAt = row.updated_at;
    }
  }
  return {
    clocks: rows.map(clockFromRow),
    updatedAt,
  };
}

function normalizeClocks(input: unknown): {
  label: string;
  timeZone: string;
}[] {
  if (!isRecord(input)) {
    throw new WorldClockSettingsError(
      400,
      'World clock settings must be an object.',
    );
  }
  const body = input as Partial<UpdateWorldClockSettingsRequest>;
  if (!Array.isArray(body.clocks)) {
    throw new WorldClockSettingsError(
      400,
      'World clock settings must include a clocks array.',
    );
  }
  if (body.clocks.length > MAX_WORLD_CLOCKS) {
    throw new WorldClockSettingsError(
      400,
      `You can configure up to ${MAX_WORLD_CLOCKS} world clocks.`,
    );
  }

  const result: { label: string; timeZone: string }[] = [];
  body.clocks.forEach((clock: unknown, index: number) => {
    const position = index + 1;
    if (!isRecord(clock)) {
      throw new WorldClockSettingsError(
        400,
        `World clock ${position} is invalid.`,
      );
    }
    const label = typeof clock.label === 'string' ? clock.label.trim() : '';
    if (label.length === 0) {
      throw new WorldClockSettingsError(
        400,
        `World clock ${position} needs a label.`,
      );
    }
    if (label.length > 32) {
      throw new WorldClockSettingsError(
        400,
        `World clock ${position} label must be 32 characters or fewer.`,
      );
    }
    const timeZone =
      typeof clock.timeZone === 'string' ? clock.timeZone.trim() : '';
    if (timeZone.length === 0 || !isValidTimeZone(timeZone)) {
      throw new WorldClockSettingsError(
        400,
        `World clock ${position} has an invalid time zone.`,
      );
    }
    result.push({ label, timeZone });
  });
  return result;
}

export function saveWorldClockSettings(
  db: DatabaseSync,
  input: unknown,
): WorldClockSettings {
  const normalized = normalizeClocks(input);
  const now = new Date().toISOString();
  const clocks: WorldClock[] = normalized.map((clock) => ({
    id: `world-clock-${randomUUID()}`,
    label: clock.label,
    timeZone: clock.timeZone,
  }));

  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM world_clocks').run();
    const insert = db.prepare(
      `INSERT INTO world_clocks
         (id, label, time_zone, position, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    clocks.forEach((clock, index) => {
      insert.run(clock.id, clock.label, clock.timeZone, index, now, now);
    });
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }

  return {
    clocks,
    updatedAt: now,
  };
}

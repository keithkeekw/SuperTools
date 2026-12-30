import type { DatabaseSync } from 'node:sqlite';

interface ToolSettingRow {
  enabled: number;
}

interface ToolPositionRow {
  tool_id: string;
  position: number | null;
}

export function isToolEnabled(db: DatabaseSync, toolId: string): boolean {
  const row = db
    .prepare('SELECT enabled FROM tool_settings WHERE tool_id = ?')
    .get(toolId) as ToolSettingRow | undefined;
  return row ? row.enabled === 1 : true;
}

export function setToolEnabled(db: DatabaseSync, toolId: string, enabled: boolean): void {
  db.prepare(
    `INSERT INTO tool_settings (tool_id, enabled, updated_at)
     VALUES (?, ?, ?)
     ON CONFLICT(tool_id) DO UPDATE SET
       enabled = excluded.enabled,
       updated_at = excluded.updated_at`,
  ).run(toolId, enabled ? 1 : 0, new Date().toISOString());
}

export function orderToolsBySetting<T extends { id: string }>(
  db: DatabaseSync,
  tools: readonly T[],
): T[] {
  const rows = db
    .prepare('SELECT tool_id, position FROM tool_settings WHERE position IS NOT NULL')
    .all() as unknown as ToolPositionRow[];
  const positions = new Map<string, number>();
  for (const row of rows) {
    if (row.position !== null) {
      positions.set(row.tool_id, row.position);
    }
  }
  return tools
    .map((tool, index) => ({ tool, index }))
    .sort((left, right) => {
      const leftPosition = positions.get(left.tool.id) ?? Number.POSITIVE_INFINITY;
      const rightPosition = positions.get(right.tool.id) ?? Number.POSITIVE_INFINITY;
      if (leftPosition !== rightPosition) {
        return leftPosition - rightPosition;
      }
      return left.index - right.index;
    })
    .map((entry) => entry.tool);
}

export function setToolOrder(db: DatabaseSync, ids: readonly string[]): void {
  const now = new Date().toISOString();
  const statement = db.prepare(
    `INSERT INTO tool_settings (tool_id, enabled, position, updated_at)
     VALUES (?, 1, ?, ?)
     ON CONFLICT(tool_id) DO UPDATE SET
       position = excluded.position`,
  );
  db.exec('BEGIN');
  try {
    ids.forEach((id, index) => {
      statement.run(id, index, now);
    });
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

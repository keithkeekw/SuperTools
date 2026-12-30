import type { DatabaseSync } from 'node:sqlite';
import type {
  ShortcutBinding,
  ShortcutBindings,
  ShortcutSettings,
  UpdateShortcutSettingsRequest,
} from '@supertools/shared';

export class ShortcutSettingsError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ShortcutSettingsError';
    this.status = status;
  }
}

export const DEFAULT_SHORTCUT_BINDINGS: ShortcutBindings = {
  sidebar: { primary: true, shift: false, alt: false, key: 'b' },
  theme: { primary: true, shift: true, alt: false, key: 'l' },
  commandMenu: { primary: true, shift: false, alt: false, key: 'k' },
};

const ACTIONS: {
  key: keyof ShortcutBindings;
  label: string;
  column: 'sidebar' | 'theme' | 'command_menu';
}[] = [
  { key: 'sidebar', label: 'Toggle Sidebar', column: 'sidebar' },
  { key: 'theme', label: 'Toggle Light/Dark Mode', column: 'theme' },
  { key: 'commandMenu', label: 'Command Menu', column: 'command_menu' },
];

interface ShortcutSettingsRow {
  sidebar: string;
  theme: string;
  command_menu: string;
  updated_at: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cloneBinding(binding: ShortcutBinding): ShortcutBinding {
  return { ...binding };
}

function cloneBindings(bindings: ShortcutBindings): ShortcutBindings {
  return {
    sidebar: cloneBinding(bindings.sidebar),
    theme: cloneBinding(bindings.theme),
    commandMenu: cloneBinding(bindings.commandMenu),
  };
}

function normalizeKey(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const key = value.trim().toLowerCase();
  if (/^f([1-9]|1[0-2])$/.test(key)) {
    return key;
  }
  if (Array.from(key).length === 1 && !/\s/.test(key)) {
    return key;
  }
  return null;
}

function normalizeBinding(
  value: unknown,
  label: string,
): ShortcutBinding {
  if (!isRecord(value)) {
    throw new ShortcutSettingsError(
      400,
      `${label} shortcut must be a valid shortcut.`,
    );
  }
  const primary = value.primary;
  const shift = value.shift;
  const alt = value.alt;
  if (
    typeof primary !== 'boolean' ||
    typeof shift !== 'boolean' ||
    typeof alt !== 'boolean'
  ) {
    throw new ShortcutSettingsError(
      400,
      `${label} shortcut modifiers are invalid.`,
    );
  }
  const key = normalizeKey(value.key);
  if (!key) {
    throw new ShortcutSettingsError(
      400,
      `${label} shortcut key must be a letter, number, symbol, or F1–F12.`,
    );
  }
  if (!primary && !alt) {
    throw new ShortcutSettingsError(
      400,
      `${label} shortcut must include Ctrl/Cmd or Alt.`,
    );
  }
  return { primary, shift, alt, key };
}

function bindingSignature(binding: ShortcutBinding): string {
  return `${binding.primary ? 1 : 0}-${binding.shift ? 1 : 0}-${
    binding.alt ? 1 : 0
  }-${binding.key}`;
}

function normalizeBindings(input: unknown): ShortcutBindings {
  if (!isRecord(input)) {
    throw new ShortcutSettingsError(
      400,
      'Shortcut settings must be an object.',
    );
  }
  const result = {} as ShortcutBindings;
  const signatures = new Map<string, string>();
  for (const action of ACTIONS) {
    const binding = normalizeBinding(input[action.key], action.label);
    const signature = bindingSignature(binding);
    const existing = signatures.get(signature);
    if (existing) {
      throw new ShortcutSettingsError(
        400,
        `Shortcut keys must be unique. ${action.label} conflicts with ${existing}.`,
      );
    }
    signatures.set(signature, action.label);
    result[action.key] = binding;
  }
  return result;
}

function parseStoredBinding(
  raw: string,
  fallback: ShortcutBinding,
): ShortcutBinding {
  try {
    const parsed: unknown = JSON.parse(raw);
    return normalizeBinding(parsed, 'Stored');
  } catch {
    return cloneBinding(fallback);
  }
}

export function getShortcutSettings(db: DatabaseSync): ShortcutSettings {
  const row = db
    .prepare(
      `SELECT sidebar, theme, command_menu, updated_at
       FROM shortcut_settings WHERE id = 1`,
    )
    .get() as unknown as ShortcutSettingsRow | undefined;
  if (!row) {
    return {
      ...cloneBindings(DEFAULT_SHORTCUT_BINDINGS),
      updatedAt: null,
    };
  }
  return {
    sidebar: parseStoredBinding(row.sidebar, DEFAULT_SHORTCUT_BINDINGS.sidebar),
    theme: parseStoredBinding(row.theme, DEFAULT_SHORTCUT_BINDINGS.theme),
    commandMenu: parseStoredBinding(
      row.command_menu,
      DEFAULT_SHORTCUT_BINDINGS.commandMenu,
    ),
    updatedAt: row.updated_at,
  };
}

export function saveShortcutSettings(
  db: DatabaseSync,
  input: unknown,
): ShortcutSettings {
  const body = input as Partial<UpdateShortcutSettingsRequest>;
  const bindings = normalizeBindings(body);
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO shortcut_settings
       (id, sidebar, theme, command_menu, updated_at)
     VALUES (1, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       sidebar = excluded.sidebar,
       theme = excluded.theme,
       command_menu = excluded.command_menu,
       updated_at = excluded.updated_at`,
  ).run(
    JSON.stringify(bindings.sidebar),
    JSON.stringify(bindings.theme),
    JSON.stringify(bindings.commandMenu),
    now,
  );
  return {
    ...cloneBindings(bindings),
    updatedAt: now,
  };
}

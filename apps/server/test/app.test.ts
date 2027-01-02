import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp, APP_VERSION } from '../src/app.ts';
import { openDatabase } from '../src/db/open.ts';
import { webFetchUrl, webSearch } from '../src/ai/web-search.ts';
import { tools, type ToolModule } from '../src/tools/registry.ts';
import { extractReleaseZip } from '../src/update/archive.ts';
import {
  UpdateError,
  compareVersions,
  parseReleaseVersion,
} from '../src/update/github.ts';
import type { PendingRestartPayload } from '../src/update/service.ts';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'supertools-test-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

async function waitFor(
  check: () => boolean | Promise<boolean>,
  timeoutMs = 3000,
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await check()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('Timed out waiting for condition.');
}

describe('buildApp', () => {
  it('responds to GET /api/health', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    const response = await app.inject({ method: 'GET', url: '/api/health' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: 'ok', version: APP_VERSION });

    await app.close();
  });

  it('lists registered tools', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    const response = await app.inject({ method: 'GET', url: '/api/tools' });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual([
      { id: 'todos', name: 'Tasks', description: 'Capture, organize, and track tasks.' },
      { id: 'notes', name: 'Notes', description: 'Write and organize Markdown notes.' },
      { id: 'ems', name: 'EMS', description: 'Employee Management System.' },
      {
        id: 'bookmarks',
        name: 'Bookmarks',
        description: 'Consolidate links to tools, Confluence articles, and websites.',
      },
      {
        id: 'vault',
        name: 'Vault',
        description: 'Store and organize files locally with folders and tags.',
      },
      {
        id: 'chat',
        name: 'Chat',
        description: 'Chat with the configured AI model, with plans, checkpoints, and web tools.',
      },
      {
        id: 'projects',
        name: 'Projects',
        description: 'Manage projects, tasks, milestones, and timelines.',
      },
    ]);

    await app.close();
  });

  it('returns a JSON 404 for unknown API routes and non-GET requests', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    const missingApi = await app.inject({ method: 'GET', url: '/api/nope' });
    expect(missingApi.statusCode).toBe(404);
    expect(missingApi.json()).toMatchObject({ error: 'Not Found' });

    const post = await app.inject({ method: 'POST', url: '/api/health', payload: {} });
    expect(post.statusCode).toBe(404);

    await app.close();
  });

  it('serves the built web app with SPA fallback when webDistDir is provided', async () => {
    const dir = makeTempDir();
    const webDist = join(dir, 'dist');
    mkdirSync(webDist, { recursive: true });
    writeFileSync(
      join(webDist, 'index.html'),
      '<!doctype html><html><body><div id="root">SuperTools</div></body></html>',
    );
    writeFileSync(join(webDist, 'asset.txt'), 'asset-content');

    const app = await buildApp({
      dbPath: join(dir, 'test.db'),
      logger: false,
      webDistDir: webDist,
    });

    const root = await app.inject({ method: 'GET', url: '/' });
    expect(root.statusCode).toBe(200);
    expect(root.body).toContain('id="root"');

    const asset = await app.inject({ method: 'GET', url: '/asset.txt' });
    expect(asset.statusCode).toBe(200);
    expect(asset.body).toBe('asset-content');

    const deepLink = await app.inject({ method: 'GET', url: '/tools/example/deep?tab=1' });
    expect(deepLink.statusCode).toBe(200);
    expect(deepLink.body).toContain('id="root"');

    const missingApi = await app.inject({ method: 'GET', url: '/api/does-not-exist' });
    expect(missingApi.statusCode).toBe(404);
    expect(missingApi.json()).toMatchObject({ error: 'Not Found' });

    const post = await app.inject({ method: 'POST', url: '/tools/example', payload: {} });
    expect(post.statusCode).toBe(404);

    await app.close();
  });
});

describe('database migrations', () => {
  it('applies migrations once and records them in schema_migrations', () => {
    const dir = makeTempDir();
    const dbPath = join(dir, 'test.db');

    const first = openDatabase({ dbPath });
    const applied = first.prepare('SELECT name FROM schema_migrations').all() as {
      name: string;
    }[];
    expect(applied.map((row) => row.name)).toEqual([
      '0001_init.sql',
      '0002_auth_and_app_settings.sql',
      '0003_todos.sql',
      '0004_todo_attachments.sql',
      '0005_todo_progress.sql',
      '0006_notes.sql',
      '0007_ems.sql',
      '0008_ems_probation_status.sql',
      '0009_ems_notes.sql',
      '0010_ai_settings.sql',
      '0011_ems_note_status.sql',
      '0012_todo_ems_note.sql',
      '0013_tool_settings_position.sql',
      '0014_bookmarks.sql',
      '0015_bookmark_types.sql',
      '0016_deepseek_settings.sql',
      '0017_ai_chat_settings.sql',
      '0018_ems_ask.sql',
      '0019_shortcut_settings.sql',
      '0020_bookmark_login_type.sql',
      '0021_ems_pip_status.sql',
      '0022_world_clocks.sql',
      '0023_login_background.sql',
      '0024_vault.sql',
      '0025_vault_file_notes.sql',
      '0026_vault_file_favorite.sql',
      '0027_chat.sql',
      '0028_web_search_settings.sql',
      '0029_web_search_firecrawl_provider.sql',
      '0030_chat_checkpoint_snapshots.sql',
      '0031_chat_attachment_notes.sql',
      '0032_bookmark_favicons.sql',
      '0033_ai_model.sql',
      '0034_chat_deepseek_web.sql',
      '0035_projects.sql',
      '0036_project_stakeholders.sql',
      '0037_project_start_date.sql',
      '0038_project_task_status.sql',
      '0039_project_archive.sql',
      '0040_project_objectives.sql',
      '0041_project_notes.sql',
      '0042_project_ask.sql',
    ]);

    const meta = first.prepare("SELECT value FROM app_meta WHERE key = 'schema_created_at'").get() as
      | { value: string }
      | undefined;
    expect(meta?.value).toBeTruthy();
    first.close();

    const second = openDatabase({ dbPath });
    const reapplied = second.prepare('SELECT name FROM schema_migrations').all() as {
      name: string;
    }[];
    expect(reapplied.map((row) => row.name)).toEqual([
      '0001_init.sql',
      '0002_auth_and_app_settings.sql',
      '0003_todos.sql',
      '0004_todo_attachments.sql',
      '0005_todo_progress.sql',
      '0006_notes.sql',
      '0007_ems.sql',
      '0008_ems_probation_status.sql',
      '0009_ems_notes.sql',
      '0010_ai_settings.sql',
      '0011_ems_note_status.sql',
      '0012_todo_ems_note.sql',
      '0013_tool_settings_position.sql',
      '0014_bookmarks.sql',
      '0015_bookmark_types.sql',
      '0016_deepseek_settings.sql',
      '0017_ai_chat_settings.sql',
      '0018_ems_ask.sql',
      '0019_shortcut_settings.sql',
      '0020_bookmark_login_type.sql',
      '0021_ems_pip_status.sql',
      '0022_world_clocks.sql',
      '0023_login_background.sql',
      '0024_vault.sql',
      '0025_vault_file_notes.sql',
      '0026_vault_file_favorite.sql',
      '0027_chat.sql',
      '0028_web_search_settings.sql',
      '0029_web_search_firecrawl_provider.sql',
      '0030_chat_checkpoint_snapshots.sql',
      '0031_chat_attachment_notes.sql',
      '0032_bookmark_favicons.sql',
      '0033_ai_model.sql',
      '0034_chat_deepseek_web.sql',
      '0035_projects.sql',
      '0036_project_stakeholders.sql',
      '0037_project_start_date.sql',
      '0038_project_task_status.sql',
      '0039_project_archive.sql',
      '0040_project_objectives.sql',
      '0041_project_notes.sql',
      '0042_project_ask.sql',
    ]);
    second.close();
  });

  it('preserves EMS child rows and foreign keys when adding the PIP status', () => {
    const dir = makeTempDir();
    const dbPath = join(dir, 'test.db');
    const partialMigrations = join(dir, 'migrations');
    const sourceMigrations = join(import.meta.dirname, '../src/db/migrations');
    mkdirSync(partialMigrations, { recursive: true });
    for (const file of readdirSync(sourceMigrations)) {
      if (file.endsWith('.sql') && file <= '0020_bookmark_login_type.sql') {
        copyFileSync(
          join(sourceMigrations, file),
          join(partialMigrations, file),
        );
      }
    }

    const oldDb = openDatabase({ dbPath, migrationsDir: partialMigrations });
    const now = new Date().toISOString();
    oldDb
      .prepare(
        `INSERT INTO departments (id, name, created_at, updated_at)
         VALUES ('dept-1', 'Engineering', ?, ?)`,
      )
      .run(now, now);
    oldDb
      .prepare(
        `INSERT INTO employees (
           id, full_legal_name, employee_id, email, department_id,
           date_joined, status, created_at, updated_at
         ) VALUES ('emp-1', 'Pip Person', 'EMP-1', 'pip@example.com', 'dept-1',
           '2025-01-01', 'probation', ?, ?)`,
      )
      .run(now, now);
    oldDb
      .prepare(
        `INSERT INTO employee_notes (
           id, employee_id, note_type_id, note_date, body, sentiment,
           created_at, updated_at
         ) VALUES ('note-1', 'emp-1', 'note-type-milestone', '2026-01-01',
           'Kept note', 'neutral', ?, ?)`,
      )
      .run(now, now);
    oldDb
      .prepare(
        `INSERT INTO ems_ask_threads (
           id, employee_id, title, created_at, updated_at
         ) VALUES ('thread-1', 'emp-1', 'Chat', ?, ?)`,
      )
      .run(now, now);
    oldDb.close();

    const upgraded = openDatabase({ dbPath });
    try {
      expect(
        upgraded.prepare("SELECT status FROM employees WHERE id = 'emp-1'").get(),
      ).toEqual({ status: 'probation' });
      expect(
        upgraded
          .prepare("SELECT COUNT(*) AS count FROM employee_notes WHERE employee_id = 'emp-1'")
          .get(),
      ).toEqual({ count: 1 });
      expect(
        upgraded
          .prepare("SELECT COUNT(*) AS count FROM ems_ask_threads WHERE employee_id = 'emp-1'")
          .get(),
      ).toEqual({ count: 1 });
      const pragma = upgraded.prepare('PRAGMA foreign_keys').get() as {
        foreign_keys: number;
      };
      expect(pragma.foreign_keys).toBe(1);

      upgraded
        .prepare("UPDATE employees SET status = 'pip' WHERE id = 'emp-1'")
        .run();
      expect(
        upgraded.prepare("SELECT status FROM employees WHERE id = 'emp-1'").get(),
      ).toEqual({ status: 'pip' });

      upgraded.prepare("DELETE FROM employees WHERE id = 'emp-1'").run();
      expect(
        upgraded
          .prepare("SELECT COUNT(*) AS count FROM employee_notes WHERE employee_id = 'emp-1'")
          .get(),
      ).toEqual({ count: 0 });
      expect(
        upgraded
          .prepare("SELECT COUNT(*) AS count FROM ems_ask_threads WHERE employee_id = 'emp-1'")
          .get(),
      ).toEqual({ count: 0 });
    } finally {
      upgraded.close();
    }
  });

  it('migrates existing bookmarks and tags to managed bookmark types', () => {
    const dir = makeTempDir();
    const dbPath = join(dir, 'test.db');
    const partialMigrations = join(dir, 'migrations');
    const sourceMigrations = join(import.meta.dirname, '../src/db/migrations');
    mkdirSync(partialMigrations, { recursive: true });
    for (const file of readdirSync(sourceMigrations)) {
      if (file.endsWith('.sql') && file <= '0014_bookmarks.sql') {
        copyFileSync(join(sourceMigrations, file), join(partialMigrations, file));
      }
    }

    const oldDb = openDatabase({ dbPath, migrationsDir: partialMigrations });
    oldDb
      .prepare(
        `INSERT INTO bookmarks
           (id, title, url, url_key, type, category_id, favorite, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        'legacy-bookmark',
        'Legacy Wiki',
        'https://confluence.example.com/legacy',
        'https://confluence.example.com/legacy',
        'confluence',
        'bookmark-category-general',
        1,
        '2026-01-01T00:00:00.000Z',
        '2026-01-01T00:00:00.000Z',
      );
    oldDb
      .prepare(
        'INSERT INTO bookmark_tags (bookmark_id, tag, position) VALUES (?, ?, ?)',
      )
      .run('legacy-bookmark', 'legacy', 0);
    oldDb
      .prepare(
        'INSERT INTO bookmark_tags (bookmark_id, tag, position) VALUES (?, ?, ?)',
      )
      .run('legacy-bookmark', 'wiki', 1);
    oldDb.close();

    const migrated = openDatabase({ dbPath });
    const row = migrated
      .prepare(
        `SELECT b.title, b.type_id, t.name AS type_name
         FROM bookmarks b
         JOIN bookmark_types t ON t.id = b.type_id
         WHERE b.id = ?`,
      )
      .get('legacy-bookmark') as
      | { title: string; type_id: string; type_name: string }
      | undefined;
    expect(row).toEqual({
      title: 'Legacy Wiki',
      type_id: 'bookmark-type-confluence',
      type_name: 'Confluence',
    });
    const tags = migrated
      .prepare(
        'SELECT tag FROM bookmark_tags WHERE bookmark_id = ? ORDER BY position ASC',
      )
      .all('legacy-bookmark') as { tag: string }[];
    expect(tags.map((tag) => tag.tag)).toEqual(['legacy', 'wiki']);
    const fkErrors = migrated.prepare('PRAGMA foreign_key_check').all();
    expect(fkErrors).toEqual([]);
    migrated.close();
  });
});

describe('shortcut settings', () => {
  it('returns defaults, validates bindings, and persists custom shortcuts', async () => {
    const dir = makeTempDir();
    const dbPath = join(dir, 'test.db');
    let app = await buildApp({ dbPath, logger: false });

    try {
      const defaults = await app.inject({
        method: 'GET',
        url: '/api/settings/shortcuts',
      });
      expect(defaults.statusCode).toBe(200);
      expect(defaults.json()).toEqual({
        sidebar: { primary: true, shift: false, alt: false, key: 'b' },
        theme: { primary: true, shift: true, alt: false, key: 'l' },
        commandMenu: { primary: true, shift: false, alt: false, key: 'k' },
        updatedAt: null,
      });

      const noModifier = await app.inject({
        method: 'PUT',
        url: '/api/settings/shortcuts',
        payload: {
          sidebar: { primary: false, shift: false, alt: false, key: 'b' },
          theme: { primary: true, shift: true, alt: false, key: 'l' },
          commandMenu: { primary: true, shift: false, alt: false, key: 'k' },
        },
      });
      expect(noModifier.statusCode).toBe(400);
      expect(noModifier.json().message).toContain('Ctrl/Cmd or Alt');

      const duplicate = await app.inject({
        method: 'PUT',
        url: '/api/settings/shortcuts',
        payload: {
          sidebar: { primary: true, shift: false, alt: false, key: 'k' },
          theme: { primary: true, shift: true, alt: false, key: 'l' },
          commandMenu: { primary: true, shift: false, alt: false, key: 'k' },
        },
      });
      expect(duplicate.statusCode).toBe(400);
      expect(duplicate.json().message).toContain('unique');

      const invalidKey = await app.inject({
        method: 'PUT',
        url: '/api/settings/shortcuts',
        payload: {
          sidebar: { primary: true, shift: false, alt: false, key: 'Escape' },
          theme: { primary: true, shift: true, alt: false, key: 'l' },
          commandMenu: { primary: true, shift: false, alt: false, key: 'k' },
        },
      });
      expect(invalidKey.statusCode).toBe(400);

      const saved = await app.inject({
        method: 'PUT',
        url: '/api/settings/shortcuts',
        payload: {
          sidebar: { primary: true, shift: false, alt: true, key: 's' },
          theme: { primary: true, shift: false, alt: false, key: 'd' },
          commandMenu: { primary: true, shift: false, alt: false, key: 'p' },
        },
      });
      expect(saved.statusCode).toBe(200);
      expect(saved.json()).toMatchObject({
        sidebar: { primary: true, shift: false, alt: true, key: 's' },
        theme: { primary: true, shift: false, alt: false, key: 'd' },
        commandMenu: { primary: true, shift: false, alt: false, key: 'p' },
      });
      expect(typeof saved.json().updatedAt).toBe('string');

      await app.close();
      app = await buildApp({ dbPath, logger: false });
      const persisted = await app.inject({
        method: 'GET',
        url: '/api/settings/shortcuts',
      });
      expect(persisted.statusCode).toBe(200);
      expect(persisted.json()).toMatchObject({
        sidebar: { primary: true, shift: false, alt: true, key: 's' },
        theme: { primary: true, shift: false, alt: false, key: 'd' },
        commandMenu: { primary: true, shift: false, alt: false, key: 'p' },
      });
    } finally {
      await app.close();
    }
  });
});

describe('world clock settings', () => {
  it('seeds PST, EST, GMT, and GMT+8, limits clocks to five, and persists changes', async () => {
    const dir = makeTempDir();
    const dbPath = join(dir, 'test.db');
    let app = await buildApp({ dbPath, logger: false });

    try {
      const defaults = await app.inject({
        method: 'GET',
        url: '/api/settings/world-clocks',
      });
      expect(defaults.statusCode).toBe(200);
      expect(defaults.json().clocks).toMatchObject([
        { label: 'PST', timeZone: 'America/Los_Angeles' },
        { label: 'EST', timeZone: 'America/New_York' },
        { label: 'GMT', timeZone: 'Europe/London' },
        { label: 'GMT+8', timeZone: 'Asia/Singapore' },
      ]);
      expect(defaults.json().clocks).toHaveLength(4);
      expect(typeof defaults.json().updatedAt).toBe('string');

      const sixClocks = [
        { label: 'A', timeZone: 'UTC' },
        { label: 'B', timeZone: 'Europe/London' },
        { label: 'C', timeZone: 'America/New_York' },
        { label: 'D', timeZone: 'America/Los_Angeles' },
        { label: 'E', timeZone: 'Asia/Singapore' },
        { label: 'F', timeZone: 'Asia/Tokyo' },
      ];
      const tooMany = await app.inject({
        method: 'PUT',
        url: '/api/settings/world-clocks',
        payload: { clocks: sixClocks },
      });
      expect(tooMany.statusCode).toBe(400);
      expect(tooMany.json().message).toContain('up to 5');

      const invalidZone = await app.inject({
        method: 'PUT',
        url: '/api/settings/world-clocks',
        payload: { clocks: [{ label: 'Mars', timeZone: 'Mars/Olympus' }] },
      });
      expect(invalidZone.statusCode).toBe(400);
      expect(invalidZone.json().message).toContain('invalid time zone');

      const blankLabel = await app.inject({
        method: 'PUT',
        url: '/api/settings/world-clocks',
        payload: { clocks: [{ label: '  ', timeZone: 'UTC' }] },
      });
      expect(blankLabel.statusCode).toBe(400);
      expect(blankLabel.json().message).toContain('needs a label');

      const fiveClocks = sixClocks.slice(0, 5).map((clock) => ({
        ...clock,
        label: `  ${clock.label} `,
      }));
      const saved = await app.inject({
        method: 'PUT',
        url: '/api/settings/world-clocks',
        payload: { clocks: fiveClocks },
      });
      expect(saved.statusCode).toBe(200);
      expect(saved.json().clocks.map((clock: { label: string }) => clock.label)).toEqual([
        'A',
        'B',
        'C',
        'D',
        'E',
      ]);
      expect(
        saved.json().clocks.map((clock: { timeZone: string }) => clock.timeZone),
      ).toEqual([
        'UTC',
        'Europe/London',
        'America/New_York',
        'America/Los_Angeles',
        'Asia/Singapore',
      ]);
      expect(typeof saved.json().updatedAt).toBe('string');

      await app.close();
      app = await buildApp({ dbPath, logger: false });
      const persisted = await app.inject({
        method: 'GET',
        url: '/api/settings/world-clocks',
      });
      expect(persisted.statusCode).toBe(200);
      expect(persisted.json().clocks).toHaveLength(5);
      expect(
        persisted
          .json()
          .clocks.map((clock: { label: string }) => clock.label),
      ).toEqual(['A', 'B', 'C', 'D', 'E']);
    } finally {
      await app.close();
    }
  });
});

describe('login background image', () => {
  it('returns the default, accepts a validated image, persists it, and resets', async () => {
    const dir = makeTempDir();
    const dbPath = join(dir, 'test.db');
    let app = await buildApp({ dbPath, logger: false });

    try {
      const initial = await app.inject({
        method: 'GET',
        url: '/api/settings/login-background',
      });
      expect(initial.statusCode).toBe(200);
      expect(initial.json()).toEqual({
        custom: false,
        mimeType: null,
        size: null,
        updatedAt: null,
        url: '/api/login/background',
      });

      const missingImage = await app.inject({
        method: 'GET',
        url: '/api/login/background',
      });
      expect(missingImage.statusCode).toBe(404);

      const invalid = await app.inject({
        method: 'PUT',
        url: '/api/settings/login-background',
        payload: {
          dataBase64: Buffer.from('not an image').toString('base64'),
        },
      });
      expect(invalid.statusCode).toBe(400);
      expect(invalid.json().message).toContain('PNG, JPEG, WebP, or GIF');

      const empty = await app.inject({
        method: 'PUT',
        url: '/api/settings/login-background',
        payload: { dataBase64: '' },
      });
      expect(empty.statusCode).toBe(400);

      const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
      );
      const saved = await app.inject({
        method: 'PUT',
        url: '/api/settings/login-background',
        payload: { dataBase64: png.toString('base64') },
      });
      expect(saved.statusCode).toBe(200);
      expect(saved.json()).toMatchObject({
        custom: true,
        mimeType: 'image/png',
        size: png.length,
        url: '/api/login/background',
      });
      expect(typeof saved.json().updatedAt).toBe('string');

      const image = await app.inject({
        method: 'GET',
        url: '/api/login/background',
      });
      expect(image.statusCode).toBe(200);
      expect(image.headers['content-type']).toContain('image/png');
      expect(image.rawPayload.equals(png)).toBe(true);

      await app.close();
      app = await buildApp({ dbPath, logger: false });
      const persisted = await app.inject({
        method: 'GET',
        url: '/api/settings/login-background',
      });
      expect(persisted.json()).toMatchObject({
        custom: true,
        mimeType: 'image/png',
        size: png.length,
      });

      const reset = await app.inject({
        method: 'DELETE',
        url: '/api/settings/login-background',
      });
      expect(reset.statusCode).toBe(200);
      expect(reset.json()).toMatchObject({ custom: false, mimeType: null });
      const afterReset = await app.inject({
        method: 'GET',
        url: '/api/login/background',
      });
      expect(afterReset.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });
});

describe('vault tool', () => {
  it('stores files with metadata, folders, tags, previews, and persistence', async () => {
    const dir = makeTempDir();
    const dbPath = join(dir, 'test.db');
    let app = await buildApp({ dbPath, logger: false });

    try {
      const work = await app.inject({
        method: 'POST',
        url: '/api/tools/vault/folders',
        payload: { name: 'Work' },
      });
      expect(work.statusCode).toBe(201);
      expect(work.json()).toMatchObject({ name: 'Work', parentId: null });
      const workId = work.json().id as string;

      const reports = await app.inject({
        method: 'POST',
        url: '/api/tools/vault/folders',
        payload: { name: 'Reports', parentId: workId },
      });
      expect(reports.statusCode).toBe(201);
      const reportsId = reports.json().id as string;

      const duplicate = await app.inject({
        method: 'POST',
        url: '/api/tools/vault/folders',
        payload: { name: 'reports', parentId: workId },
      });
      expect(duplicate.statusCode).toBe(409);

      const cycle = await app.inject({
        method: 'PATCH',
        url: `/api/tools/vault/folders/${workId}`,
        payload: { parentId: reportsId },
      });
      expect(cycle.statusCode).toBe(400);

      const pdfBytes = Buffer.from('%PDF-1.4 sample content');
      const uploaded = await app.inject({
        method: 'POST',
        url: '/api/tools/vault/files',
        payload: {
          name: 'Report.PDF',
          mimeType: 'application/pdf',
          lastModified: '2026-01-02T03:04:05.000Z',
          folderId: reportsId,
          tags: ['Finance', 'Important'],
          notes: 'Initial notes about the report',
          dataBase64: pdfBytes.toString('base64'),
        },
      });
      expect(uploaded.statusCode).toBe(201);
      const pdf = uploaded.json();
      expect(pdf).toMatchObject({
        originalName: 'Report.PDF',
        mimeType: 'application/pdf',
        extension: 'pdf',
        size: pdfBytes.length,
        folderId: reportsId,
        folderName: 'Reports',
        tags: ['Finance', 'Important'],
        notes: 'Initial notes about the report',
        favorite: false,
        lastModifiedAt: '2026-01-02T03:04:05.000Z',
      });
      expect(typeof pdf.createdAt).toBe('string');
      expect(readdirSync(join(dir, 'vault'))).toHaveLength(1);

      const pngBytes = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
        'base64',
      );
      const pngUpload = await app.inject({
        method: 'POST',
        url: '/api/tools/vault/files',
        payload: {
          name: 'note.png',
          mimeType: '',
          lastModified: '2026-01-03T00:00:00.000Z',
          tags: ['Finance'],
          dataBase64: pngBytes.toString('base64'),
        },
      });
      expect(pngUpload.statusCode).toBe(201);
      expect(pngUpload.json()).toMatchObject({
        originalName: 'note.png',
        mimeType: 'image/png',
        extension: 'png',
        folderId: null,
        folderName: null,
        tags: ['Finance'],
      });
      const pngId = pngUpload.json().id as string;

      const list = await app.inject({
        method: 'GET',
        url: '/api/tools/vault/files',
      });
      expect(list.statusCode).toBe(200);
      expect(list.json()).toHaveLength(2);

      const tagsResponse = await app.inject({
        method: 'GET',
        url: '/api/tools/vault/tags',
      });
      expect(tagsResponse.statusCode).toBe(200);
      expect(
        tagsResponse
          .json()
          .map((tag: { name: string; fileCount: number }) => ({
            name: tag.name,
            fileCount: tag.fileCount,
          })),
      ).toEqual([
        { name: 'Finance', fileCount: 2 },
        { name: 'Important', fileCount: 1 },
      ]);
      const financeTagId = tagsResponse
        .json()
        .find((tag: { name: string }) => tag.name === 'Finance').id as string;

      const download = await app.inject({
        method: 'GET',
        url: `/api/tools/vault/files/${pdf.id}/content`,
      });
      expect(download.statusCode).toBe(200);
      expect(download.headers['content-type']).toContain('application/pdf');
      expect(download.headers['content-disposition']).toContain('attachment');
      expect(download.rawPayload.equals(pdfBytes)).toBe(true);

      const preview = await app.inject({
        method: 'GET',
        url: `/api/tools/vault/files/${pngId}/preview`,
      });
      expect(preview.statusCode).toBe(200);
      expect(preview.headers['content-type']).toContain('image/png');
      expect(preview.headers['content-disposition']).toContain('inline');

      const invalidUpload = await app.inject({
        method: 'POST',
        url: '/api/tools/vault/files',
        payload: {
          name: 'empty.txt',
          lastModified: '2026-01-03T00:00:00.000Z',
          dataBase64: '',
        },
      });
      expect(invalidUpload.statusCode).toBe(400);

      const invalidDate = await app.inject({
        method: 'POST',
        url: '/api/tools/vault/files',
        payload: {
          name: 'bad-date.txt',
          lastModified: 'not-a-date',
          dataBase64: Buffer.from('hello').toString('base64'),
        },
      });
      expect(invalidDate.statusCode).toBe(400);

      const badFolder = await app.inject({
        method: 'POST',
        url: '/api/tools/vault/files',
        payload: {
          name: 'bad-folder.txt',
          lastModified: '2026-01-03T00:00:00.000Z',
          folderId: 'missing-folder',
          dataBase64: Buffer.from('hello').toString('base64'),
        },
      });
      expect(badFolder.statusCode).toBe(400);

      const updatedPdf = await app.inject({
        method: 'PATCH',
        url: `/api/tools/vault/files/${pdf.id}`,
        payload: {
          name: 'Renamed.pdf',
          folderId: workId,
          tags: ['Finance', 'New'],
          notes: '  Updated notes\nSecond line  ',
        },
      });
      expect(updatedPdf.statusCode).toBe(200);
      expect(updatedPdf.json()).toMatchObject({
        originalName: 'Renamed.pdf',
        extension: 'pdf',
        folderId: workId,
        folderName: 'Work',
        tags: ['Finance', 'New'],
        notes: 'Updated notes\nSecond line',
        favorite: false,
      });

      const favorited = await app.inject({
        method: 'PATCH',
        url: `/api/tools/vault/files/${pdf.id}`,
        payload: { favorite: true },
      });
      expect(favorited.statusCode).toBe(200);
      expect(favorited.json()).toMatchObject({
        id: pdf.id,
        favorite: true,
        originalName: 'Renamed.pdf',
        notes: 'Updated notes\nSecond line',
      });

      const invalidFavorite = await app.inject({
        method: 'PATCH',
        url: `/api/tools/vault/files/${pdf.id}`,
        payload: { favorite: 'yes' },
      });
      expect(invalidFavorite.statusCode).toBe(400);

      const afterRetag = await app.inject({
        method: 'GET',
        url: '/api/tools/vault/tags',
      });
      expect(
        afterRetag
          .json()
          .map((tag: { name: string }) => tag.name),
      ).toEqual(['Finance', 'New']);

      const renamedTag = await app.inject({
        method: 'PATCH',
        url: `/api/tools/vault/tags/${financeTagId}`,
        payload: { name: 'Money' },
      });
      expect(renamedTag.statusCode).toBe(200);
      expect(renamedTag.json()).toMatchObject({ name: 'Money', fileCount: 2 });

      const filesAfterRename = await app.inject({
        method: 'GET',
        url: '/api/tools/vault/files',
      });
      expect(
        filesAfterRename
          .json()
          .find((file: { id: string }) => file.id === pdf.id).tags,
      ).toEqual(['Money', 'New']);

      const deletePng = await app.inject({
        method: 'DELETE',
        url: `/api/tools/vault/files/${pngId}`,
      });
      expect(deletePng.statusCode).toBe(204);
      expect(readdirSync(join(dir, 'vault'))).toHaveLength(1);

      const deleteFolder = await app.inject({
        method: 'DELETE',
        url: `/api/tools/vault/folders/${workId}`,
      });
      expect(deleteFolder.statusCode).toBe(204);
      const foldersAfterDelete = await app.inject({
        method: 'GET',
        url: '/api/tools/vault/folders',
      });
      expect(foldersAfterDelete.json()).toEqual([]);
      const unfiledPdf = await app.inject({
        method: 'GET',
        url: '/api/tools/vault/files',
      });
      expect(unfiledPdf.json()[0]).toMatchObject({
        id: pdf.id,
        folderId: null,
        folderName: null,
        tags: ['Money', 'New'],
        notes: 'Updated notes\nSecond line',
        favorite: true,
      });

      await app.close();
      app = await buildApp({ dbPath, logger: false });
      const persisted = await app.inject({
        method: 'GET',
        url: '/api/tools/vault/files',
      });
      expect(persisted.json()).toHaveLength(1);
      expect(persisted.json()[0]).toMatchObject({
        id: pdf.id,
        originalName: 'Renamed.pdf',
        tags: ['Money', 'New'],
        notes: 'Updated notes\nSecond line',
        favorite: true,
      });
      const persistedContent = await app.inject({
        method: 'GET',
        url: `/api/tools/vault/files/${pdf.id}/content`,
      });
      expect(persistedContent.statusCode).toBe(200);
      expect(persistedContent.rawPayload.equals(pdfBytes)).toBe(true);
    } finally {
      await app.close();
    }
  });

  it('includes Vault files in backup and restore', async () => {
    const dir = makeTempDir();
    const dbPath = join(dir, 'test.db');
    const app = await buildApp({ dbPath, logger: false });

    try {
      const firstBytes = Buffer.from('vault backup file content');
      const first = await app.inject({
        method: 'POST',
        url: '/api/tools/vault/files',
        payload: {
          name: 'backup.txt',
          mimeType: 'text/plain',
          lastModified: '2026-02-01T00:00:00.000Z',
          dataBase64: firstBytes.toString('base64'),
        },
      });
      expect(first.statusCode).toBe(201);
      const firstId = first.json().id as string;

      const backup = await app.inject({
        method: 'GET',
        url: '/api/settings/backup',
      });
      expect(backup.statusCode).toBe(200);

      const second = await app.inject({
        method: 'POST',
        url: '/api/tools/vault/files',
        payload: {
          name: 'after-backup.txt',
          mimeType: 'text/plain',
          lastModified: '2026-02-02T00:00:00.000Z',
          dataBase64: Buffer.from('after backup').toString('base64'),
        },
      });
      expect(second.statusCode).toBe(201);

      const restored = await app.inject({
        method: 'POST',
        url: '/api/settings/restore',
        headers: { 'content-type': 'application/octet-stream' },
        payload: backup.rawPayload,
      });
      expect(restored.statusCode).toBe(200);

      const files = await app.inject({
        method: 'GET',
        url: '/api/tools/vault/files',
      });
      expect(files.statusCode).toBe(200);
      expect(files.json().map((file: { id: string }) => file.id)).toEqual([
        firstId,
      ]);
      const content = await app.inject({
        method: 'GET',
        url: `/api/tools/vault/files/${firstId}/content`,
      });
      expect(content.statusCode).toBe(200);
      expect(content.rawPayload.equals(firstBytes)).toBe(true);
      expect(readdirSync(join(dir, 'vault'))).toHaveLength(1);
    } finally {
      await app.close();
    }
  });
});

function parseSseEvents(payload: string): Record<string, unknown>[] {
  const events: Record<string, unknown>[] = [];
  for (const block of payload.split('\n\n')) {
    for (const rawLine of block.split('\n')) {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (!data) continue;
      try {
        events.push(JSON.parse(data) as Record<string, unknown>);
      } catch {
        // Ignore malformed test stream lines.
      }
    }
  }
  return events;
}

describe('chat tool and web search settings', () => {
  it('streams chat messages, plans, attachments, checkpoints, edits, and branches', async () => {
    const dir = makeTempDir();
    const dbPath = join(dir, 'test.db');
    const app = await buildApp({ dbPath, logger: false });
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async (
      input: Parameters<typeof fetch>[0],
      init?: Parameters<typeof fetch>[1],
    ) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      if (!url.endsWith('/chat/completions')) {
        throw new Error(`Unexpected fetch: ${url}`);
      }
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        stream?: boolean;
        messages?: { role: string; content?: string }[];
      };
      const messages = body.messages ?? [];
      const systemText = String(messages[0]?.content ?? '');
      const lastUser = [...messages]
        .reverse()
        .find((message) => message.role === 'user');
      const lastUserText = String(lastUser?.content ?? '');
      const isPlan = systemText.includes('Plan mode is enabled');
      const content = isPlan
        ? '1. Research the topic\n2. Provide the answer'
        : lastUserText.includes('Edited question')
          ? 'Edited answer'
          : 'Final answer';
      if (!body.stream) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: 'OK' } }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      const streamPayload =
        `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: 'Considering the request. ' } }] })}\n\n` +
        `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n` +
        'data: [DONE]\n\n';
      return new Response(streamPayload, {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
      });
    }) as typeof fetch;

    try {
      const created = await app.inject({
        method: 'POST',
        url: '/api/tools/chat/threads',
        payload: {},
      });
      expect(created.statusCode).toBe(201);
      const threadId = created.json().id as string;
      expect(created.json()).toMatchObject({
        title: 'New Chat',
        pinned: false,
        webEnabled: false,
      });

      const settings = await app.inject({
        method: 'PUT',
        url: '/api/ai/chat/settings',
        payload: {
          provider: 'openai_compatible',
          openaiBaseUrl: 'https://mock.test/v1',
          openaiChatModel: 'mock-model',
        },
      });
      expect(settings.statusCode).toBe(200);

      const attachment = await app.inject({
        method: 'POST',
        url: `/api/tools/chat/threads/${threadId}/attachments`,
        payload: {
          kind: 'upload',
          name: 'notes.txt',
          mimeType: 'text/plain',
          dataBase64: Buffer.from('Attachment text content').toString('base64'),
        },
      });
      expect(attachment.statusCode).toBe(201);
      expect(attachment.json()).toMatchObject({
        name: 'notes.txt',
        kind: 'upload',
        extractStatus: 'extracted',
      });
      const attachmentId = attachment.json().id as string;

      const note = await app.inject({
        method: 'POST',
        url: '/api/tools/notes',
        payload: {
          title: 'Chat Context Note',
          content: 'Important note content for chat context.',
          tags: ['chat'],
        },
      });
      expect(note.statusCode).toBe(201);
      const noteAttachment = await app.inject({
        method: 'POST',
        url: `/api/tools/chat/threads/${threadId}/attachments`,
        payload: { kind: 'note', noteId: note.json().id },
      });
      expect(noteAttachment.statusCode).toBe(201);
      expect(noteAttachment.json()).toMatchObject({
        kind: 'note',
        noteId: note.json().id,
        name: 'Chat Context Note',
        extractStatus: 'extracted',
      });
      const noteAttachmentId = noteAttachment.json().id as string;

      const sent = await app.inject({
        method: 'POST',
        url: `/api/tools/chat/threads/${threadId}/messages`,
        payload: {
          content: 'Hello chat',
          attachmentIds: [attachmentId, noteAttachmentId],
        },
      });
      expect(sent.statusCode).toBe(200);
      expect(sent.headers['content-type']).toContain('text/event-stream');
      const sentEvents = parseSseEvents(sent.body);
      const userEvent = sentEvents.find(
        (event) => event.type === 'message' && (event.message as { role?: string })?.role === 'user',
      );
      expect(userEvent).toBeTruthy();
      const userMessage = userEvent?.message as {
        id: string;
        attachments: { id: string; name: string }[];
      };
      expect(userMessage.attachments).toMatchObject([
        { id: attachmentId, name: 'notes.txt' },
        { id: noteAttachmentId, name: 'Chat Context Note', kind: 'note' },
      ]);
      const doneEvent = sentEvents.find((event) => event.type === 'done');
      expect(doneEvent?.message).toMatchObject({
        role: 'assistant',
        content: 'Final answer',
        reasoning: 'Considering the request. ',
        status: 'complete',
      });
      const assistantMessage = doneEvent?.message as {
        sources: { type: string; title: string }[];
      };
      expect(assistantMessage.sources).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ type: 'file', title: 'notes.txt' }),
          expect.objectContaining({ type: 'file', title: 'Chat Context Note' }),
        ]),
      );

      const afterSend = await app.inject({
        method: 'GET',
        url: `/api/tools/chat/threads/${threadId}`,
      });
      expect(afterSend.statusCode).toBe(200);
      expect(afterSend.json()).toMatchObject({
        title: 'Hello chat',
        messageCount: 2,
      });
      expect(afterSend.json().messages).toHaveLength(2);

      const planSent = await app.inject({
        method: 'POST',
        url: `/api/tools/chat/threads/${threadId}/messages`,
        payload: { content: 'Make a plan', planMode: true },
      });
      expect(planSent.statusCode).toBe(200);
      const planEvents = parseSseEvents(planSent.body);
      const planDone = planEvents.find((event) => event.type === 'done');
      expect(planDone?.message).toMatchObject({
        role: 'assistant',
        kind: 'plan',
        planStatus: 'pending',
        status: 'complete',
      });
      const planMessage = planDone?.message as {
        id: string;
        content: string;
        planStatus: string;
      };
      expect(planMessage.content).toContain('Research the topic');

      const approved = await app.inject({
        method: 'POST',
        url: `/api/tools/chat/threads/${threadId}/messages/${planMessage.id}/approve`,
        payload: { plan: '1. Edited plan' },
      });
      expect(approved.statusCode).toBe(200);
      const approvedEvents = parseSseEvents(approved.body);
      expect(
        approvedEvents.find((event) => event.type === 'message-updated')?.message,
      ).toMatchObject({
        id: planMessage.id,
        content: '1. Edited plan',
        planStatus: 'approved',
      });
      expect(approvedEvents.find((event) => event.type === 'done')?.message).toMatchObject({
        role: 'assistant',
        kind: 'message',
        content: 'Final answer',
      });

      const checkpoint = await app.inject({
        method: 'POST',
        url: `/api/tools/chat/threads/${threadId}/messages/${userMessage.id}/checkpoints`,
        payload: {},
      });
      expect(checkpoint.statusCode).toBe(201);
      const checkpointId = checkpoint.json().id as string;
      expect(checkpoint.json()).toMatchObject({
        threadId,
        messageId: userMessage.id,
      });

      const edited = await app.inject({
        method: 'POST',
        url: `/api/tools/chat/threads/${threadId}/messages/${userMessage.id}/edit`,
        payload: { content: 'Edited question' },
      });
      expect(edited.statusCode).toBe(200);
      const editEvents = parseSseEvents(edited.body);
      expect(editEvents.find((event) => event.type === 'checkpoints')).toBeTruthy();
      expect(editEvents.find((event) => event.type === 'done')?.message).toMatchObject({
        content: 'Edited answer',
      });
      const afterEdit = await app.inject({
        method: 'GET',
        url: `/api/tools/chat/threads/${threadId}`,
      });
      expect(afterEdit.json().messages).toHaveLength(2);
      expect(afterEdit.json().messages[0]).toMatchObject({
        id: userMessage.id,
        content: 'Edited question',
      });

      const restored = await app.inject({
        method: 'POST',
        url: `/api/tools/chat/checkpoints/${checkpointId}/restore`,
      });
      expect(restored.statusCode).toBe(200);
      expect(restored.json().messages).toHaveLength(1);
      expect(restored.json().messages[0]).toMatchObject({
        id: userMessage.id,
        content: 'Hello chat',
      });
      expect(restored.json().checkpoints.length).toBeGreaterThanOrEqual(2);

      const branched = await app.inject({
        method: 'POST',
        url: `/api/tools/chat/checkpoints/${checkpointId}/branch`,
      });
      expect(branched.statusCode).toBe(200);
      expect(branched.json().title).toContain('(branch)');
      expect(branched.json().messages).toHaveLength(1);
      const branchId = branched.json().id as string;
      expect(branchId).not.toBe(threadId);

      const threads = await app.inject({
        method: 'GET',
        url: '/api/tools/chat/threads',
      });
      expect(threads.json()).toHaveLength(2);

      const deleted = await app.inject({
        method: 'DELETE',
        url: `/api/tools/chat/threads/${threadId}`,
      });
      expect(deleted.statusCode).toBe(204);
    } finally {
      globalThis.fetch = originalFetch;
      await app.close();
    }
  });

  it('uses DeepSeek server web tools with deepseek-flash and preserves server_tool_calls across turns', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });
    const originalFetch = globalThis.fetch;

    const savedDeepSeek = await app.inject({
      method: 'PUT',
      url: '/api/ai/deepseek/settings',
      payload: {
        baseUrl: 'https://mock.deepseek.test',
        apiKey: 'sk-deepseek-test-key',
        model: 'deepseek-chat',
      },
    });
    expect(savedDeepSeek.statusCode).toBe(200);
    const savedChat = await app.inject({
      method: 'PUT',
      url: '/api/ai/chat/settings',
      payload: { provider: 'deepseek' },
    });
    expect(savedChat.statusCode).toBe(200);

    const searchCallStarted = {
      index: 0,
      id: 'srvtoolu_search_1',
      type: 'deepseek_web_search',
      kind: 'deep_search',
      action: { type: 'search', queries: ['DeepSeek V4.1'] },
      status: 'running',
    };
    const searchCallCompleted = {
      ...searchCallStarted,
      status: 'completed',
      sources: [
        {
          type: 'url',
          url: 'https://example.com/news',
          title: 'Example News',
          snippet: 'Latest news snippet',
          site_name: 'Example',
          published_at: '2026-01-02T03:04:05+00:00',
        },
      ],
    };
    const serverToolSteps = [
      {
        index: 0,
        reasoning_content: 'Searching for current details.',
        calls: [searchCallCompleted],
      },
      {
        index: 1,
        reasoning_content: 'Reading the linked page.',
        calls: [
          {
            index: 0,
            id: 'srvtoolu_read_1',
            type: 'deepseek_read_url',
            kind: 'read_link',
            action: { type: 'read_link', url: 'https://example.com/page' },
            status: 'completed',
            page: {
              url: 'https://example.com/page',
              title: 'Example Page',
              published_at: '2026-01-02',
            },
            signature: 'encrypted-page-signature',
          },
        ],
      },
    ];
    const annotations = [
      {
        type: 'url_citation',
        url_citation: {
          url: 'https://example.com/news',
          title: 'Example News',
          start_index: 0,
          end_index: 20,
        },
      },
    ];

    const requests: {
      url: string;
      body: {
        model?: string;
        tools?: unknown;
        tool_choice?: unknown;
        messages?: {
          role: string;
          content?: string;
          server_tool_calls?: unknown[];
        }[];
      };
    }[] = [];
    let callCount = 0;
    globalThis.fetch = (async (
      input: Parameters<typeof fetch>[0],
      init?: Parameters<typeof fetch>[1],
    ) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      if (!url.endsWith('/chat/completions')) {
        throw new Error(`Unexpected fetch: ${url}`);
      }
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        model?: string;
        tools?: unknown;
        tool_choice?: unknown;
        messages?: { role: string; content?: string; server_tool_calls?: unknown[] }[];
      };
      requests.push({ url, body });
      callCount += 1;

      const chunk = (payload: unknown) =>
        `data: ${JSON.stringify(payload)}\n\n`;
      if (callCount === 1) {
        const streamPayload =
          chunk({
            choices: [
              {
                index: 0,
                delta: { reasoning_content: 'Looking up sources. ' },
                finish_reason: null,
              },
            ],
          }) +
          chunk({
            choices: [
              {
                index: 0,
                delta: {},
                server_tool_event: {
                  type: 'step_reasoning_done',
                  step: 0,
                },
                finish_reason: null,
              },
            ],
          }) +
          chunk({
            choices: [
              {
                index: 0,
                delta: {},
                server_tool_event: {
                  type: 'call_started',
                  step: 0,
                  call: searchCallStarted,
                },
                finish_reason: null,
              },
            ],
          }) +
          chunk({
            choices: [
              {
                index: 0,
                delta: {},
                server_tool_event: {
                  type: 'call_completed',
                  step: 0,
                  call: searchCallCompleted,
                },
                finish_reason: null,
              },
            ],
          }) +
          chunk({
            choices: [
              {
                index: 0,
                delta: { content: 'Answer based on search.' },
                finish_reason: null,
              },
            ],
          }) +
          chunk({
            choices: [
              {
                index: 0,
                delta: {
                  server_tool_calls: serverToolSteps,
                  annotations,
                },
                finish_reason: 'stop',
              },
            ],
          }) +
          'data: [DONE]\n\n';
        return new Response(streamPayload, {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        });
      }

      const secondPayload =
        chunk({
          choices: [
            {
              index: 0,
              delta: { content: 'Follow-up answer.' },
              finish_reason: 'stop',
            },
          ],
        }) + 'data: [DONE]\n\n';
      return new Response(secondPayload, {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
      });
    }) as typeof fetch;

    try {
      const created = await app.inject({
        method: 'POST',
        url: '/api/tools/chat/threads',
        payload: { webEnabled: true },
      });
      expect(created.statusCode).toBe(201);
      const threadId = created.json().id as string;

      const sent = await app.inject({
        method: 'POST',
        url: `/api/tools/chat/threads/${threadId}/messages`,
        payload: { content: 'What is new in DeepSeek V4.1?' },
      });
      expect(sent.statusCode).toBe(200);
      expect(requests).toHaveLength(1);
      expect(requests[0]!.url).toBe(
        'https://mock.deepseek.test/chat/completions',
      );
      expect(requests[0]!.body.model).toBe('deepseek-flash');
      expect(requests[0]!.body.tools).toEqual([
        { type: 'deepseek_web_search' },
        { type: 'deepseek_read_url' },
      ]);
      expect(requests[0]!.body.tool_choice).toBe('auto');

      const events = parseSseEvents(sent.body);
      const toolsEvents = events.filter((event) => event.type === 'tools');
      const finalTools = toolsEvents[toolsEvents.length - 1]?.tools as {
        name: string;
        status: string;
        input: string;
        output: string | null;
      }[];
      expect(finalTools).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            name: 'deepseek_web_search',
            status: 'complete',
            input: 'DeepSeek V4.1',
          }),
          expect.objectContaining({
            name: 'deepseek_read_url',
            status: 'complete',
            input: 'https://example.com/page',
          }),
        ]),
      );
      expect(finalTools[0]?.output).toContain('https://example.com/news');
      const done = events.find((event) => event.type === 'done');
      expect(done?.message).toMatchObject({
        role: 'assistant',
        content: 'Answer based on search.',
        reasoning: 'Looking up sources. ',
        status: 'complete',
        serverToolCalls: serverToolSteps,
        annotations,
      });
      expect(
        (done?.message as { sources: { type: string; title: string }[] })
          .sources,
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            type: 'web',
            title: 'Example News',
          }),
          expect.objectContaining({
            type: 'web',
            title: 'Example Page',
          }),
        ]),
      );

      const followUp = await app.inject({
        method: 'POST',
        url: `/api/tools/chat/threads/${threadId}/messages`,
        payload: { content: 'Tell me more' },
      });
      expect(followUp.statusCode).toBe(200);
      expect(requests).toHaveLength(2);
      expect(requests[1]!.body.model).toBe('deepseek-flash');
      const historyAssistant = [...(requests[1]!.body.messages ?? [])]
        .reverse()
        .find((message) => message.role === 'assistant');
      expect(historyAssistant).toMatchObject({
        role: 'assistant',
        content: 'Answer based on search.',
        server_tool_calls: serverToolSteps,
      });
      const followUpEvents = parseSseEvents(followUp.body);
      expect(followUpEvents.find((event) => event.type === 'done')?.message)
        .toMatchObject({ content: 'Follow-up answer.' });
    } finally {
      globalThis.fetch = originalFetch;
      await app.close();
    }
  });

  it('validates web search settings and blocks private web fetch URLs', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });
    try {
      const initial = await app.inject({
        method: 'GET',
        url: '/api/ai/web-search/settings',
      });
      expect(initial.statusCode).toBe(200);
      expect(initial.json()).toMatchObject({
        provider: 'tavily',
        configured: false,
        apiKeyConfigured: false,
      });
      const saved = await app.inject({
        method: 'PUT',
        url: '/api/ai/web-search/settings',
        payload: {
          baseUrl: 'https://api.tavily.com',
          apiKey: 'tvly-secret-key-1234',
        },
      });
      expect(saved.statusCode).toBe(200);
      expect(saved.json()).toMatchObject({
        provider: 'tavily',
        configured: true,
        apiKeyConfigured: true,
        apiKeyMasked: '••••1234',
      });
      expect(JSON.stringify(saved.json())).not.toContain('tvly-secret-key-1234');

      const switched = await app.inject({
        method: 'PUT',
        url: '/api/ai/web-search/settings',
        payload: { provider: 'firecrawl' },
      });
      expect(switched.statusCode).toBe(200);
      expect(switched.json()).toMatchObject({
        provider: 'firecrawl',
        baseUrl: 'https://api.firecrawl.dev',
        configured: false,
        apiKeyConfigured: false,
      });

      const firecrawlSaved = await app.inject({
        method: 'PUT',
        url: '/api/ai/web-search/settings',
        payload: {
          provider: 'firecrawl',
          baseUrl: 'https://api.firecrawl.dev',
          apiKey: 'fc-secret-key-5678',
        },
      });
      expect(firecrawlSaved.statusCode).toBe(200);
      expect(firecrawlSaved.json()).toMatchObject({
        provider: 'firecrawl',
        configured: true,
        apiKeyConfigured: true,
        apiKeyMasked: '••••5678',
      });
      expect(JSON.stringify(firecrawlSaved.json())).not.toContain('fc-secret-key-5678');

      const originalFetch = globalThis.fetch;
      globalThis.fetch = (async (
        input: Parameters<typeof fetch>[0],
        init?: Parameters<typeof fetch>[1],
      ) => {
        const url = typeof input === 'string' ? input : input.toString();
        expect(url).toBe('https://api.firecrawl.dev/v2/search');
        const headers = new Headers(init?.headers);
        expect(headers.get('authorization')).toBe('Bearer fc-secret-key-5678');
        const body = JSON.parse(String(init?.body ?? '{}')) as {
          query?: string;
          limit?: number;
          sources?: string[];
        };
        expect(body).toMatchObject({
          query: 'test query',
          limit: 5,
          sources: ['web'],
        });
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              web: [
                {
                  title: 'Firecrawl Result',
                  url: 'https://example.com/result',
                  description: 'Result description',
                },
              ],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }) as typeof fetch;
      try {
        const results = await webSearch(
          {
            provider: 'firecrawl',
            baseUrl: 'https://api.firecrawl.dev',
            apiKey: 'fc-secret-key-5678',
            updatedAt: '',
          },
          'test query',
        );
        expect(results).toEqual({
          query: 'test query',
          results: [
            {
              title: 'Firecrawl Result',
              url: 'https://example.com/result',
              content: 'Result description',
              score: null,
            },
          ],
        });
      } finally {
        globalThis.fetch = originalFetch;
      }

      const cleared = await app.inject({
        method: 'PUT',
        url: '/api/ai/web-search/settings',
        payload: { provider: 'firecrawl', clearApiKey: true },
      });
      expect(cleared.json()).toMatchObject({
        provider: 'firecrawl',
        configured: false,
        apiKeyConfigured: false,
      });
      await expect(webFetchUrl('http://127.0.0.1:4310/api/health')).rejects.toThrow(
        /blocked private/,
      );
      await expect(webFetchUrl('http://localhost/admin')).rejects.toThrow(
        /blocked private/,
      );
      await expect(webFetchUrl('file:///etc/passwd')).rejects.toThrow(
        /http:\/\/ and https:\/\//,
      );
    } finally {
      await app.close();
    }
  });
});

function makeReleaseZip(version: string): Buffer {
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ name: 'supertools', version }),
    'package-lock.json': JSON.stringify({ lockfileVersion: 3 }),
    'apps/server/package.json': JSON.stringify({
      name: '@supertools/server',
      version,
    }),
    'apps/server/src/server.ts': '// server entry',
    'apps/server/src/update/restart-helper.mjs': '// helper',
    'apps/web/package.json': JSON.stringify({
      name: '@supertools/web',
      version,
    }),
    'apps/web/dist/index.html': '<!doctype html><div id="root"></div>',
    'packages/shared/package.json': JSON.stringify({
      name: '@supertools/shared',
      version,
    }),
    'packages/shared/src/index.ts': 'export {};',
  };
  const entries: Record<string, Uint8Array> = {
    [`supertools-${version}/`]: new Uint8Array(0),
  };
  for (const [name, content] of Object.entries(files)) {
    entries[`supertools-${version}/${name}`] = strToU8(content);
  }
  return Buffer.from(zipSync(entries));
}

function makeUpdateFetch(
  version: string,
  archive: Buffer,
  options: { wrongChecksum?: boolean; noRelease?: boolean } = {},
) {
  const assetName = `supertools-${version}.zip`;
  const assetUrl = `https://downloads.test/${assetName}`;
  const checksumUrl = `https://downloads.test/${assetName}.sha256`;
  const checksum = options.wrongChecksum
    ? '0'.repeat(64)
    : createHash('sha256').update(archive).digest('hex');
  const release = {
    tag_name: `v${version}`,
    name: `SuperTools v${version}`,
    body: `Release notes for ${version}`,
    html_url: `https://github.com/keithkeekw/SuperTools/releases/tag/v${version}`,
    published_at: '2026-12-30T10:00:00Z',
    draft: false,
    prerelease: false,
    assets: [
      {
        name: assetName,
        size: archive.length,
        browser_download_url: assetUrl,
        digest: `sha256:${createHash('sha256').update(archive).digest('hex')}`,
      },
      {
        name: `${assetName}.sha256`,
        size: 80,
        browser_download_url: checksumUrl,
      },
    ],
  };
  const calls: Record<string, number> = {};
  const fetchImpl: typeof fetch = async (input) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    calls[url] = (calls[url] ?? 0) + 1;
    if (options.noRelease) {
      return new Response('not found', { status: 404 });
    }
    if (url.endsWith('/releases/latest')) {
      return new Response(JSON.stringify(release), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (url === assetUrl) {
      return new Response(archive, {
        status: 200,
        headers: { 'content-type': 'application/octet-stream' },
      });
    }
    if (url === checksumUrl) {
      return new Response(`${checksum}  ${assetName}\n`, {
        status: 200,
        headers: { 'content-type': 'text/plain' },
      });
    }
    return new Response('not found', { status: 404 });
  };
  return { fetchImpl, calls };
}

describe('app updates', () => {
  it('compares release versions and parses tags', () => {
    expect(parseReleaseVersion('v0.2.0')).toBe('0.2.0');
    expect(parseReleaseVersion('1.2.3-beta.1')).toBe('1.2.3-beta.1');
    expect(parseReleaseVersion('not-a-version')).toBeNull();
    expect(compareVersions('0.2.0', '0.1.9')).toBe(1);
    expect(compareVersions('0.1.0', '0.1.0')).toBe(0);
    expect(compareVersions('0.1.0-beta.1', '0.1.0')).toBe(-1);
  });

  it('checks GitHub Releases, returns release metadata, and caches checks', async () => {
    const dir = makeTempDir();
    const archive = makeReleaseZip('9.9.9');
    const { fetchImpl, calls } = makeUpdateFetch('9.9.9', archive);
    const app = await buildApp({
      dbPath: join(dir, 'test.db'),
      logger: false,
      update: { fetchImpl },
    });

    try {
      const first = await app.inject({
        method: 'GET',
        url: '/api/updates/check',
      });
      expect(first.statusCode).toBe(200);
      expect(first.json()).toMatchObject({
        currentVersion: APP_VERSION,
        latestVersion: '9.9.9',
        updateAvailable: true,
        release: {
          version: '9.9.9',
          tag: 'v9.9.9',
          notes: 'Release notes for 9.9.9',
          assetName: 'supertools-9.9.9.zip',
          assetSize: archive.length,
        },
        cached: false,
      });
      expect(typeof first.json().checkedAt).toBe('string');
      const checkUrl = Object.keys(calls).find((url) =>
        url.endsWith('/releases/latest'),
      );
      expect(checkUrl).toBeTruthy();
      expect(calls[checkUrl ?? '']).toBe(1);

      const second = await app.inject({
        method: 'GET',
        url: '/api/updates/check',
      });
      expect(second.statusCode).toBe(200);
      expect(second.json().cached).toBe(true);
      expect(calls[checkUrl ?? '']).toBe(1);

      const forced = await app.inject({
        method: 'GET',
        url: '/api/updates/check?force=1',
      });
      expect(forced.statusCode).toBe(200);
      expect(forced.json().cached).toBe(false);
      expect(calls[checkUrl ?? '']).toBe(2);
    } finally {
      await app.close();
    }
  });

  it('reports no releases without failing the check route', async () => {
    const dir = makeTempDir();
    const { fetchImpl } = makeUpdateFetch('9.9.9', makeReleaseZip('9.9.9'), {
      noRelease: true,
    });
    const app = await buildApp({
      dbPath: join(dir, 'test.db'),
      logger: false,
      update: { fetchImpl },
    });

    try {
      const response = await app.inject({
        method: 'GET',
        url: '/api/updates/check',
      });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toMatchObject({
        currentVersion: APP_VERSION,
        latestVersion: null,
        updateAvailable: false,
        release: null,
      });
    } finally {
      await app.close();
    }
  });

  it('stages, verifies, backs up, and schedules an update install', async () => {
    const dir = makeTempDir();
    const version = '9.9.9';
    const archive = makeReleaseZip(version);
    const { fetchImpl } = makeUpdateFetch(version, archive);
    const restartCalls: {
      pendingPath: string;
      payload: PendingRestartPayload;
    }[] = [];
    const installedDirs: string[] = [];
    const app = await buildApp({
      dbPath: join(dir, 'test.db'),
      logger: false,
      update: {
        fetchImpl,
        installDependencies: async (stagingDir) => {
          installedDirs.push(stagingDir);
          writeFileSync(join(stagingDir, 'node_modules-marker'), 'ok');
        },
        restartApp: (pendingPath, payload) => {
          restartCalls.push({ pendingPath, payload });
        },
      },
    });

    try {
      await app.inject({
        method: 'POST',
        url: '/api/tools/todos',
        payload: { title: 'Saved before update' },
      });

      const wrongVersion = await app.inject({
        method: 'POST',
        url: '/api/updates/install',
        payload: { version: '8.0.0' },
      });
      expect(wrongVersion.statusCode).toBe(409);

      const started = await app.inject({
        method: 'POST',
        url: '/api/updates/install',
        payload: { version },
      });
      expect(started.statusCode).toBe(202);
      expect(started.json()).toEqual({ started: true, version });

      await waitFor(() => restartCalls.length === 1);
      expect(installedDirs).toHaveLength(1);

      const status = await app.inject({
        method: 'GET',
        url: '/api/updates/status',
      });
      expect(status.statusCode).toBe(200);
      expect(status.json()).toMatchObject({
        phase: 'restarting',
        version,
        error: null,
      });
      expect(status.json().backupFile).toMatch(
        /^backups\/pre-update-9\.9\.9-.*\.db$/,
      );

      const concurrent = await app.inject({
        method: 'POST',
        url: '/api/updates/install',
        payload: { version },
      });
      expect(concurrent.statusCode).toBe(409);

      const restart = restartCalls[0];
      expect(restart).toBeTruthy();
      const pendingPath = restart?.pendingPath ?? '';
      expect(existsSync(pendingPath)).toBe(true);
      const pending = JSON.parse(
        readFileSync(pendingPath, 'utf8'),
      ) as PendingRestartPayload;
      expect(pending).toMatchObject({
        version,
        activeDir: `versions/${version}`,
        oldPid: process.pid,
        previousVersion: APP_VERSION,
      });
      expect(pending.previousEntry).toMatch(
        /apps[\\/]server[\\/]src[\\/]server\.ts$/,
      );
      expect(pending.backupPath).toBeTruthy();
      expect(existsSync(pending.backupPath ?? '')).toBe(true);

      const backupDb = new DatabaseSync(pending.backupPath ?? '', {
        readOnly: true,
      });
      const backupTitles = backupDb
        .prepare('SELECT title FROM todos WHERE title = ?')
        .all('Saved before update') as { title: string }[];
      expect(backupTitles).toHaveLength(1);
      backupDb.close();

      const installedDir = join(dir, 'updates', 'versions', version);
      expect(existsSync(join(installedDir, 'node_modules-marker'))).toBe(true);
      const installedServerPackage = JSON.parse(
        readFileSync(
          join(installedDir, 'apps', 'server', 'package.json'),
          'utf8',
        ),
      ) as { version: string };
      expect(installedServerPackage.version).toBe(version);
      const installedRootPackage = JSON.parse(
        readFileSync(join(installedDir, 'package.json'), 'utf8'),
      ) as { version: string };
      expect(installedRootPackage.version).toBe(version);
    } finally {
      await app.close();
    }
  });

  it('rejects an update package with a bad checksum without scheduling restart', async () => {
    const dir = makeTempDir();
    const version = '9.9.9';
    const archive = makeReleaseZip(version);
    const { fetchImpl } = makeUpdateFetch(version, archive, {
      wrongChecksum: true,
    });
    let installCalled = false;
    let restartCalled = false;
    const app = await buildApp({
      dbPath: join(dir, 'test.db'),
      logger: false,
      update: {
        fetchImpl,
        installDependencies: async () => {
          installCalled = true;
        },
        restartApp: () => {
          restartCalled = true;
        },
      },
    });

    try {
      const started = await app.inject({
        method: 'POST',
        url: '/api/updates/install',
        payload: { version },
      });
      expect(started.statusCode).toBe(202);
      await waitFor(async () => {
        const status = await app.inject({
          method: 'GET',
          url: '/api/updates/status',
        });
        return status.json().phase === 'error';
      });
      const status = await app.inject({
        method: 'GET',
        url: '/api/updates/status',
      });
      expect(status.json().error).toContain('checksum');
      expect(installCalled).toBe(false);
      expect(restartCalled).toBe(false);
      expect(
        existsSync(join(dir, 'updates', 'versions', version)),
      ).toBe(false);
      expect(existsSync(join(dir, 'updates', 'pending.json'))).toBe(false);
    } finally {
      await app.close();
    }
  });

  it('rejects unsafe archive paths and mismatched package versions', () => {
    const dir = makeTempDir();
    const traversalZip = Buffer.from(
      zipSync({
        'supertools-9.9.9/../escape.txt': strToU8('nope'),
      }),
    );
    expect(() =>
      extractReleaseZip(traversalZip, '9.9.9', join(dir, 'staging-one')),
    ).toThrow(UpdateError);

    const mismatchZip = makeReleaseZip('9.9.9');
    expect(() =>
      extractReleaseZip(mismatchZip, '8.8.8', join(dir, 'staging-two')),
    ).toThrow(/version does not match/);
  });
});

describe('backup and restore', () => {
  it('downloads a consistent SQLite backup of the current database', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    try {
      const created = await app.inject({
        method: 'POST',
        url: '/api/tools/todos',
        payload: { title: 'Backup task' },
      });
      expect(created.statusCode).toBe(201);

      const download = await app.inject({
        method: 'GET',
        url: '/api/settings/backup',
      });
      expect(download.statusCode).toBe(200);
      expect(download.headers['content-type']).toContain(
        'application/vnd.sqlite3',
      );
      expect(download.headers['content-disposition']).toMatch(
        /attachment; filename="supertools-backup-.*\.db"/,
      );
      expect(download.rawPayload.subarray(0, 16).toString('utf8')).toBe(
        'SQLite format 3\u0000',
      );

      const backupPath = join(dir, 'downloaded-backup.db');
      writeFileSync(backupPath, download.rawPayload);
      const backupDb = new DatabaseSync(backupPath, { readOnly: true });
      const todo = backupDb
        .prepare('SELECT title FROM todos WHERE title = ?')
        .get('Backup task') as { title: string } | undefined;
      expect(todo?.title).toBe('Backup task');
      const migrations = backupDb
        .prepare('SELECT name FROM schema_migrations')
        .all() as { name: string }[];
      expect(migrations.map((row) => row.name)).toContain('0018_ems_ask.sql');
      backupDb.close();
    } finally {
      await app.close();
    }
  });

  it('restores a backup, creates a safety backup, and keeps the server usable', async () => {
    const dir = makeTempDir();
    const dbPath = join(dir, 'test.db');
    const app = await buildApp({ dbPath, logger: false });

    try {
      await app.inject({
        method: 'POST',
        url: '/api/tools/todos',
        payload: { title: 'Before Restore' },
      });
      const backup = await app.inject({
        method: 'GET',
        url: '/api/settings/backup',
      });
      expect(backup.statusCode).toBe(200);

      await app.inject({
        method: 'POST',
        url: '/api/tools/todos',
        payload: { title: 'After Backup' },
      });
      const beforeRestore = await app.inject({
        method: 'GET',
        url: '/api/tools/todos',
      });
      expect(
        beforeRestore.json().map((todo: { title: string }) => todo.title),
      ).toEqual(expect.arrayContaining(['Before Restore', 'After Backup']));

      const restored = await app.inject({
        method: 'POST',
        url: '/api/settings/restore',
        headers: { 'content-type': 'application/octet-stream' },
        payload: backup.rawPayload,
      });
      expect(restored.statusCode).toBe(200);
      const restoreBody = restored.json() as {
        ok: boolean;
        safetyBackup: string;
        restoredAt: string;
      };
      expect(restoreBody.ok).toBe(true);
      expect(restoreBody.safetyBackup).toMatch(
        /^backups\/pre-restore-.*\.db$/,
      );
      expect(typeof restoreBody.restoredAt).toBe('string');

      const safetyPath = join(dir, restoreBody.safetyBackup);
      expect(existsSync(safetyPath)).toBe(true);
      const safetyDb = new DatabaseSync(safetyPath, { readOnly: true });
      const safetyTitles = safetyDb
        .prepare('SELECT title FROM todos ORDER BY title')
        .all() as { title: string }[];
      expect(safetyTitles.map((row) => row.title)).toEqual(
        expect.arrayContaining(['Before Restore', 'After Backup']),
      );
      safetyDb.close();

      const afterRestore = await app.inject({
        method: 'GET',
        url: '/api/tools/todos',
      });
      const titlesAfterRestore = afterRestore
        .json()
        .map((todo: { title: string }) => todo.title);
      expect(titlesAfterRestore).toContain('Before Restore');
      expect(titlesAfterRestore).not.toContain('After Backup');

      const newTodo = await app.inject({
        method: 'POST',
        url: '/api/tools/todos',
        payload: { title: 'After Restore' },
      });
      expect(newTodo.statusCode).toBe(201);
      const finalList = await app.inject({
        method: 'GET',
        url: '/api/tools/todos',
      });
      expect(
        finalList.json().map((todo: { title: string }) => todo.title),
      ).toEqual(expect.arrayContaining(['Before Restore', 'After Restore']));
    } finally {
      await app.close();
    }
  });

  it('rejects invalid restore files without changing the current database', async () => {
    const dir = makeTempDir();
    const app = await buildApp({
      dbPath: join(dir, 'test.db'),
      logger: false,
    });

    try {
      await app.inject({
        method: 'POST',
        url: '/api/tools/todos',
        payload: { title: 'Keep Me' },
      });

      const notSqlite = await app.inject({
        method: 'POST',
        url: '/api/settings/restore',
        headers: { 'content-type': 'application/octet-stream' },
        payload: Buffer.from('not a sqlite backup'),
      });
      expect(notSqlite.statusCode).toBe(400);
      expect(notSqlite.json().message).toContain('valid SuperTools SQLite');

      const plainPath = join(dir, 'plain.db');
      const plainDb = new DatabaseSync(plainPath);
      plainDb.exec('CREATE TABLE unrelated (id INTEGER PRIMARY KEY)');
      plainDb.close();
      const unrelated = await app.inject({
        method: 'POST',
        url: '/api/settings/restore',
        headers: { 'content-type': 'application/octet-stream' },
        payload: readFileSync(plainPath),
      });
      expect(unrelated.statusCode).toBe(400);
      expect(unrelated.json().message).toContain('not a valid SuperTools backup');

      const empty = await app.inject({
        method: 'POST',
        url: '/api/settings/restore',
        headers: { 'content-type': 'application/octet-stream' },
        payload: Buffer.alloc(0),
      });
      expect(empty.statusCode).toBe(400);

      const list = await app.inject({ method: 'GET', url: '/api/tools/todos' });
      expect(list.json().map((todo: { title: string }) => todo.title)).toEqual([
        'Keep Me',
      ]);
    } finally {
      await app.close();
    }
  });
});

describe('admin password settings', () => {
  const strongPassword = 'NewPassword1!';

  it('verifies the default credentials and rejects invalid ones', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    const defaultLogin = await app.inject({
      method: 'POST',
      url: '/api/auth/verify',
      payload: { username: 'admin', password: 'supertools@2810' },
    });
    expect(defaultLogin.statusCode).toBe(200);
    expect(defaultLogin.json()).toEqual({ ok: true });

    const wrongPassword = await app.inject({
      method: 'POST',
      url: '/api/auth/verify',
      payload: { username: 'admin', password: 'wrong-password' },
    });
    expect(wrongPassword.statusCode).toBe(401);
    expect(wrongPassword.json()).toMatchObject({ message: 'Invalid username or password.' });

    const wrongUsername = await app.inject({
      method: 'POST',
      url: '/api/auth/verify',
      payload: { username: 'not-admin', password: 'supertools@2810' },
    });
    expect(wrongUsername.statusCode).toBe(401);

    await app.close();
  });

  it('enforces password rules, verifies the current password, and persists the change', async () => {
    const dir = makeTempDir();
    const dbPath = join(dir, 'test.db');
    let app = await buildApp({ dbPath, logger: false });

    const invalidPasswords = [
      { password: 'Abcdefg1!', message: 'Password must be at least 12 characters long.' },
      { password: '123456789012!', message: 'Password must include at least one letter.' },
      { password: 'abcdefghijkl!', message: 'Password must include at least one number.' },
      { password: 'abcdefghijk1', message: 'Password must include at least one special character.' },
    ];

    for (const { password, message } of invalidPasswords) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/settings/password',
        payload: { currentPassword: 'supertools@2810', newPassword: password },
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ message });
    }

    const wrongCurrent = await app.inject({
      method: 'POST',
      url: '/api/settings/password',
      payload: { currentPassword: 'not-the-password', newPassword: strongPassword },
    });
    expect(wrongCurrent.statusCode).toBe(401);
    expect(wrongCurrent.json()).toMatchObject({ message: 'Current password is incorrect.' });

    const changed = await app.inject({
      method: 'POST',
      url: '/api/settings/password',
      payload: { currentPassword: 'supertools@2810', newPassword: strongPassword },
    });
    expect(changed.statusCode).toBe(200);
    expect(changed.json()).toEqual({ ok: true });

    const oldPassword = await app.inject({
      method: 'POST',
      url: '/api/auth/verify',
      payload: { username: 'admin', password: 'supertools@2810' },
    });
    expect(oldPassword.statusCode).toBe(401);

    const newPassword = await app.inject({
      method: 'POST',
      url: '/api/auth/verify',
      payload: { username: 'admin', password: strongPassword },
    });
    expect(newPassword.statusCode).toBe(200);

    const stored = app.db
      .prepare('SELECT password_hash, password_salt FROM admin_credentials WHERE id = 1')
      .get() as { password_hash: string; password_salt: string };
    expect(stored.password_hash).not.toBe(strongPassword);
    expect(stored.password_hash).not.toContain(strongPassword);
    expect(stored.password_salt).toBeTruthy();

    await app.close();

    app = await buildApp({ dbPath, logger: false });
    const persistedOld = await app.inject({
      method: 'POST',
      url: '/api/auth/verify',
      payload: { username: 'admin', password: 'supertools@2810' },
    });
    expect(persistedOld.statusCode).toBe(401);

    const persistedNew = await app.inject({
      method: 'POST',
      url: '/api/auth/verify',
      payload: { username: 'admin', password: strongPassword },
    });
    expect(persistedNew.statusCode).toBe(200);

    await app.close();
  });
});

describe('app visibility settings', () => {
  const demoTool: ToolModule = {
    id: 'demo',
    name: 'Demo',
    description: 'Demo tool for settings tests',
    register() {},
  };

  it('defaults apps to enabled, persists toggles, and validates updates', async () => {
    const dir = makeTempDir();
    const dbPath = join(dir, 'test.db');
    (tools as ToolModule[]).push(demoTool);

    try {
      let app = await buildApp({ dbPath, logger: false });

      const initial = await app.inject({ method: 'GET', url: '/api/settings/apps' });
      expect(initial.statusCode).toBe(200);
      expect(initial.json()).toEqual({
        apps: [
          { id: 'todos', enabled: true },
          { id: 'notes', enabled: true },
          { id: 'ems', enabled: true },
          { id: 'bookmarks', enabled: true },
          { id: 'vault', enabled: true },
          { id: 'chat', enabled: true },
          { id: 'projects', enabled: true },
          { id: 'demo', enabled: true },
        ],
      });

      const disabled = await app.inject({
        method: 'PUT',
        url: '/api/settings/apps/demo',
        payload: { enabled: false },
      });
      expect(disabled.statusCode).toBe(200);
      expect(disabled.json()).toEqual({ id: 'demo', enabled: false });

      const afterToggle = await app.inject({ method: 'GET', url: '/api/settings/apps' });
      expect(afterToggle.json()).toEqual({
        apps: [
          { id: 'todos', enabled: true },
          { id: 'notes', enabled: true },
          { id: 'ems', enabled: true },
          { id: 'bookmarks', enabled: true },
          { id: 'vault', enabled: true },
          { id: 'chat', enabled: true },
          { id: 'projects', enabled: true },
          { id: 'demo', enabled: false },
        ],
      });

      const invalidBody = await app.inject({
        method: 'PUT',
        url: '/api/settings/apps/demo',
        payload: { enabled: 'no' },
      });
      expect(invalidBody.statusCode).toBe(400);

      const unknownTool = await app.inject({
        method: 'PUT',
        url: '/api/settings/apps/missing',
        payload: { enabled: false },
      });
      expect(unknownTool.statusCode).toBe(404);

      await app.close();

      app = await buildApp({ dbPath, logger: false });
      const persisted = await app.inject({ method: 'GET', url: '/api/settings/apps' });
      expect(persisted.json()).toEqual({
        apps: [
          { id: 'todos', enabled: true },
          { id: 'notes', enabled: true },
          { id: 'ems', enabled: true },
          { id: 'bookmarks', enabled: true },
          { id: 'vault', enabled: true },
          { id: 'chat', enabled: true },
          { id: 'projects', enabled: true },
          { id: 'demo', enabled: false },
        ],
      });

      const reenabled = await app.inject({
        method: 'PUT',
        url: '/api/settings/apps/demo',
        payload: { enabled: true },
      });
      expect(reenabled.json()).toEqual({ id: 'demo', enabled: true });

      const reordered = await app.inject({
        method: 'PUT',
        url: '/api/settings/apps/order',
        payload: {
          ids: ['demo', 'ems', 'todos', 'notes', 'bookmarks', 'vault', 'chat', 'projects'],
        },
      });
      expect(reordered.statusCode).toBe(200);
      expect(reordered.json().apps.map((item: { id: string }) => item.id)).toEqual([
        'demo',
        'ems',
        'todos',
        'notes',
        'bookmarks',
        'vault',
        'chat',
        'projects',
      ]);

      const afterReorder = await app.inject({ method: 'GET', url: '/api/settings/apps' });
      expect(afterReorder.json().apps.map((item: { id: string }) => item.id)).toEqual([
        'demo',
        'ems',
        'todos',
        'notes',
        'bookmarks',
        'vault',
        'chat',
        'projects',
      ]);

      const invalidOrder = await app.inject({
        method: 'PUT',
        url: '/api/settings/apps/order',
        payload: { ids: ['todos', 'todos', 'notes', 'ems', 'bookmarks'] },
      });
      expect(invalidOrder.statusCode).toBe(400);

      const incompleteOrder = await app.inject({
        method: 'PUT',
        url: '/api/settings/apps/order',
        payload: { ids: ['todos'] },
      });
      expect(incompleteOrder.statusCode).toBe(400);

      const unknownOrder = await app.inject({
        method: 'PUT',
        url: '/api/settings/apps/order',
        payload: { ids: ['todos', 'notes', 'ems', 'bookmarks', 'missing'] },
      });
      expect(unknownOrder.statusCode).toBe(400);

      await app.close();

      app = await buildApp({ dbPath, logger: false });
      const persistedOrder = await app.inject({ method: 'GET', url: '/api/settings/apps' });
      expect(persistedOrder.json().apps.map((item: { id: string }) => item.id)).toEqual([
        'demo',
        'ems',
        'todos',
        'notes',
        'bookmarks',
        'vault',
        'chat',
        'projects',
      ]);

      await app.close();
    } finally {
      (tools as ToolModule[]).pop();
    }
  });
});

describe('todos tool', () => {
  it('creates tasks with defaults and all optional fields', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    const minimal = await app.inject({
      method: 'POST',
      url: '/api/tools/todos',
      payload: { title: '  Write milestone notes  ' },
    });
    expect(minimal.statusCode).toBe(201);
    expect(minimal.json()).toMatchObject({
      title: 'Write milestone notes',
      notes: null,
      todoDate: null,
      dueDate: null,
      priority: 'medium',
      status: 'active',
      progress: 'open',
      tags: [],
      completedAt: null,
    });

    const full = await app.inject({
      method: 'POST',
      url: '/api/tools/todos',
      payload: {
        title: 'Ship Todos',
        notes: 'Check the table and board views.',
        todoDate: '2026-12-30',
        dueDate: '2027-01-02',
        priority: 'high',
        progress: 'in_progress',
        tags: ['Work', 'work', ' Release '],
      },
    });
    expect(full.statusCode).toBe(201);
    expect(full.json()).toMatchObject({
      title: 'Ship Todos',
      notes: 'Check the table and board views.',
      todoDate: '2026-12-30',
      dueDate: '2027-01-02',
      priority: 'high',
      status: 'active',
      progress: 'in_progress',
      tags: ['Work', 'Release'],
    });

    const list = await app.inject({ method: 'GET', url: '/api/tools/todos' });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toHaveLength(2);
    expect(list.json()[0]).toMatchObject({ title: 'Write milestone notes', position: 1 });
    expect(list.json()[1]).toMatchObject({ title: 'Ship Todos', position: 2 });

    await app.close();
  });

  it('validates create and update inputs', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    const invalidCases = [
      { payload: {}, message: 'Task title is required.' },
      { payload: { title: '   ' }, message: 'Task title is required.' },
      { payload: { title: 'x'.repeat(201) }, message: 'Task title must be 200 characters or fewer.' },
      { payload: { title: 'Task', notes: 'x'.repeat(5001) }, message: 'Notes must be 5,000 characters or fewer.' },
      { payload: { title: 'Task', todoDate: '2026-02-30' }, message: 'Todo date must be a valid date (YYYY-MM-DD).' },
      { payload: { title: 'Task', dueDate: 'tomorrow' }, message: 'Due date must be a valid date (YYYY-MM-DD).' },
      {
        payload: { title: 'Task', todoDate: '2027-01-05', dueDate: '2027-01-01' },
        message: 'Todo date cannot be later than due date.',
      },
      { payload: { title: 'Task', priority: 'urgent' }, message: 'Priority must be high, medium, or low.' },
      {
        payload: { title: 'Task', progress: 'blocked' },
        message: 'Progress must be Open, In Progress, Pending, or On-Hold.',
      },
      { payload: { title: 'Task', tags: ['x'.repeat(33)] }, message: 'Tags must be 32 characters or fewer.' },
      { payload: { title: 'Task', tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }, message: 'A task can have at most 20 tags.' },
    ];

    for (const { payload, message } of invalidCases) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/tools/todos',
        payload,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ message });
    }

    const missing = await app.inject({
      method: 'PATCH',
      url: '/api/tools/todos/missing',
      payload: { status: 'done' },
    });
    expect(missing.statusCode).toBe(404);

    const deleteMissing = await app.inject({
      method: 'DELETE',
      url: '/api/tools/todos/missing',
    });
    expect(deleteMissing.statusCode).toBe(404);

    await app.close();
  });

  it('edits tasks, toggles status, replaces tags, and deletes tasks', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    const created = await app.inject({
      method: 'POST',
      url: '/api/tools/todos',
      payload: { title: 'Draft task', tags: ['Old'] },
    });
    const id = created.json().id as string;

    const edited = await app.inject({
      method: 'PATCH',
      url: `/api/tools/todos/${id}`,
      payload: {
        title: 'Updated task',
        notes: 'Updated notes',
        dueDate: '2027-02-01',
        priority: 'low',
        progress: 'pending',
        tags: ['New', 'Second'],
      },
    });
    expect(edited.statusCode).toBe(200);
    expect(edited.json()).toMatchObject({
      title: 'Updated task',
      notes: 'Updated notes',
      dueDate: '2027-02-01',
      priority: 'low',
      status: 'active',
      progress: 'pending',
      tags: ['New', 'Second'],
    });

    const done = await app.inject({
      method: 'PATCH',
      url: `/api/tools/todos/${id}`,
      payload: { status: 'done' },
    });
    expect(done.json()).toMatchObject({ status: 'done' });
    expect(done.json().completedAt).toBeTruthy();

    const active = await app.inject({
      method: 'PATCH',
      url: `/api/tools/todos/${id}`,
      payload: { status: 'active', dueDate: null },
    });
    expect(active.json()).toMatchObject({ status: 'active', dueDate: null, completedAt: null });

    const removed = await app.inject({ method: 'DELETE', url: `/api/tools/todos/${id}` });
    expect(removed.statusCode).toBe(204);

    const list = await app.inject({ method: 'GET', url: '/api/tools/todos' });
    expect(list.json()).toEqual([]);

    const orphanedTags = app.db
      .prepare('SELECT COUNT(*) AS count FROM todo_tags WHERE todo_id = ?')
      .get(id) as { count: number };
    expect(orphanedTags.count).toBe(0);

    await app.close();
  });

  it('persists manual reorder across app restarts and rejects stale input', async () => {
    const dir = makeTempDir();
    const dbPath = join(dir, 'test.db');
    let app = await buildApp({ dbPath, logger: false });

    const first = await app.inject({ method: 'POST', url: '/api/tools/todos', payload: { title: 'First' } });
    const second = await app.inject({ method: 'POST', url: '/api/tools/todos', payload: { title: 'Second' } });
    const third = await app.inject({ method: 'POST', url: '/api/tools/todos', payload: { title: 'Third' } });
    const ids = [first.json().id, second.json().id, third.json().id] as string[];

    const reordered = await app.inject({
      method: 'PUT',
      url: '/api/tools/todos/reorder',
      payload: { ids: [ids[2], ids[0], ids[1]] },
    });
    expect(reordered.statusCode).toBe(200);
    expect(reordered.json().map((todo: { title: string }) => todo.title)).toEqual([
      'Third',
      'First',
      'Second',
    ]);

    const duplicate = await app.inject({
      method: 'PUT',
      url: '/api/tools/todos/reorder',
      payload: { ids: [ids[0], ids[0], ids[1]] },
    });
    expect(duplicate.statusCode).toBe(400);

    const stale = await app.inject({
      method: 'PUT',
      url: '/api/tools/todos/reorder',
      payload: { ids: [ids[0], ids[1]] },
    });
    expect(stale.statusCode).toBe(409);

    await app.close();

    app = await buildApp({ dbPath, logger: false });
    const persisted = await app.inject({ method: 'GET', url: '/api/tools/todos' });
    expect(persisted.json().map((todo: { title: string }) => todo.title)).toEqual([
      'Third',
      'First',
      'Second',
    ]);

    await app.close();
  });

  it('stores, downloads, updates, validates, and cascade-deletes attachments', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    const created = await app.inject({
      method: 'POST',
      url: '/api/tools/todos',
      payload: {
        title: 'Task with attachment',
        attachments: [
          {
            name: 'notes.txt',
            mimeType: 'text/plain',
            dataBase64: Buffer.from('hello attachment').toString('base64'),
          },
        ],
      },
    });
    expect(created.statusCode).toBe(201);
    const todo = created.json();
    expect(todo.attachments).toHaveLength(1);
    expect(todo.attachments[0]).toMatchObject({
      name: 'notes.txt',
      mimeType: 'text/plain',
      size: 16,
    });
    const firstAttachmentId = todo.attachments[0].id as string;

    const downloaded = await app.inject({
      method: 'GET',
      url: `/api/tools/todos/${todo.id}/attachments/${firstAttachmentId}`,
    });
    expect(downloaded.statusCode).toBe(200);
    expect(downloaded.headers['content-type']).toContain('text/plain');
    expect(downloaded.headers['content-disposition']).toContain('notes.txt');
    expect(downloaded.body).toBe('hello attachment');

    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/tools/todos/${todo.id}`,
      payload: {
        removeAttachmentIds: [firstAttachmentId],
        attachments: [
          {
            name: 'image.bin',
            mimeType: 'application/octet-stream',
            dataBase64: Buffer.from([1, 2, 3, 4]).toString('base64'),
          },
        ],
      },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json().attachments).toHaveLength(1);
    expect(updated.json().attachments[0]).toMatchObject({
      name: 'image.bin',
      size: 4,
    });

    const oldAttachment = await app.inject({
      method: 'GET',
      url: `/api/tools/todos/${todo.id}/attachments/${firstAttachmentId}`,
    });
    expect(oldAttachment.statusCode).toBe(404);

    const missingAttachment = await app.inject({
      method: 'GET',
      url: `/api/tools/todos/${todo.id}/attachments/missing`,
    });
    expect(missingAttachment.statusCode).toBe(404);

    const emptyAttachment = await app.inject({
      method: 'POST',
      url: '/api/tools/todos',
      payload: {
        title: 'Bad attachment',
        attachments: [{ name: 'empty.txt', mimeType: 'text/plain', dataBase64: '' }],
      },
    });
    expect(emptyAttachment.statusCode).toBe(400);
    expect(emptyAttachment.json()).toMatchObject({ message: 'Attachment file is empty.' });

    const tooMany = await app.inject({
      method: 'POST',
      url: '/api/tools/todos',
      payload: {
        title: 'Too many attachments',
        attachments: Array.from({ length: 6 }, (_, index) => ({
          name: `file-${index}.txt`,
          mimeType: 'text/plain',
          dataBase64: Buffer.from('x').toString('base64'),
        })),
      },
    });
    expect(tooMany.statusCode).toBe(400);
    expect(tooMany.json()).toMatchObject({ message: 'A task can have at most 5 attachments.' });

    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/tools/todos/${todo.id}`,
    });
    expect(removed.statusCode).toBe(204);
    const attachmentRows = app.db
      .prepare('SELECT COUNT(*) AS count FROM todo_attachments WHERE todo_id = ?')
      .get(todo.id) as { count: number };
    expect(attachmentRows.count).toBe(0);

    await app.close();
  });
});

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

describe('notes tool', () => {
  it('creates notes with defaults and updates title, content, and tags', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    const created = await app.inject({
      method: 'POST',
      url: '/api/tools/notes',
      payload: {},
    });
    expect(created.statusCode).toBe(201);
    const note = created.json();
    expect(note).toMatchObject({
      title: '',
      content: '',
      tags: [],
      pinned: false,
    });
    expect(note.createdAt).toBeTruthy();
    expect(note.updatedAt).toBeTruthy();

    await wait(5);
    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/tools/notes/${note.id}`,
      payload: {
        title: 'Release Notes',
        content: '# Release\n\n- Item one\n- Item two',
        tags: ['Work', 'work', ' Ideas '],
      },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      id: note.id,
      title: 'Release Notes',
      content: '# Release\n\n- Item one\n- Item two',
      tags: ['Work', 'Ideas'],
      pinned: false,
    });
    expect(updated.json().updatedAt > note.updatedAt).toBe(true);

    const list = await app.inject({ method: 'GET', url: '/api/tools/notes' });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toHaveLength(1);
    expect(list.json()[0]).toMatchObject({ title: 'Release Notes', tags: ['Work', 'Ideas'] });

    await app.close();
  });

  it('validates note input and returns 404 for missing notes', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    const invalidCases = [
      { payload: { title: 42 }, message: 'Note title must be text.' },
      { payload: { title: 'x'.repeat(201) }, message: 'Note title must be 200 characters or fewer.' },
      { payload: { content: 42 }, message: 'Note content must be text.' },
      {
        payload: { content: 'x'.repeat(200001) },
        message: 'Note content must be 200,000 characters or fewer.',
      },
      { payload: { pinned: 'yes' }, message: 'Pinned must be true or false.' },
      { payload: { tags: 'Work' }, message: 'Tags must be a list of text values.' },
      { payload: { tags: ['x'.repeat(33)] }, message: 'Tags must be 32 characters or fewer.' },
      {
        payload: { tags: Array.from({ length: 21 }, (_, index) => `tag-${index}`) },
        message: 'A note can have at most 20 tags.',
      },
    ];

    for (const { payload, message } of invalidCases) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/tools/notes',
        payload,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ message });
    }

    const missingUpdate = await app.inject({
      method: 'PATCH',
      url: '/api/tools/notes/missing',
      payload: { title: 'Nope' },
    });
    expect(missingUpdate.statusCode).toBe(404);
    expect(missingUpdate.json()).toMatchObject({ message: 'Note not found.' });

    const missingDelete = await app.inject({
      method: 'DELETE',
      url: '/api/tools/notes/missing',
    });
    expect(missingDelete.statusCode).toBe(404);
    expect(missingDelete.json()).toMatchObject({ message: 'Note not found.' });

    await app.close();
  });

  it('orders pinned notes first, keeps updated_at on pin-only updates, and persists across restarts', async () => {
    const dir = makeTempDir();
    const dbPath = join(dir, 'test.db');
    let app = await buildApp({ dbPath, logger: false });

    const first = await app.inject({
      method: 'POST',
      url: '/api/tools/notes',
      payload: { title: 'First', tags: ['Old'] },
    });
    await wait(5);
    await app.inject({
      method: 'POST',
      url: '/api/tools/notes',
      payload: { title: 'Second' },
    });
    await wait(5);
    const third = await app.inject({
      method: 'POST',
      url: '/api/tools/notes',
      payload: { title: 'Third', tags: ['Keep', 'Drop'] },
    });

    const firstNote = first.json();
    const thirdNote = third.json();

    const initial = await app.inject({ method: 'GET', url: '/api/tools/notes' });
    expect(initial.json().map((note: { title: string }) => note.title)).toEqual([
      'Third',
      'Second',
      'First',
    ]);

    const pinnedFirst = await app.inject({
      method: 'PATCH',
      url: `/api/tools/notes/${firstNote.id}`,
      payload: { pinned: true },
    });
    expect(pinnedFirst.statusCode).toBe(200);
    expect(pinnedFirst.json().pinned).toBe(true);
    expect(pinnedFirst.json().updatedAt).toBe(firstNote.updatedAt);

    const pinnedThird = await app.inject({
      method: 'PATCH',
      url: `/api/tools/notes/${thirdNote.id}`,
      payload: { pinned: true },
    });
    expect(pinnedThird.json().updatedAt).toBe(thirdNote.updatedAt);

    const afterPin = await app.inject({ method: 'GET', url: '/api/tools/notes' });
    expect(afterPin.json().map((note: { title: string }) => note.title)).toEqual([
      'Third',
      'First',
      'Second',
    ]);

    await wait(5);
    const replacedTags = await app.inject({
      method: 'PATCH',
      url: `/api/tools/notes/${firstNote.id}`,
      payload: { tags: ['New'] },
    });
    expect(replacedTags.json().tags).toEqual(['New']);

    await app.close();

    app = await buildApp({ dbPath, logger: false });
    const persisted = await app.inject({ method: 'GET', url: '/api/tools/notes' });
    expect(persisted.json().map((note: { title: string }) => note.title)).toEqual([
      'First',
      'Third',
      'Second',
    ]);
    const persistedFirst = persisted.json().find(
      (note: { id: string }) => note.id === firstNote.id,
    );
    expect(persistedFirst).toMatchObject({ pinned: true, tags: ['New'] });

    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/tools/notes/${thirdNote.id}`,
    });
    expect(removed.statusCode).toBe(204);
    const remainingTags = app.db
      .prepare('SELECT COUNT(*) AS count FROM note_tags WHERE note_id = ?')
      .get(thirdNote.id) as { count: number };
    expect(remainingTags.count).toBe(0);

    const afterDelete = await app.inject({ method: 'GET', url: '/api/tools/notes' });
    expect(afterDelete.json().map((note: { title: string }) => note.title)).toEqual([
      'First',
      'Second',
    ]);

    await app.close();
  });

  it('exports a selected note as MD, DOCX, and PDF with the notes-title filename', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    try {
      const created = await app.inject({
        method: 'POST',
        url: '/api/tools/notes',
        payload: {
          title: 'Quarterly Plan',
          content: [
            '## Goals',
            '',
            'Ship the **release** with *care*.',
            '',
            '- First item',
            '- Second item',
          ].join('\n'),
          tags: ['Work', 'Planning'],
        },
      });
      expect(created.statusCode).toBe(201);
      const note = created.json();

      const exportRequest = (id: string, payload: { format: string }) =>
        app.inject({
          method: 'POST',
          url: `/api/tools/notes/${id}/export`,
          payload,
        });

      const badFormat = await exportRequest(note.id, { format: 'txt' });
      expect(badFormat.statusCode).toBe(400);
      expect(badFormat.json()).toMatchObject({
        message: 'Choose a valid export format: MD, DOCX, or PDF.',
      });
      const missing = await exportRequest('missing', { format: 'md' });
      expect(missing.statusCode).toBe(404);
      expect(missing.json()).toMatchObject({ message: 'Note not found.' });

      const mdResponse = await exportRequest(note.id, { format: 'md' });
      expect(mdResponse.statusCode).toBe(200);
      expect(mdResponse.headers['content-type']).toContain('text/markdown');
      expect(mdResponse.headers['content-disposition']).toContain(
        'filename="notes-Quarterly Plan.md"',
      );
      expect(mdResponse.headers['content-disposition']).toContain(
        "filename*=UTF-8''notes-Quarterly%20Plan.md",
      );
      const md = strFromU8(mdResponse.rawPayload);
      expect(md).toContain('# Quarterly Plan');
      expect(md).toContain('**Tags:** Work, Planning');
      expect(md).toContain('Ship the **release** with *care*.');

      const docxResponse = await exportRequest(note.id, { format: 'docx' });
      expect(docxResponse.statusCode).toBe(200);
      expect(docxResponse.headers['content-type']).toContain(
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      );
      expect(docxResponse.headers['content-disposition']).toContain(
        'filename="notes-Quarterly Plan.docx"',
      );
      const docxInner = unzipSync(new Uint8Array(docxResponse.rawPayload));
      const documentXml = strFromU8(docxInner['word/document.xml']!);
      const docxText = [
        ...documentXml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g),
      ]
        .map((match) => match[1])
        .join('');
      expect(docxText).toContain('Quarterly Plan');
      expect(docxText).toContain('Tags: Work, Planning');
      expect(docxText).toContain('Ship the release with care.');
      expect(docxText).toContain('First item');
      expect(docxText).not.toContain('Todos');
      expect(docxText).not.toContain('Employee Details');

      const pdfResponse = await exportRequest(note.id, { format: 'pdf' });
      expect(pdfResponse.statusCode).toBe(200);
      expect(pdfResponse.headers['content-type']).toContain('application/pdf');
      expect(pdfResponse.headers['content-disposition']).toContain(
        'filename="notes-Quarterly Plan.pdf"',
      );
      expect(
        Buffer.from(pdfResponse.rawPayload.subarray(0, 5)).toString('utf8'),
      ).toBe('%PDF-');
      const { PDFParse } = await import('pdf-parse');
      const parser = new PDFParse({ data: new Uint8Array(pdfResponse.rawPayload) });
      try {
        const result = await parser.getText();
        expect(result.text).toContain('Quarterly Plan');
        expect(result.text).toContain('Tags: Work, Planning');
        expect(result.text).toContain('Ship the release with care.');
        expect(result.text).toContain('First item');
        expect(result.text).not.toContain('Todos');
        expect(result.text).not.toContain('Employee Details');
      } finally {
        await parser.destroy().catch(() => undefined);
      }

      const unsavedNote = await app.inject({
        method: 'POST',
        url: '/api/tools/notes',
        payload: { content: 'Body only' },
      });
      const untitledResponse = await exportRequest(unsavedNote.json().id, {
        format: 'md',
      });
      expect(untitledResponse.statusCode).toBe(200);
      expect(untitledResponse.headers['content-disposition']).toContain(
        'filename="notes-Untitled Note.md"',
      );
      expect(strFromU8(untitledResponse.rawPayload)).toContain(
        '# Untitled Note',
      );
    } finally {
      await app.close();
    }
  });
});

describe('projects tool', () => {
  it('manages projects, tasks, progress, milestones, dependencies, and attachments', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    try {
      const created = await app.inject({
        method: 'POST',
        url: '/api/tools/projects',
        payload: {
          title: 'Website Launch',
          description: 'Launch the new website.',
          objectives: 'Increase signups by 20%.',
          startDate: '2027-05-01',
          dueDate: '2027-06-30',
          stakeholders: ['Alice Example', 'Bob Example', 'alice example'],
          attachments: [
            {
              name: 'brief.txt',
              mimeType: 'text/plain',
              dataBase64: Buffer.from('Project brief').toString('base64'),
            },
          ],
        },
      });
      expect(created.statusCode).toBe(201);
      const project = created.json();
      expect(project).toMatchObject({
        title: 'Website Launch',
        description: 'Launch the new website.',
        objectives: 'Increase signups by 20%.',
        startDate: '2027-05-01',
        dueDate: '2027-06-30',
        status: 'initiate',
        progress: 0,
        taskCount: 0,
        stakeholders: ['Alice Example', 'Bob Example'],
      });
      expect(project.attachments).toHaveLength(1);

      const updatedStakeholders = await app.inject({
        method: 'PATCH',
        url: `/api/tools/projects/${project.id}`,
        payload: { stakeholders: ['Carol Stakeholder'], objectives: 'Ship v2.' },
      });
      expect(updatedStakeholders.statusCode).toBe(200);
      expect(updatedStakeholders.json().stakeholders).toEqual([
        'Carol Stakeholder',
      ]);
      expect(updatedStakeholders.json().objectives).toBe('Ship v2.');

      const invalidProjectDates = await app.inject({
        method: 'PATCH',
        url: `/api/tools/projects/${project.id}`,
        payload: { startDate: '2027-07-01' },
      });
      expect(invalidProjectDates.statusCode).toBe(400);

      const listed = await app.inject({
        method: 'GET',
        url: '/api/tools/projects',
      });
      expect(listed.statusCode).toBe(200);
      expect(listed.json()).toHaveLength(1);
      expect(listed.json()[0]).toMatchObject({
        id: project.id,
        progress: 0,
        taskCount: 0,
      });

      const attachmentResponse = await app.inject({
        method: 'GET',
        url: `/api/tools/projects/${project.id}/attachments/${project.attachments[0].id}`,
      });
      expect(attachmentResponse.statusCode).toBe(200);
      expect(attachmentResponse.body).toBe('Project brief');

      const taskOneResponse = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/tasks`,
        payload: {
          title: 'Design',
          category: 'Phase 1',
          status: 'ongoing',
          startDate: '2027-06-01',
          dueDate: '2027-06-10',
          notes: 'Design pages',
          progress: 50,
        },
      });
      expect(taskOneResponse.statusCode).toBe(201);
      const taskOne = taskOneResponse.json();
      expect(taskOne.status).toBe('ongoing');
      let detail = await app.inject({
        method: 'GET',
        url: `/api/tools/projects/${project.id}`,
      });
      expect(detail.json()).toMatchObject({
        status: 'in_progress',
        progress: 50,
        taskCount: 1,
      });

      const onHold = await app.inject({
        method: 'PATCH',
        url: `/api/tools/projects/${project.id}`,
        payload: { onHold: true },
      });
      expect(onHold.json()).toMatchObject({ status: 'on_hold' });

      const taskTwoResponse = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/tasks`,
        payload: {
          title: 'Build',
          category: 'Phase 2',
          startDate: '2027-06-11',
          dueDate: '2027-06-20',
          progress: 100,
          dependsOnIds: [taskOne.id],
        },
      });
      expect(taskTwoResponse.statusCode).toBe(201);
      const taskTwo = taskTwoResponse.json();
      expect(taskTwo.status).toBe('open');
      expect(taskTwo.dependsOnIds).toEqual([taskOne.id]);

      const pendingTask = await app.inject({
        method: 'PATCH',
        url: `/api/tools/projects/${project.id}/tasks/${taskTwo.id}`,
        payload: { status: 'pending' },
      });
      expect(pendingTask.statusCode).toBe(200);
      expect(pendingTask.json().status).toBe('pending');
      detail = await app.inject({
        method: 'GET',
        url: `/api/tools/projects/${project.id}`,
      });
      expect(detail.json()).toMatchObject({
        status: 'in_progress',
        progress: 75,
        taskCount: 2,
      });

      const cycle = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/tasks/${taskOne.id}/dependencies`,
        payload: { dependsOnTaskId: taskTwo.id },
      });
      expect(cycle.statusCode).toBe(400);
      expect(cycle.json()).toMatchObject({
        message: 'Dependencies cannot form a cycle between tasks.',
      });

      const selfDependency = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/tasks/${taskOne.id}/dependencies`,
        payload: { dependsOnTaskId: taskOne.id },
      });
      expect(selfDependency.statusCode).toBe(400);

      const milestoneTask = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/tasks`,
        payload: {
          title: 'Launch day',
          startDate: '2027-07-01',
          dueDate: '2027-06-30',
          progress: 100,
          isMilestone: true,
        },
      });
      expect(milestoneTask.statusCode).toBe(201);
      expect(milestoneTask.json()).toMatchObject({
        startDate: '2027-06-30',
        dueDate: '2027-06-30',
        isMilestone: true,
      });

      const projectMilestone = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/milestones`,
        payload: { title: 'Approval', date: '2027-06-15' },
      });
      expect(projectMilestone.statusCode).toBe(201);

      const updatedMilestone = await app.inject({
        method: 'PATCH',
        url: `/api/tools/projects/${project.id}/milestones/${projectMilestone.json().id}`,
        payload: { date: '2027-06-16' },
      });
      expect(updatedMilestone.json()).toMatchObject({ date: '2027-06-16' });

      const taskAttachment = await app.inject({
        method: 'PATCH',
        url: `/api/tools/projects/${project.id}/tasks/${taskOne.id}`,
        payload: {
          attachments: [
            {
              name: 'design.txt',
              mimeType: 'text/plain',
              dataBase64: Buffer.from('Design notes').toString('base64'),
            },
          ],
        },
      });
      expect(taskAttachment.statusCode).toBe(200);
      const attachmentId = taskAttachment.json().attachments[0].id as string;
      const taskAttachmentDownload = await app.inject({
        method: 'GET',
        url: `/api/tools/projects/${project.id}/tasks/${taskOne.id}/attachments/${attachmentId}`,
      });
      expect(taskAttachmentDownload.body).toBe('Design notes');

      const invalidProgress = await app.inject({
        method: 'PATCH',
        url: `/api/tools/projects/${project.id}/tasks/${taskOne.id}`,
        payload: { progress: 101 },
      });
      expect(invalidProgress.statusCode).toBe(400);

      const invalidDates = await app.inject({
        method: 'PATCH',
        url: `/api/tools/projects/${project.id}/tasks/${taskOne.id}`,
        payload: { startDate: '2027-06-20', dueDate: '2027-06-10' },
      });
      expect(invalidDates.statusCode).toBe(400);

      const removedDependency = await app.inject({
        method: 'DELETE',
        url: `/api/tools/projects/${project.id}/tasks/${taskTwo.id}/dependencies/${taskOne.id}`,
      });
      expect(removedDependency.statusCode).toBe(204);

      const completed = await app.inject({
        method: 'PATCH',
        url: `/api/tools/projects/${project.id}/tasks/${taskOne.id}`,
        payload: { progress: 100 },
      });
      expect(completed.statusCode).toBe(200);
      detail = await app.inject({
        method: 'GET',
        url: `/api/tools/projects/${project.id}`,
      });
      expect(detail.json()).toMatchObject({
        status: 'completed',
        progress: 100,
      });

      const noteResponse = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/notes`,
        payload: { date: '2026-05-10', text: 'Kicked off the project.' },
      });
      expect(noteResponse.statusCode).toBe(201);
      const note = noteResponse.json();
      expect(note).toMatchObject({
        projectId: project.id,
        date: '2026-05-10',
        text: 'Kicked off the project.',
      });

      const invalidNote = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/notes`,
        payload: { date: '2026-05-10', text: '   ' },
      });
      expect(invalidNote.statusCode).toBe(400);

      const futureNote = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/notes`,
        payload: { date: '2999-01-01', text: 'Future note.' },
      });
      expect(futureNote.statusCode).toBe(400);
      expect(futureNote.json()).toMatchObject({
        message: 'Note date cannot be in the future.',
      });

      const updatedNote = await app.inject({
        method: 'PATCH',
        url: `/api/tools/projects/${project.id}/notes/${note.id}`,
        payload: { date: '2026-05-11', text: 'Updated note text.' },
      });
      expect(updatedNote.statusCode).toBe(200);
      expect(updatedNote.json()).toMatchObject({
        date: '2026-05-10',
        text: 'Updated note text.',
      });

      detail = await app.inject({
        method: 'GET',
        url: `/api/tools/projects/${project.id}`,
      });
      expect(detail.json().notes).toHaveLength(1);
      expect(detail.json().notes[0]).toMatchObject({
        id: note.id,
        date: '2026-05-10',
        text: 'Updated note text.',
      });

      const deletedNote = await app.inject({
        method: 'DELETE',
        url: `/api/tools/projects/${project.id}/notes/${note.id}`,
      });
      expect(deletedNote.statusCode).toBe(204);

      const secondNote = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/notes`,
        payload: { date: '2026-05-12', text: 'Cascade check.' },
      });
      expect(secondNote.statusCode).toBe(201);

      const archived = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/archive`,
      });
      expect(archived.statusCode).toBe(200);
      expect(archived.json().archived).toBe(true);
      expect(archived.json().archivedAt).toBeTruthy();

      const unarchived = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/unarchive`,
      });
      expect(unarchived.statusCode).toBe(200);
      expect(unarchived.json()).toMatchObject({
        archived: false,
        archivedAt: null,
      });

      const deleted = await app.inject({
        method: 'DELETE',
        url: `/api/tools/projects/${project.id}`,
      });
      expect(deleted.statusCode).toBe(204);
      const counts = app.db
        .prepare(
          `SELECT
             (SELECT COUNT(*) FROM project_tasks WHERE project_id = ?) AS tasks,
             (SELECT COUNT(*) FROM project_milestones WHERE project_id = ?) AS milestones,
             (SELECT COUNT(*) FROM project_attachments WHERE project_id = ?) AS attachments,
             (SELECT COUNT(*) FROM project_stakeholders WHERE project_id = ?) AS stakeholders,
             (SELECT COUNT(*) FROM project_notes WHERE project_id = ?) AS notes`,
        )
        .get(project.id, project.id, project.id, project.id, project.id) as {
        tasks: number;
        milestones: number;
        attachments: number;
        stakeholders: number;
        notes: number;
      };
      expect(counts).toEqual({
        tasks: 0,
        milestones: 0,
        attachments: 0,
        stakeholders: 0,
        notes: 0,
      });
    } finally {
      await app.close();
    }
  });
  it('manages project Ask threads with validation, archived access, and cascade delete', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    try {
      const projectResponse = await app.inject({
        method: 'POST',
        url: '/api/tools/projects',
        payload: {
          title: 'Ask Thread Project',
          startDate: '2027-05-01',
          dueDate: '2027-06-30',
        },
      });
      expect(projectResponse.statusCode).toBe(201);
      const project = projectResponse.json();

      const missingProject = await app.inject({
        method: 'GET',
        url: '/api/tools/projects/missing/ask/threads',
      });
      expect(missingProject.statusCode).toBe(404);

      const initial = await app.inject({
        method: 'GET',
        url: `/api/tools/projects/${project.id}/ask/threads`,
      });
      expect(initial.statusCode).toBe(200);
      expect(initial.json()).toEqual([]);

      const badTitle = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/ask/threads`,
        payload: { title: 'x'.repeat(121) },
      });
      expect(badTitle.statusCode).toBe(400);

      const created = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/ask/threads`,
        payload: { title: 'Planning questions' },
      });
      expect(created.statusCode).toBe(201);
      const thread = created.json();
      expect(thread).toMatchObject({
        projectId: project.id,
        title: 'Planning questions',
        messageCount: 0,
        messages: [],
      });

      const defaultThread = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/ask/threads`,
        payload: {},
      });
      expect(defaultThread.statusCode).toBe(201);
      expect(defaultThread.json().title).toBe('New Chat');

      const archive = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/archive`,
      });
      expect(archive.statusCode).toBe(200);

      const archivedThread = await app.inject({
        method: 'GET',
        url: `/api/tools/projects/${project.id}/ask/threads/${thread.id}`,
      });
      expect(archivedThread.statusCode).toBe(200);
      expect(archivedThread.json().title).toBe('Planning questions');

      const deleted = await app.inject({
        method: 'DELETE',
        url: `/api/tools/projects/${project.id}/ask/threads/${thread.id}`,
      });
      expect(deleted.statusCode).toBe(204);

      const missingThread = await app.inject({
        method: 'GET',
        url: `/api/tools/projects/${project.id}/ask/threads/${thread.id}`,
      });
      expect(missingThread.statusCode).toBe(404);

      const deleteProject = await app.inject({
        method: 'DELETE',
        url: `/api/tools/projects/${project.id}`,
      });
      expect(deleteProject.statusCode).toBe(204);

      const threadCount = app.db
        .prepare('SELECT COUNT(*) AS count FROM project_ask_threads WHERE project_id = ?')
        .get(project.id) as { count: number };
      expect(threadCount.count).toBe(0);
      const messageCount = app.db
        .prepare('SELECT COUNT(*) AS count FROM project_ask_messages')
        .get() as { count: number };
      expect(messageCount.count).toBe(0);
    } finally {
      await app.close();
    }
  });

  it('requires chat and embeddings configuration before project Ask can answer', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    try {
      const projectResponse = await app.inject({
        method: 'POST',
        url: '/api/tools/projects',
        payload: {
          title: 'Config Project',
          startDate: '2027-05-01',
          dueDate: '2027-06-30',
        },
      });
      const project = projectResponse.json();
      const thread = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/ask/threads`,
        payload: {},
      });
      const threadId = thread.json().id as string;

      const missingChat = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/ask/threads/${threadId}/messages`,
        payload: { message: 'What is the status?' },
      });
      expect(missingChat.statusCode).toBe(400);
      expect(missingChat.json().message).toContain('DeepSeek is not configured');

      const deepseek = await app.inject({
        method: 'PUT',
        url: '/api/ai/deepseek/settings',
        payload: {
          baseUrl: 'https://api.deepseek.com',
          apiKey: 'test-key',
          model: 'deepseek-chat',
        },
      });
      expect(deepseek.statusCode).toBe(200);

      const missingEmbeddings = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/ask/threads/${threadId}/messages`,
        payload: { message: 'What is the status?' },
      });
      expect(missingEmbeddings.statusCode).toBe(400);
      expect(missingEmbeddings.json().message).toContain(
        'Embeddings provider is not configured',
      );

      const embeddings = await app.inject({
        method: 'PUT',
        url: '/api/ai/settings',
        payload: {
          baseUrl: 'http://mock.local/v1',
          apiKey: 'embed-key',
          embeddingModel: 'model-a',
        },
      });
      expect(embeddings.statusCode).toBe(200);

      app.db
        .prepare('DELETE FROM project_chunks WHERE project_id = ?')
        .run(project.id);
      const missingChunks = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/ask/threads/${threadId}/messages`,
        payload: { message: 'What is the status?' },
      });
      expect(missingChunks.statusCode).toBe(400);
      expect(missingChunks.json().message).toContain(
        'No embedded project data is available',
      );

      const emptyQuestion = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/ask/threads/${threadId}/messages`,
        payload: { message: '   ' },
      });
      expect(emptyQuestion.statusCode).toBe(400);
    } finally {
      await app.close();
    }
  });

  it('indexes project data and streams grounded project-scoped Ask answers with typed sources', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });
    const originalFetch = globalThis.fetch;
    const captured: {
      url: string;
      body: Record<string, unknown>;
      authorization: string | null;
    }[] = [];

    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      const body = init?.body
        ? (JSON.parse(String(init.body)) as Record<string, unknown>)
        : {};
      const headers = new Headers(init?.headers);
      captured.push({
        url,
        body,
        authorization: headers.get('Authorization'),
      });

      if (url.endsWith('/embeddings')) {
        const inputs = Array.isArray(body.input)
          ? body.input.map((value) => String(value))
          : [String(body.input ?? '')];
        const data = inputs.map((text, index) => {
          const lower = text.toLowerCase();
          const embedding = lower.includes('zephyr') ? [1, 0] : [0, 1];
          return { index, embedding };
        });
        return new Response(JSON.stringify({ data }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url.endsWith('/chat/completions')) {
        if (body.stream === true) {
          const sse = [
            'data: {"choices":[{"delta":{"content":"Based only on "}}]}\n\n',
            'data: {"choices":[{"delta":{"content":"project data, zephyr is on track."}}]}\n\n',
            'data: [DONE]\n\n',
          ].join('');
          return new Response(sse, {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' },
          });
        }
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  content:
                    '["What are the open zephyr tasks?","Summarize zephyr notes","When is the zephyr milestone?"]',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      throw new Error(`Unexpected fetch URL: ${url}`);
    }) as typeof fetch;

    try {
      const embeddings = await app.inject({
        method: 'PUT',
        url: '/api/ai/settings',
        payload: {
          baseUrl: 'http://mock.local/v1',
          apiKey: 'embed-secret',
          embeddingModel: 'model-a',
          aiModel: 'chat-model-x',
        },
      });
      expect(embeddings.statusCode).toBe(200);

      const deepseek = await app.inject({
        method: 'PUT',
        url: '/api/ai/deepseek/settings',
        payload: {
          baseUrl: 'https://deepseek.mock/v1',
          apiKey: 'deepseek-secret',
          model: 'deepseek-chat',
        },
      });
      expect(deepseek.statusCode).toBe(200);

      const projectResponse = await app.inject({
        method: 'POST',
        url: '/api/tools/projects',
        payload: {
          title: 'Zephyr Launch',
          description: 'Launch the zephyr website.',
          objectives: 'Expand zephyr reach by 40%.',
          startDate: '2027-05-01',
          dueDate: '2027-06-30',
          stakeholders: ['Zephyr Owner'],
          attachments: [
            {
              name: 'zephyr-brief.txt',
              mimeType: 'text/plain',
              dataBase64: Buffer.from('Zephyr attachment brief content.').toString('base64'),
            },
          ],
        },
      });
      expect(projectResponse.statusCode).toBe(201);
      const project = projectResponse.json();

      const otherProjectResponse = await app.inject({
        method: 'POST',
        url: '/api/tools/projects',
        payload: {
          title: 'OTHER_PROJECT_SECRET_THETA',
          description: 'CONFIDENTIAL_OTHER_PROJECT_DATA',
          startDate: '2027-05-01',
          dueDate: '2027-06-30',
        },
      });
      expect(otherProjectResponse.statusCode).toBe(201);

      const taskResponse = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/tasks`,
        payload: {
          title: 'Zephyr rollout task',
          category: 'Launch',
          status: 'ongoing',
          startDate: '2027-05-02',
          dueDate: '2027-05-20',
          progress: 40,
          notes: 'Zephyr task notes with rollout details.',
          attachments: [
            {
              name: 'task-plan.txt',
              mimeType: 'text/plain',
              dataBase64: Buffer.from('Zephyr task attachment plan.').toString('base64'),
            },
          ],
        },
      });
      expect(taskResponse.statusCode).toBe(201);

      const milestoneResponse = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/milestones`,
        payload: { title: 'Zephyr Milestone', date: '2027-06-01' },
      });
      expect(milestoneResponse.statusCode).toBe(201);

      const noteResponse = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/notes`,
        payload: { date: '2026-12-31', text: 'Zephyr note content with decisions.' },
      });
      expect(noteResponse.statusCode).toBe(201);

      const archive = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/archive`,
      });
      expect(archive.statusCode).toBe(200);

      await waitFor(() => {
        const rows = app.db
          .prepare('SELECT COUNT(*) AS count FROM project_chunks WHERE project_id = ?')
          .get(project.id) as { count: number };
        const otherRows = app.db
          .prepare('SELECT COUNT(*) AS count FROM project_chunks WHERE project_id = ?')
          .get(otherProjectResponse.json().id) as { count: number };
        return rows.count >= 5 && otherRows.count >= 1;
      });

      const thread = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/ask/threads`,
        payload: {},
      });
      const threadId = thread.json().id as string;
      const question = 'What does the zephyr project say about reach and rollout?';

      const streamed = await app.inject({
        method: 'POST',
        url: `/api/tools/projects/${project.id}/ask/threads/${threadId}/messages`,
        payload: { message: question },
      });
      expect(streamed.statusCode).toBe(200);
      expect(streamed.headers['content-type']).toContain('text/event-stream');

      const events = streamed.body
        .split('\n\n')
        .map((block) => block.trim())
        .filter((block) => block.startsWith('data:'))
        .map(
          (block) =>
            JSON.parse(block.slice(5).trim()) as {
              type: string;
              [key: string]: unknown;
            },
        );
      const types = events.map((event) => event.type);
      expect(types).toEqual(
        expect.arrayContaining([
          'steps',
          'sources',
          'delta',
          'suggestions',
          'done',
        ]),
      );
      const deltas = events
        .filter((event) => event.type === 'delta')
        .map((event) => String(event.delta ?? ''))
        .join('');
      expect(deltas).toBe('Based only on project data, zephyr is on track.');
      const doneEvent = events.find((event) => event.type === 'done');
      const assistantMessage = doneEvent?.message as {
        content: string;
        steps: { key: string; status: string }[];
        sources: { id: string; kind: string; title: string; subtitle: string }[];
        suggestions: string[];
      };
      expect(assistantMessage.content).toBe(
        'Based only on project data, zephyr is on track.',
      );
      const kinds = new Set(assistantMessage.sources.map((source) => source.kind));
      expect(kinds.has('project')).toBe(true);
      expect(kinds.has('task')).toBe(true);
      expect(kinds.has('milestone')).toBe(true);
      expect(kinds.has('note')).toBe(true);
      expect(kinds.has('attachment')).toBe(true);
      expect(
        assistantMessage.sources.some(
          (source) =>
            source.kind === 'milestone' &&
            source.title === 'Zephyr Milestone' &&
            source.subtitle.includes('01/06/2027'),
        ),
      ).toBe(true);
      expect(
        assistantMessage.sources.some(
          (source) =>
            source.kind === 'note' &&
            source.subtitle.includes('31/12/2026'),
        ),
      ).toBe(true);
      expect(
        assistantMessage.sources.some(
          (source) =>
            source.kind === 'attachment' &&
            source.title === 'zephyr-brief.txt' &&
            source.subtitle === 'Project attachment',
        ),
      ).toBe(true);
      expect(
        assistantMessage.sources.some(
          (source) =>
            source.kind === 'attachment' &&
            source.title === 'task-plan.txt' &&
            source.subtitle.includes('Zephyr rollout task'),
        ),
      ).toBe(true);
      expect(assistantMessage.suggestions).toEqual([
        'What are the open zephyr tasks?',
        'Summarize zephyr notes',
        'When is the zephyr milestone?',
      ]);
      expect(assistantMessage.steps.every((step) => step.status === 'done')).toBe(
        true,
      );

      const streamRequest = captured.find(
        (item) =>
          item.url.endsWith('/chat/completions') && item.body.stream === true,
      );
      expect(streamRequest).toBeDefined();
      expect(streamRequest?.url).toBe(
        'https://deepseek.mock/v1/chat/completions',
      );
      expect(streamRequest?.authorization).toBe('Bearer deepseek-secret');
      const messages = streamRequest?.body.messages as {
        role: string;
        content: string;
      }[];
      const systemPrompt = messages.find(
        (message) => message.role === 'system',
      )?.content;
      expect(systemPrompt).toContain('Do not use outside knowledge');
      expect(systemPrompt).toContain(
        "I'm not sure based on this project's details and data.",
      );
      expect(systemPrompt).toContain('PROJECT DETAILS:');
      expect(systemPrompt).toContain('Title: Zephyr Launch');
      expect(systemPrompt).toContain('Project Objectives: Expand zephyr reach by 40%.');
      expect(systemPrompt).toContain('Archived: Yes');
      expect(systemPrompt).toContain('Zephyr rollout task');
      expect(systemPrompt).toContain('Zephyr Milestone');
      expect(systemPrompt).toContain('Zephyr note content');
      expect(systemPrompt).not.toContain('OTHER_PROJECT_SECRET_THETA');
      expect(systemPrompt).not.toContain('CONFIDENTIAL_OTHER_PROJECT_DATA');
      expect(messages[messages.length - 1]).toEqual({
        role: 'user',
        content: question,
      });

      const threadAfter = await app.inject({
        method: 'GET',
        url: `/api/tools/projects/${project.id}/ask/threads/${threadId}`,
      });
      expect(threadAfter.statusCode).toBe(200);
      expect(threadAfter.json()).toMatchObject({
        title: question,
        messageCount: 2,
      });

      const reembed = await app.inject({
        method: 'POST',
        url: '/api/ai/reembed',
      });
      expect(reembed.statusCode).toBe(200);
      expect(reembed.json()).toEqual({ queued: 0, queuedProjects: 2 });

      await waitFor(() => {
        const row = captured.find(
          (item) =>
            item.url.endsWith('/embeddings') &&
            JSON.stringify(item.body).includes('OTHER_PROJECT_SECRET_THETA'),
        );
        return row !== undefined;
      });
    } finally {
      globalThis.fetch = originalFetch;
      await app.close();
    }
  });
});

describe('ems tool', () => {
  async function createDepartment(
    app: Awaited<ReturnType<typeof buildApp>>,
    name: string,
  ): Promise<{ id: string; name: string; teams: { id: string; name: string }[] }> {
    const response = await app.inject({
      method: 'POST',
      url: '/api/tools/ems/departments',
      payload: { name },
    });
    expect(response.statusCode).toBe(201);
    return response.json();
  }

  async function createTeam(
    app: Awaited<ReturnType<typeof buildApp>>,
    departmentId: string,
    name: string,
  ): Promise<{ id: string; departmentId: string; name: string }> {
    const response = await app.inject({
      method: 'POST',
      url: `/api/tools/ems/departments/${departmentId}/teams`,
      payload: { name },
    });
    expect(response.statusCode).toBe(201);
    return response.json();
  }

  it('manages departments and teams with uniqueness and delete constraints', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    const empty = await app.inject({ method: 'GET', url: '/api/tools/ems/departments' });
    expect(empty.statusCode).toBe(200);
    expect(empty.json()).toEqual([]);

    const department = await createDepartment(app, ' Engineering ');
    expect(department.name).toBe('Engineering');
    expect(department.teams).toEqual([]);

    const duplicateDepartment = await app.inject({
      method: 'POST',
      url: '/api/tools/ems/departments',
      payload: { name: 'engineering' },
    });
    expect(duplicateDepartment.statusCode).toBe(409);
    expect(duplicateDepartment.json()).toMatchObject({ message: 'Department already exists.' });

    const missingDepartmentName = await app.inject({
      method: 'POST',
      url: '/api/tools/ems/departments',
      payload: { name: '   ' },
    });
    expect(missingDepartmentName.statusCode).toBe(400);
    expect(missingDepartmentName.json()).toMatchObject({ message: 'Department name is required.' });

    const team = await createTeam(app, department.id, ' Platform ');
    expect(team).toMatchObject({ departmentId: department.id, name: 'Platform' });

    const duplicateTeam = await app.inject({
      method: 'POST',
      url: `/api/tools/ems/departments/${department.id}/teams`,
      payload: { name: 'platform' },
    });
    expect(duplicateTeam.statusCode).toBe(409);
    expect(duplicateTeam.json()).toMatchObject({
      message: 'Team already exists in this department.',
    });

    const missingTeamName = await app.inject({
      method: 'POST',
      url: `/api/tools/ems/departments/${department.id}/teams`,
      payload: {},
    });
    expect(missingTeamName.statusCode).toBe(400);
    expect(missingTeamName.json()).toMatchObject({ message: 'Team name is required.' });

    const missingDepartment = await app.inject({
      method: 'POST',
      url: '/api/tools/ems/departments/missing/teams',
      payload: { name: 'Team' },
    });
    expect(missingDepartment.statusCode).toBe(404);
    expect(missingDepartment.json()).toMatchObject({ message: 'Department not found.' });

    const renamedDepartment = await app.inject({
      method: 'PATCH',
      url: `/api/tools/ems/departments/${department.id}`,
      payload: { name: 'Product' },
    });
    expect(renamedDepartment.statusCode).toBe(200);
    expect(renamedDepartment.json()).toMatchObject({ name: 'Product' });
    expect(renamedDepartment.json().teams[0]).toMatchObject({ name: 'Platform' });

    const renamedTeam = await app.inject({
      method: 'PATCH',
      url: `/api/tools/ems/teams/${team.id}`,
      payload: { name: 'Platform Core' },
    });
    expect(renamedTeam.statusCode).toBe(200);
    expect(renamedTeam.json()).toMatchObject({ name: 'Platform Core' });

    const blockedDepartmentDelete = await app.inject({
      method: 'DELETE',
      url: `/api/tools/ems/departments/${department.id}`,
    });
    expect(blockedDepartmentDelete.statusCode).toBe(409);
    expect(blockedDepartmentDelete.json()).toMatchObject({
      message: 'Cannot delete this department while it has teams or employees.',
    });

    const removedTeam = await app.inject({
      method: 'DELETE',
      url: `/api/tools/ems/teams/${team.id}`,
    });
    expect(removedTeam.statusCode).toBe(204);

    const removedDepartment = await app.inject({
      method: 'DELETE',
      url: `/api/tools/ems/departments/${department.id}`,
    });
    expect(removedDepartment.statusCode).toBe(204);

    const after = await app.inject({ method: 'GET', url: '/api/tools/ems/departments' });
    expect(after.json()).toEqual([]);

    const missingPatch = await app.inject({
      method: 'PATCH',
      url: '/api/tools/ems/departments/missing',
      payload: { name: 'Nope' },
    });
    expect(missingPatch.statusCode).toBe(404);

    const missingTeamPatch = await app.inject({
      method: 'PATCH',
      url: '/api/tools/ems/teams/missing',
      payload: { name: 'Nope' },
    });
    expect(missingTeamPatch.statusCode).toBe(404);

    await app.close();
  });

  it('creates, edits, archives, restores, and deletes employees with validation', async () => {
    const dir = makeTempDir();
    const dbPath = join(dir, 'test.db');
    let app = await buildApp({ dbPath, logger: false });

    const engineering = await createDepartment(app, 'Engineering');
    const platform = await createTeam(app, engineering.id, 'Platform');
    const sales = await createDepartment(app, 'Sales');
    const field = await createTeam(app, sales.id, 'Field');

    const minimal = await app.inject({
      method: 'POST',
      url: '/api/tools/ems/employees',
      payload: {
        fullLegalName: ' Alice Smith ',
        employeeId: ' EMP-001 ',
        email: 'alice@example.com',
        departmentId: engineering.id,
        dateJoined: '01/09/2024',
      },
    });
    expect(minimal.statusCode).toBe(201);
    const alice = minimal.json();
    expect(alice).toMatchObject({
      fullLegalName: 'Alice Smith',
      alsoKnownAs: null,
      employeeId: 'EMP-001',
      email: 'alice@example.com',
      departmentId: engineering.id,
      departmentName: 'Engineering',
      teamId: null,
      teamName: null,
      birthDate: null,
      dateJoined: '2024-09-01',
      status: 'hired',
      archived: false,
      archivedAt: null,
    });

    const full = await app.inject({
      method: 'POST',
      url: '/api/tools/ems/employees',
      payload: {
        fullLegalName: 'Bob Jones',
        alsoKnownAs: 'Bobby',
        employeeId: 'EMP-002',
        email: 'bob@example.com',
        departmentId: engineering.id,
        teamId: platform.id,
        birthDate: '29/02',
        dateJoined: '15/03/2023',
        status: 'terminated',
      },
    });
    expect(full.statusCode).toBe(201);
    const bob = full.json();
    expect(bob).toMatchObject({
      alsoKnownAs: 'Bobby',
      teamId: platform.id,
      teamName: 'Platform',
      birthDate: '29/02',
      dateJoined: '2023-03-15',
      status: 'terminated',
      archived: true,
    });
    expect(bob.archivedAt).toBeTruthy();

    const duplicateActive = await app.inject({
      method: 'POST',
      url: '/api/tools/ems/employees',
      payload: {
        fullLegalName: 'Another Alice',
        employeeId: ' emp-001 ',
        email: 'alice2@example.com',
        departmentId: engineering.id,
        dateJoined: '01/09/2024',
      },
    });
    expect(duplicateActive.statusCode).toBe(409);
    expect(duplicateActive.json()).toMatchObject({ message: 'Employee ID already exists.' });

    const duplicateArchived = await app.inject({
      method: 'POST',
      url: '/api/tools/ems/employees',
      payload: {
        fullLegalName: 'Another Bob',
        employeeId: 'emp-002',
        email: 'bob2@example.com',
        departmentId: engineering.id,
        dateJoined: '01/09/2024',
      },
    });
    expect(duplicateArchived.statusCode).toBe(409);

    const sharedEmail = await app.inject({
      method: 'POST',
      url: '/api/tools/ems/employees',
      payload: {
        fullLegalName: 'Carol White',
        employeeId: 'EMP-003',
        email: 'alice@example.com',
        departmentId: sales.id,
        teamId: field.id,
        dateJoined: '02/02/2024',
      },
    });
    expect(sharedEmail.statusCode).toBe(201);
    const carol = sharedEmail.json();

    const basePayload = {
      fullLegalName: 'Test Person',
      employeeId: 'EMP-900',
      email: 'test@example.com',
      departmentId: engineering.id,
      dateJoined: '01/01/2025',
    };
    const invalidCases: { payload: Record<string, unknown>; message: string }[] = [
      { payload: { ...basePayload, fullLegalName: '   ' }, message: 'Full legal name is required.' },
      {
        payload: { ...basePayload, fullLegalName: 'x'.repeat(201) },
        message: 'Full legal name must be 200 characters or fewer.',
      },
      { payload: { ...basePayload, alsoKnownAs: 'x'.repeat(201) }, message: 'Also known as must be 200 characters or fewer.' },
      { payload: { ...basePayload, employeeId: '' }, message: 'Employee ID is required.' },
      {
        payload: { ...basePayload, employeeId: 'x'.repeat(65) },
        message: 'Employee ID must be 64 characters or fewer.',
      },
      { payload: { ...basePayload, email: 'not-an-email' }, message: 'Enter a valid email address.' },
      { payload: { ...basePayload, email: '' }, message: 'Email address is required.' },
      { payload: { ...basePayload, departmentId: '' }, message: 'Department is required.' },
      { payload: { ...basePayload, departmentId: 'missing' }, message: 'Select a valid department.' },
      {
        payload: { ...basePayload, teamId: 'missing' },
        message: 'Select a valid team.',
      },
      {
        payload: { ...basePayload, teamId: field.id },
        message: 'Selected team does not belong to the selected department.',
      },
      { payload: { ...basePayload, birthDate: '31/04' }, message: 'Birth date must be a valid DD/MM date.' },
      { payload: { ...basePayload, birthDate: '29/13' }, message: 'Birth date must be a valid DD/MM date.' },
      { payload: { ...basePayload, dateJoined: '' }, message: 'Date joined is required.' },
      {
        payload: { ...basePayload, dateJoined: '2024-09-01' },
        message: 'Date joined must be a valid DD/MM/YYYY date.',
      },
      {
        payload: { ...basePayload, dateJoined: '30/02/2024' },
        message: 'Date joined must be a valid DD/MM/YYYY date.',
      },
      {
        payload: { ...basePayload, status: 'retired' },
        message: 'Status must be Hired, Probation, PIP, or Terminated.',
      },
    ];
    for (const { payload, message } of invalidCases) {
      const response = await app.inject({
        method: 'POST',
        url: '/api/tools/ems/employees',
        payload,
      });
      expect(response.statusCode).toBe(400);
      expect(response.json()).toMatchObject({ message });
    }

    const probation = await app.inject({
      method: 'POST',
      url: '/api/tools/ems/employees',
      payload: { ...basePayload, employeeId: 'EMP-005', status: 'probation' },
    });
    expect(probation.statusCode).toBe(201);
    expect(probation.json()).toMatchObject({
      status: 'probation',
      archived: false,
      archivedAt: null,
    });

    const pip = await app.inject({
      method: 'POST',
      url: '/api/tools/ems/employees',
      payload: { ...basePayload, employeeId: 'EMP-007', status: 'pip' },
    });
    expect(pip.statusCode).toBe(201);
    expect(pip.json()).toMatchObject({
      status: 'pip',
      archived: false,
      archivedAt: null,
    });

    const edited = await app.inject({
      method: 'PATCH',
      url: `/api/tools/ems/employees/${alice.id}`,
      payload: {
        alsoKnownAs: 'Ali',
        teamId: platform.id,
        birthDate: '1/5',
        status: 'terminated',
      },
    });
    expect(edited.statusCode).toBe(200);
    expect(edited.json()).toMatchObject({
      alsoKnownAs: 'Ali',
      teamId: platform.id,
      teamName: 'Platform',
      birthDate: '01/05',
      status: 'terminated',
      archived: true,
    });
    expect(edited.json().archivedAt).toBeTruthy();

    const rehired = await app.inject({
      method: 'PATCH',
      url: `/api/tools/ems/employees/${alice.id}`,
      payload: { status: 'hired' },
    });
    expect(rehired.statusCode).toBe(200);
    expect(rehired.json()).toMatchObject({ status: 'hired', archived: false, archivedAt: null });

    const archived = await app.inject({
      method: 'POST',
      url: `/api/tools/ems/employees/${alice.id}/archive`,
    });
    expect(archived.statusCode).toBe(200);
    expect(archived.json()).toMatchObject({ archived: true });
    expect(archived.json().archivedAt).toBeTruthy();

    const editedWhileArchived = await app.inject({
      method: 'PATCH',
      url: `/api/tools/ems/employees/${alice.id}`,
      payload: { fullLegalName: 'Alice Renamed', status: 'hired' },
    });
    expect(editedWhileArchived.statusCode).toBe(200);
    expect(editedWhileArchived.json()).toMatchObject({
      fullLegalName: 'Alice Renamed',
      status: 'hired',
      archived: true,
    });

    const restored = await app.inject({
      method: 'POST',
      url: `/api/tools/ems/employees/${alice.id}/restore`,
    });
    expect(restored.statusCode).toBe(200);
    expect(restored.json()).toMatchObject({ status: 'hired', archived: false, archivedAt: null });

    const terminatedAgain = await app.inject({
      method: 'POST',
      url: '/api/tools/ems/employees',
      payload: { ...basePayload, employeeId: 'EMP-004', status: 'terminated' },
    });
    expect(terminatedAgain.statusCode).toBe(201);
    expect(terminatedAgain.json()).toMatchObject({ status: 'terminated', archived: true });
    const restoredTerminated = await app.inject({
      method: 'POST',
      url: `/api/tools/ems/employees/${terminatedAgain.json().id}/restore`,
    });
    expect(restoredTerminated.statusCode).toBe(200);
    expect(restoredTerminated.json()).toMatchObject({
      status: 'hired',
      archived: false,
      archivedAt: null,
    });

    const terminatedForProbation = await app.inject({
      method: 'POST',
      url: '/api/tools/ems/employees',
      payload: { ...basePayload, employeeId: 'EMP-006', status: 'terminated' },
    });
    expect(terminatedForProbation.statusCode).toBe(201);
    expect(terminatedForProbation.json()).toMatchObject({
      status: 'terminated',
      archived: true,
    });
    const movedToProbation = await app.inject({
      method: 'PATCH',
      url: `/api/tools/ems/employees/${terminatedForProbation.json().id}`,
      payload: { status: 'probation' },
    });
    expect(movedToProbation.statusCode).toBe(200);
    expect(movedToProbation.json()).toMatchObject({
      status: 'probation',
      archived: false,
      archivedAt: null,
    });

    const terminatedForPip = await app.inject({
      method: 'POST',
      url: '/api/tools/ems/employees',
      payload: { ...basePayload, employeeId: 'EMP-008', status: 'terminated' },
    });
    expect(terminatedForPip.statusCode).toBe(201);
    expect(terminatedForPip.json()).toMatchObject({
      status: 'terminated',
      archived: true,
    });
    const movedToPip = await app.inject({
      method: 'PATCH',
      url: `/api/tools/ems/employees/${terminatedForPip.json().id}`,
      payload: { status: 'pip' },
    });
    expect(movedToPip.statusCode).toBe(200);
    expect(movedToPip.json()).toMatchObject({
      status: 'pip',
      archived: false,
      archivedAt: null,
    });

    const blockedTeamDelete = await app.inject({
      method: 'DELETE',
      url: `/api/tools/ems/teams/${platform.id}`,
    });
    expect(blockedTeamDelete.statusCode).toBe(409);
    expect(blockedTeamDelete.json()).toMatchObject({
      message: 'Cannot delete this team while employees are assigned to it.',
    });
    const blockedDepartmentDelete = await app.inject({
      method: 'DELETE',
      url: `/api/tools/ems/departments/${engineering.id}`,
    });
    expect(blockedDepartmentDelete.statusCode).toBe(409);

    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/tools/ems/employees/${carol.id}`,
    });
    expect(removed.statusCode).toBe(204);

    for (const [method, url] of [
      ['PATCH', `/api/tools/ems/employees/${carol.id}`],
      ['POST', `/api/tools/ems/employees/${carol.id}/archive`],
      ['POST', `/api/tools/ems/employees/${carol.id}/restore`],
      ['DELETE', `/api/tools/ems/employees/${carol.id}`],
    ] as const) {
      const response = await app.inject({
        method,
        url,
        payload: method === 'PATCH' ? { fullLegalName: 'Missing' } : undefined,
      });
      expect(response.statusCode).toBe(404);
    }

    await app.close();
    app = await buildApp({ dbPath, logger: false });
    const persisted = await app.inject({ method: 'GET', url: '/api/tools/ems/employees' });
    expect(persisted.statusCode).toBe(200);
    const alicePersisted = persisted
      .json()
      .find((employee: { employeeId: string }) => employee.employeeId === 'EMP-001');
    expect(alicePersisted).toMatchObject({
      fullLegalName: 'Alice Renamed',
      alsoKnownAs: 'Ali',
      teamName: 'Platform',
      birthDate: '01/05',
      status: 'hired',
      archived: false,
    });

    await app.close();
  });

  it('downloads the CSV template and imports bulk employees all-or-nothing', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    const template = await app.inject({
      method: 'GET',
      url: '/api/tools/ems/employees/template',
    });
    expect(template.statusCode).toBe(200);
    expect(template.headers['content-type']).toContain('text/csv');
    expect(template.headers['content-disposition']).toContain('ems-employee-template.csv');
    expect(template.body).toBe(
      'Full Legal Name,Also Known As,Employee ID,Email Address,Department,Team,Birth Date,Date Joined,Status\n',
    );

    const engineering = await createDepartment(app, 'Engineering');
    await createTeam(app, engineering.id, 'Platform');
    const sales = await createDepartment(app, 'Sales');
    await createTeam(app, sales.id, 'Field');

    const existing = await app.inject({
      method: 'POST',
      url: '/api/tools/ems/employees',
      payload: {
        fullLegalName: 'Existing Person',
        employeeId: 'EMP-001',
        email: 'existing@example.com',
        departmentId: engineering.id,
        dateJoined: '01/01/2020',
      },
    });
    expect(existing.statusCode).toBe(201);

    const validCsv = [
      'Full Legal Name,Also Known As,Employee ID,Email Address,Department,Team,Birth Date,Date Joined,Status',
      '"Doe, Jane",Janie,EMP-101,jane@example.com,Engineering,Platform,15/08,01/02/2024,Hired',
      'John Roe,,EMP-102,john@example.com,Sales,,,03/01/2025,Terminated',
      'Sam Blank,,EMP-103,sam@example.com,Engineering,,,04/04/2024,',
      'Pat Probation,,EMP-104,pat@example.com,Engineering,Platform,01/01,06/06/2024,Probation',
      'Pip Plan,,EMP-105,pip@example.com,Engineering,Platform,02/02,07/07/2024,PIP',
    ].join('\n');
    const imported = await app.inject({
      method: 'POST',
      url: '/api/tools/ems/employees/bulk',
      payload: { csv: validCsv },
    });
    expect(imported.statusCode).toBe(200);
    expect(imported.json()).toEqual({ imported: 5 });

    const afterImport = await app.inject({ method: 'GET', url: '/api/tools/ems/employees' });
    const employees = afterImport.json() as Array<Record<string, unknown>>;
    expect(employees).toHaveLength(6);
    const jane = employees.find((employee) => employee.employeeId === 'EMP-101');
    expect(jane).toMatchObject({
      fullLegalName: 'Doe, Jane',
      alsoKnownAs: 'Janie',
      teamName: 'Platform',
      birthDate: '15/08',
      dateJoined: '2024-02-01',
      status: 'hired',
      archived: false,
    });
    const john = employees.find((employee) => employee.employeeId === 'EMP-102');
    expect(john).toMatchObject({
      teamId: null,
      birthDate: null,
      dateJoined: '2025-01-03',
      status: 'terminated',
      archived: true,
    });
    expect(john?.archivedAt).toBeTruthy();
    const sam = employees.find((employee) => employee.employeeId === 'EMP-103');
    expect(sam).toMatchObject({ status: 'hired', archived: false });
    const pat = employees.find((employee) => employee.employeeId === 'EMP-104');
    expect(pat).toMatchObject({
      birthDate: '01/01',
      dateJoined: '2024-06-06',
      status: 'probation',
      archived: false,
    });
    const pipEmployee = employees.find(
      (employee) => employee.employeeId === 'EMP-105',
    );
    expect(pipEmployee).toMatchObject({
      status: 'pip',
      archived: false,
    });

    const invalidCsv = [
      'Full Legal Name,Also Known As,Employee ID,Email Address,Department,Team,Birth Date,Date Joined,Status',
      'Valid Person,,EMP-201,valid@example.com,Engineering,,,01/01/2025,Hired',
      'Bad Dept,,EMP-202,bad@example.com,Unknown,,,01/01/2025,Hired',
      'Wrong Team,,EMP-203,wt@example.com,Sales,Platform,,01/01/2025,Hired',
      'Bad Date,,EMP-204,bd@example.com,Engineering,,31/04,01/01/2025,Hired',
      'Dup Existing,,emp-001,dup@example.com,Engineering,,,01/01/2025,Hired',
      'Dup In File,,EMP-201,dup2@example.com,Engineering,,,01/01/2025,Hired',
      'Bad Status,,EMP-205,bs@example.com,Engineering,,,01/01/2025,Retired',
    ].join('\n');
    const rejected = await app.inject({
      method: 'POST',
      url: '/api/tools/ems/employees/bulk',
      payload: { csv: invalidCsv },
    });
    expect(rejected.statusCode).toBe(400);
    expect(rejected.json()).toEqual({
      error: 'Bad Request',
      message: 'CSV contains validation errors. No employees were imported.',
      errors: [
        { row: 3, message: 'Department "Unknown" was not found.' },
        { row: 4, message: 'Team "Platform" was not found in department "Sales".' },
        { row: 5, message: 'Birth date must be a valid DD/MM date.' },
        { row: 6, message: 'Employee ID already exists.' },
        { row: 7, message: 'Employee ID "EMP-201" appears more than once in the file.' },
        { row: 8, message: 'Status must be Hired, Probation, PIP, or Terminated.' },
      ],
    });
    const afterRejected = await app.inject({ method: 'GET', url: '/api/tools/ems/employees' });
    expect(afterRejected.json()).toHaveLength(6);

    const missingColumn = await app.inject({
      method: 'POST',
      url: '/api/tools/ems/employees/bulk',
      payload: {
        csv: 'Full Legal Name,Email Address,Department,Date Joined\nA,a@example.com,Engineering,01/01/2025',
      },
    });
    expect(missingColumn.statusCode).toBe(400);
    expect(missingColumn.json()).toMatchObject({
      message: 'CSV is missing required columns: Employee ID.',
    });

    const emptyCsv = await app.inject({
      method: 'POST',
      url: '/api/tools/ems/employees/bulk',
      payload: { csv: '   ' },
    });
    expect(emptyCsv.statusCode).toBe(400);
    expect(emptyCsv.json()).toMatchObject({ message: 'CSV file is empty.' });

    const headerOnly = await app.inject({
      method: 'POST',
      url: '/api/tools/ems/employees/bulk',
      payload: { csv: template.body },
    });
    expect(headerOnly.statusCode).toBe(400);
    expect(headerOnly.json()).toMatchObject({
      message: 'CSV file contains no employee rows.',
    });

    const flexibleHeaders = await app.inject({
      method: 'POST',
      url: '/api/tools/ems/employees/bulk',
      payload: {
        csv: 'full_legal_name,employee_id,email_address,department,date_joined\nFlex Person,EMP-301,flex@example.com,Engineering,05/06/2024',
      },
    });
    expect(flexibleHeaders.statusCode).toBe(200);
    expect(flexibleHeaders.json()).toEqual({ imported: 1 });
    const listWithFlex = await app.inject({ method: 'GET', url: '/api/tools/ems/employees' });
    expect(listWithFlex.json()).toHaveLength(7);

    await app.close();
  });
});

describe('AI settings and EMS notes', () => {
  async function createEmployee(
    app: Awaited<ReturnType<typeof buildApp>>,
    label = 'EMP-001',
  ): Promise<{ id: string; fullLegalName: string }> {
    const department = await app.inject({
      method: 'POST',
      url: '/api/tools/ems/departments',
      payload: { name: `Dept ${label}` },
    });
    expect(department.statusCode).toBe(201);
    const employee = await app.inject({
      method: 'POST',
      url: '/api/tools/ems/employees',
      payload: {
        fullLegalName: `Employee ${label}`,
        employeeId: label,
        email: `${label.toLowerCase()}@example.com`,
        departmentId: department.json().id,
        dateJoined: '01/02/2024',
      },
    });
    expect(employee.statusCode).toBe(201);
    return employee.json();
  }

  it('stores AI settings with masked keys and tests provider connections', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });
    const originalFetch = globalThis.fetch;

    try {
      const defaults = await app.inject({
        method: 'GET',
        url: '/api/ai/settings',
      });
      expect(defaults.statusCode).toBe(200);
      expect(defaults.json()).toMatchObject({
        baseUrl: 'https://openrouter.ai/api/v1',
        apiKeyConfigured: false,
        apiKeyMasked: null,
        embeddingModel: 'text-embedding-3-small',
        aiModel: 'gpt-4o-mini',
        configured: false,
        updatedAt: null,
      });

      const invalidBase = await app.inject({
        method: 'PUT',
        url: '/api/ai/settings',
        payload: {
          baseUrl: 'ftp://invalid',
          embeddingModel: 'text-embedding-3-small',
        },
      });
      expect(invalidBase.statusCode).toBe(400);
      expect(invalidBase.json()).toMatchObject({
        message: 'Base URL must start with http:// or https://.',
      });

      const invalidAiModel = await app.inject({
        method: 'PUT',
        url: '/api/ai/settings',
        payload: {
          baseUrl: 'https://ai.example.com/v1',
          embeddingModel: 'text-embedding-3-small',
          aiModel: '   ',
        },
      });
      expect(invalidAiModel.statusCode).toBe(400);
      expect(invalidAiModel.json()).toMatchObject({
        message: 'AI model is required.',
      });

      const saved = await app.inject({
        method: 'PUT',
        url: '/api/ai/settings',
        payload: {
          baseUrl: 'https://ai.example.com/v1/',
          apiKey: 'sk-secret-value-1234',
          embeddingModel: 'embed-model-1',
          aiModel: 'chat-model-1',
        },
      });
      expect(saved.statusCode).toBe(200);
      expect(saved.body).not.toContain('sk-secret-value-1234');
      expect(saved.json()).toMatchObject({
        baseUrl: 'https://ai.example.com/v1',
        apiKeyConfigured: true,
        apiKeyMasked: '••••1234',
        embeddingModel: 'embed-model-1',
        aiModel: 'chat-model-1',
        configured: true,
      });
      const storedRow = app.db
        .prepare('SELECT api_key, ai_model FROM ai_settings WHERE id = 1')
        .get() as { api_key: string; ai_model: string };
      expect(storedRow.api_key).toBe('sk-secret-value-1234');
      expect(storedRow.ai_model).toBe('chat-model-1');

      let capturedUrl = '';
      let capturedInit: RequestInit | undefined;
      globalThis.fetch = (async (input, init) => {
        capturedUrl = String(input);
        capturedInit = init;
        return new Response(
          JSON.stringify({
            data: [{ index: 0, embedding: [0.1, 0.2, 0.3] }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }) as typeof fetch;

      const tested = await app.inject({
        method: 'POST',
        url: '/api/ai/test',
        payload: {},
      });
      expect(tested.statusCode).toBe(200);
      expect(tested.json()).toEqual({ ok: true, dimensions: 3 });
      expect(capturedUrl).toBe('https://ai.example.com/v1/embeddings');
      expect(capturedInit?.headers).toMatchObject({
        Authorization: 'Bearer sk-secret-value-1234',
      });
      expect(JSON.parse(String(capturedInit?.body))).toEqual({
        model: 'embed-model-1',
        input: ['connection test'],
      });

      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            error: { message: 'Incorrect API key provided: sk-secret-value-1234' },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        )) as typeof fetch;

      const failedTest = await app.inject({
        method: 'POST',
        url: '/api/ai/test',
        payload: { embeddingModel: 'override-model' },
      });
      expect(failedTest.statusCode).toBe(502);
      expect(String(failedTest.json().message)).toContain('[redacted]');
      expect(failedTest.body).not.toContain('sk-secret-value-1234');

      const keptKey = await app.inject({
        method: 'PUT',
        url: '/api/ai/settings',
        payload: {
          baseUrl: 'https://ai.example.com/v1',
          embeddingModel: 'embed-model-2',
        },
      });
      expect(keptKey.statusCode).toBe(200);
      expect(keptKey.json()).toMatchObject({
        apiKeyConfigured: true,
        apiKeyMasked: '••••1234',
        embeddingModel: 'embed-model-2',
        aiModel: 'chat-model-1',
      });

      const cleared = await app.inject({
        method: 'PUT',
        url: '/api/ai/settings',
        payload: {
          baseUrl: 'https://ai.example.com/v1',
          embeddingModel: 'embed-model-2',
          clearApiKey: true,
        },
      });
      expect(cleared.statusCode).toBe(200);
      expect(cleared.json()).toMatchObject({
        apiKeyConfigured: false,
        apiKeyMasked: null,
      });
    } finally {
      globalThis.fetch = originalFetch;
      await app.close();
    }
  });

  it('stores DeepSeek settings with masked keys and tests chat connections', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });
    const originalFetch = globalThis.fetch;

    try {
      const defaults = await app.inject({
        method: 'GET',
        url: '/api/ai/deepseek/settings',
      });
      expect(defaults.statusCode).toBe(200);
      expect(defaults.json()).toMatchObject({
        baseUrl: 'https://api.deepseek.com',
        apiKeyConfigured: false,
        apiKeyMasked: null,
        model: 'deepseek-chat',
        configured: false,
        updatedAt: null,
      });

      const invalidBase = await app.inject({
        method: 'PUT',
        url: '/api/ai/deepseek/settings',
        payload: {
          baseUrl: 'ftp://invalid',
          model: 'deepseek-chat',
        },
      });
      expect(invalidBase.statusCode).toBe(400);
      expect(invalidBase.json()).toMatchObject({
        message: 'Base URL must start with http:// or https://.',
      });

      const saved = await app.inject({
        method: 'PUT',
        url: '/api/ai/deepseek/settings',
        payload: {
          baseUrl: 'https://api.deepseek.com/v1/',
          apiKey: 'sk-deepseek-secret-9876',
          model: 'deepseek-chat',
        },
      });
      expect(saved.statusCode).toBe(200);
      expect(saved.body).not.toContain('sk-deepseek-secret-9876');
      expect(saved.json()).toMatchObject({
        baseUrl: 'https://api.deepseek.com/v1',
        apiKeyConfigured: true,
        apiKeyMasked: '••••9876',
        model: 'deepseek-chat',
        configured: true,
      });
      const storedRow = app.db
        .prepare('SELECT api_key FROM deepseek_settings WHERE id = 1')
        .get() as { api_key: string };
      expect(storedRow.api_key).toBe('sk-deepseek-secret-9876');

      let capturedUrl = '';
      let capturedInit: RequestInit | undefined;
      globalThis.fetch = (async (input, init) => {
        capturedUrl = String(input);
        capturedInit = init;
        return new Response(
          JSON.stringify({
            choices: [
              { index: 0, message: { role: 'assistant', content: 'OK' } },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }) as typeof fetch;

      const tested = await app.inject({
        method: 'POST',
        url: '/api/ai/deepseek/test',
        payload: {},
      });
      expect(tested.statusCode).toBe(200);
      expect(tested.json()).toEqual({ ok: true, model: 'deepseek-chat' });
      expect(capturedUrl).toBe('https://api.deepseek.com/v1/chat/completions');
      expect(capturedInit?.headers).toMatchObject({
        Authorization: 'Bearer sk-deepseek-secret-9876',
      });
      const payload = JSON.parse(String(capturedInit?.body)) as {
        model: string;
        messages: { role: string; content: string }[];
        stream: boolean;
      };
      expect(payload.model).toBe('deepseek-chat');
      expect(payload.stream).toBe(false);
      expect(payload.messages).toHaveLength(1);

      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            error: {
              message: 'Incorrect API key provided: sk-deepseek-secret-9876',
            },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        )) as typeof fetch;

      const failedTest = await app.inject({
        method: 'POST',
        url: '/api/ai/deepseek/test',
        payload: { model: 'deepseek-reasoner' },
      });
      expect(failedTest.statusCode).toBe(502);
      expect(String(failedTest.json().message)).toContain('[redacted]');
      expect(failedTest.body).not.toContain('sk-deepseek-secret-9876');

      const keptKey = await app.inject({
        method: 'PUT',
        url: '/api/ai/deepseek/settings',
        payload: {
          baseUrl: 'https://api.deepseek.com',
          model: 'deepseek-reasoner',
        },
      });
      expect(keptKey.statusCode).toBe(200);
      expect(keptKey.json()).toMatchObject({
        apiKeyConfigured: true,
        apiKeyMasked: '••••9876',
        model: 'deepseek-reasoner',
      });

      const cleared = await app.inject({
        method: 'PUT',
        url: '/api/ai/deepseek/settings',
        payload: {
          baseUrl: 'https://api.deepseek.com',
          model: 'deepseek-reasoner',
          clearApiKey: true,
        },
      });
      expect(cleared.statusCode).toBe(200);
      expect(cleared.json()).toMatchObject({
        apiKeyConfigured: false,
        apiKeyMasked: null,
      });
    } finally {
      globalThis.fetch = originalFetch;
      await app.close();
    }
  });

  it('stores chat provider settings with masked keys and provider selection', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });
    const originalFetch = globalThis.fetch;

    try {
      const defaults = await app.inject({
        method: 'GET',
        url: '/api/ai/chat/settings',
      });
      expect(defaults.statusCode).toBe(200);
      expect(defaults.json()).toMatchObject({
        provider: 'deepseek',
        deepseekConfigured: false,
        openaiCompatible: {
          baseUrl: 'https://api.openai.com/v1',
          apiKeyConfigured: false,
          apiKeyMasked: null,
          chatModel: 'gpt-4o-mini',
          configured: false,
        },
        updatedAt: null,
      });

      const invalidProvider = await app.inject({
        method: 'PUT',
        url: '/api/ai/chat/settings',
        payload: {
          provider: 'bogus',
          openaiBaseUrl: 'https://api.openai.com/v1',
          openaiChatModel: 'gpt-4o-mini',
        },
      });
      expect(invalidProvider.statusCode).toBe(400);

      const saved = await app.inject({
        method: 'PUT',
        url: '/api/ai/chat/settings',
        payload: {
          provider: 'openai_compatible',
          openaiBaseUrl: 'https://chat.example.com/v1/',
          openaiApiKey: 'sk-chat-secret-4321',
          openaiChatModel: 'chat-model-x',
        },
      });
      expect(saved.statusCode).toBe(200);
      expect(saved.body).not.toContain('sk-chat-secret-4321');
      expect(saved.json()).toMatchObject({
        provider: 'openai_compatible',
        deepseekConfigured: false,
        openaiCompatible: {
          baseUrl: 'https://chat.example.com/v1',
          apiKeyConfigured: true,
          apiKeyMasked: '••••4321',
          chatModel: 'chat-model-x',
          configured: true,
        },
      });
      const storedRow = app.db
        .prepare('SELECT openai_api_key FROM ai_chat_settings WHERE id = 1')
        .get() as { openai_api_key: string };
      expect(storedRow.openai_api_key).toBe('sk-chat-secret-4321');

      let capturedUrl = '';
      let capturedInit: RequestInit | undefined;
      globalThis.fetch = (async (input, init) => {
        capturedUrl = String(input);
        capturedInit = init;
        return new Response(
          JSON.stringify({
            choices: [
              { index: 0, message: { role: 'assistant', content: 'OK' } },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }) as typeof fetch;

      const tested = await app.inject({
        method: 'POST',
        url: '/api/ai/chat/test',
        payload: {},
      });
      expect(tested.statusCode).toBe(200);
      expect(tested.json()).toEqual({
        ok: true,
        provider: 'openai_compatible',
        model: 'chat-model-x',
      });
      expect(capturedUrl).toBe('https://chat.example.com/v1/chat/completions');
      expect(capturedInit?.headers).toMatchObject({
        Authorization: 'Bearer sk-chat-secret-4321',
      });
      const body = JSON.parse(String(capturedInit?.body)) as {
        model: string;
        stream: boolean;
      };
      expect(body.model).toBe('chat-model-x');
      expect(body.stream).toBe(false);

      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            error: {
              message: 'Incorrect API key provided: sk-chat-secret-4321',
            },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        )) as typeof fetch;

      const failedTest = await app.inject({
        method: 'POST',
        url: '/api/ai/chat/test',
        payload: {},
      });
      expect(failedTest.statusCode).toBe(502);
      expect(String(failedTest.json().message)).toContain('[redacted]');
      expect(failedTest.body).not.toContain('sk-chat-secret-4321');

      const deepseekSaved = await app.inject({
        method: 'PUT',
        url: '/api/ai/deepseek/settings',
        payload: {
          baseUrl: 'https://api.deepseek.com',
          apiKey: 'sk-deepseek-key',
          model: 'deepseek-chat',
        },
      });
      expect(deepseekSaved.statusCode).toBe(200);

      const deepseekSelected = await app.inject({
        method: 'PUT',
        url: '/api/ai/chat/settings',
        payload: {
          provider: 'deepseek',
          openaiBaseUrl: 'https://api.openai.com/v1/',
          openaiChatModel: 'gpt-4o-mini',
        },
      });
      expect(deepseekSelected.statusCode).toBe(200);
      expect(deepseekSelected.json()).toMatchObject({
        provider: 'deepseek',
        deepseekConfigured: true,
        openaiCompatible: {
          apiKeyConfigured: true,
          apiKeyMasked: '••••4321',
          configured: true,
        },
      });

      const cleared = await app.inject({
        method: 'PUT',
        url: '/api/ai/chat/settings',
        payload: {
          provider: 'deepseek',
          openaiBaseUrl: 'https://api.openai.com/v1',
          openaiChatModel: 'gpt-4o-mini',
          clearOpenaiApiKey: true,
        },
      });
      expect(cleared.statusCode).toBe(200);
      expect(cleared.json()).toMatchObject({
        provider: 'deepseek',
        openaiCompatible: {
          apiKeyConfigured: false,
          apiKeyMasked: null,
        },
      });
    } finally {
      globalThis.fetch = originalFetch;
      await app.close();
    }
  });

  it('uses the OpenRouter card for OpenAI-compatible chat and keeps legacy chat settings as fallback', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });
    const originalFetch = globalThis.fetch;

    try {
      const legacyChat = await app.inject({
        method: 'PUT',
        url: '/api/ai/chat/settings',
        payload: {
          provider: 'openai_compatible',
          openaiBaseUrl: 'https://chat.example.com/v1',
          openaiApiKey: 'sk-chat-secret-4321',
          openaiChatModel: 'legacy-chat-model',
        },
      });
      expect(legacyChat.statusCode).toBe(200);
      expect(legacyChat.json()).toMatchObject({
        openaiCompatible: {
          baseUrl: 'https://chat.example.com/v1',
          apiKeyMasked: '••••4321',
          chatModel: 'legacy-chat-model',
          configured: true,
        },
      });

      const embeddingsOnly = await app.inject({
        method: 'PUT',
        url: '/api/ai/settings',
        payload: {
          baseUrl: 'https://ai.example.com/v1',
          apiKey: 'sk-ai-secret-9999',
          embeddingModel: 'embed-model',
        },
      });
      expect(embeddingsOnly.statusCode).toBe(200);
      expect(embeddingsOnly.json()).toMatchObject({
        aiModel: 'legacy-chat-model',
      });

      const aiFallback = await app.inject({
        method: 'GET',
        url: '/api/ai/settings',
      });
      expect(aiFallback.json()).toMatchObject({
        aiModel: 'legacy-chat-model',
      });

      const chatSettings = await app.inject({
        method: 'GET',
        url: '/api/ai/chat/settings',
      });
      expect(chatSettings.json()).toMatchObject({
        provider: 'openai_compatible',
        openaiCompatible: {
          baseUrl: 'https://ai.example.com/v1',
          apiKeyConfigured: true,
          apiKeyMasked: '••••9999',
          chatModel: 'legacy-chat-model',
          configured: true,
        },
      });

      let capturedUrl = '';
      let capturedAuth: string | null = null;
      let capturedModel = '';
      globalThis.fetch = (async (input, init) => {
        capturedUrl = String(input);
        capturedAuth = new Headers(init?.headers).get('Authorization');
        capturedModel = (JSON.parse(String(init?.body ?? '{}')) as {
          model?: string;
        }).model ?? '';
        return new Response(
          JSON.stringify({
            choices: [
              { index: 0, message: { role: 'assistant', content: 'OK' } },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }) as typeof fetch;

      const fallbackTest = await app.inject({
        method: 'POST',
        url: '/api/ai/chat/test',
        payload: {},
      });
      expect(fallbackTest.statusCode).toBe(200);
      expect(fallbackTest.json()).toEqual({
        ok: true,
        provider: 'openai_compatible',
        model: 'legacy-chat-model',
      });
      expect(capturedUrl).toBe(
        'https://ai.example.com/v1/chat/completions',
      );
      expect(capturedAuth).toBe('Bearer sk-ai-secret-9999');
      expect(capturedModel).toBe('legacy-chat-model');

      const explicitAiModel = await app.inject({
        method: 'PUT',
        url: '/api/ai/settings',
        payload: {
          baseUrl: 'https://ai.example.com/v1',
          embeddingModel: 'embed-model',
          aiModel: 'ai-chat-model',
        },
      });
      expect(explicitAiModel.statusCode).toBe(200);
      expect(explicitAiModel.json()).toMatchObject({
        aiModel: 'ai-chat-model',
      });

      const explicitTest = await app.inject({
        method: 'POST',
        url: '/api/ai/chat/test',
        payload: {},
      });
      expect(explicitTest.statusCode).toBe(200);
      expect(explicitTest.json()).toEqual({
        ok: true,
        provider: 'openai_compatible',
        model: 'ai-chat-model',
      });
      expect(capturedUrl).toBe(
        'https://ai.example.com/v1/chat/completions',
      );
      expect(capturedAuth).toBe('Bearer sk-ai-secret-9999');
      expect(capturedModel).toBe('ai-chat-model');
    } finally {
      globalThis.fetch = originalFetch;
      await app.close();
    }
  });

  it('retrieves provider models using inline or scoped saved API keys', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });
    const originalFetch = globalThis.fetch;

    try {
      await app.inject({
        method: 'PUT',
        url: '/api/ai/settings',
        payload: {
          baseUrl: 'https://embed.example.com/v1',
          apiKey: 'saved-embed-key',
          embeddingModel: 'embed-model',
        },
      });
      await app.inject({
        method: 'PUT',
        url: '/api/ai/deepseek/settings',
        payload: {
          baseUrl: 'https://api.deepseek.com',
          apiKey: 'saved-deepseek-key',
          model: 'deepseek-chat',
        },
      });
      await app.inject({
        method: 'PUT',
        url: '/api/ai/chat/settings',
        payload: {
          provider: 'openai_compatible',
          openaiBaseUrl: 'https://chat.example.com/v1',
          openaiApiKey: 'saved-chat-key',
          openaiChatModel: 'chat-model',
        },
      });

      let capturedUrl = '';
      let capturedAuth: string | null = null;
      globalThis.fetch = (async (input, init) => {
        capturedUrl = String(input);
        capturedAuth = new Headers(init?.headers).get('Authorization');
        return new Response(
          JSON.stringify({
            data: [
              { id: 'z-model' },
              { id: 'a-model' },
              { id: 'a-model' },
              { id: 42 },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }) as typeof fetch;

      const inline = await app.inject({
        method: 'POST',
        url: '/api/ai/models',
        payload: {
          scope: 'embeddings',
          baseUrl: 'https://models.example.com/v1/',
          apiKey: 'inline-secret',
        },
      });
      expect(inline.statusCode).toBe(200);
      expect(inline.json()).toEqual({ models: ['a-model', 'z-model'] });
      expect(capturedUrl).toBe('https://models.example.com/v1/models');
      expect(capturedAuth).toBe('Bearer inline-secret');

      const embeddingsSaved = await app.inject({
        method: 'POST',
        url: '/api/ai/models',
        payload: {
          scope: 'embeddings',
          baseUrl: 'https://embed.example.com/v1',
        },
      });
      expect(embeddingsSaved.statusCode).toBe(200);
      expect(capturedAuth).toBe('Bearer saved-embed-key');

      const deepseekSaved = await app.inject({
        method: 'POST',
        url: '/api/ai/models',
        payload: {
          scope: 'deepseek',
          baseUrl: 'https://api.deepseek.com',
        },
      });
      expect(deepseekSaved.statusCode).toBe(200);
      expect(capturedUrl).toBe('https://api.deepseek.com/models');
      expect(capturedAuth).toBe('Bearer saved-deepseek-key');

      const chatSaved = await app.inject({
        method: 'POST',
        url: '/api/ai/models',
        payload: {
          scope: 'chat',
          baseUrl: 'https://chat.example.com/v1',
        },
      });
      expect(chatSaved.statusCode).toBe(200);
      expect(capturedUrl).toBe('https://chat.example.com/v1/models');
      expect(capturedAuth).toBe('Bearer saved-embed-key');

      const ignoredSaved = await app.inject({
        method: 'POST',
        url: '/api/ai/models',
        payload: {
          scope: 'embeddings',
          baseUrl: 'https://embed.example.com/v1',
          useSavedApiKey: false,
        },
      });
      expect(ignoredSaved.statusCode).toBe(200);
      expect(capturedAuth).toBeNull();

      const invalidScope = await app.inject({
        method: 'POST',
        url: '/api/ai/models',
        payload: {
          scope: 'bogus',
          baseUrl: 'https://embed.example.com/v1',
        },
      });
      expect(invalidScope.statusCode).toBe(400);

      const invalidBase = await app.inject({
        method: 'POST',
        url: '/api/ai/models',
        payload: {
          scope: 'embeddings',
          baseUrl: 'ftp://invalid',
        },
      });
      expect(invalidBase.statusCode).toBe(400);

      globalThis.fetch = (async () =>
        new Response(
          JSON.stringify({
            error: {
              message: 'Invalid API key inline-secret provided',
            },
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        )) as typeof fetch;

      const failed = await app.inject({
        method: 'POST',
        url: '/api/ai/models',
        payload: {
          scope: 'embeddings',
          baseUrl: 'https://models.example.com/v1',
          apiKey: 'inline-secret',
        },
      });
      expect(failed.statusCode).toBe(502);
      expect(String(failed.json().message)).toContain('[redacted]');
      expect(failed.body).not.toContain('inline-secret');
    } finally {
      globalThis.fetch = originalFetch;
      await app.close();
    }
  });

  it('manages Ask threads per employee with validation and cascade delete', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    try {
      const employee = await createEmployee(app, 'ASK-001');
      const other = await createEmployee(app, 'ASK-002');

      const initial = await app.inject({
        method: 'GET',
        url: `/api/tools/ems/employees/${employee.id}/ask/threads`,
      });
      expect(initial.statusCode).toBe(200);
      expect(initial.json()).toEqual([]);

      const missingEmployeeThreads = await app.inject({
        method: 'GET',
        url: '/api/tools/ems/employees/missing/ask/threads',
      });
      expect(missingEmployeeThreads.statusCode).toBe(404);

      const created = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/ask/threads`,
        payload: {},
      });
      expect(created.statusCode).toBe(201);
      expect(created.json()).toMatchObject({
        employeeId: employee.id,
        title: 'New Chat',
        messageCount: 0,
        messages: [],
      });
      const firstThreadId = created.json().id as string;

      const titled = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/ask/threads`,
        payload: { title: '  Promotion Review  ' },
      });
      expect(titled.statusCode).toBe(201);
      expect(titled.json()).toMatchObject({ title: 'Promotion Review' });
      const secondThreadId = titled.json().id as string;

      const invalidTitle = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/ask/threads`,
        payload: { title: 'x'.repeat(121) },
      });
      expect(invalidTitle.statusCode).toBe(400);

      const threads = await app.inject({
        method: 'GET',
        url: `/api/tools/ems/employees/${employee.id}/ask/threads`,
      });
      expect(threads.statusCode).toBe(200);
      expect(threads.json()).toHaveLength(2);

      const fetched = await app.inject({
        method: 'GET',
        url: `/api/tools/ems/employees/${employee.id}/ask/threads/${firstThreadId}`,
      });
      expect(fetched.statusCode).toBe(200);
      expect(fetched.json()).toMatchObject({
        id: firstThreadId,
        title: 'New Chat',
        messages: [],
      });

      const crossEmployeeGet = await app.inject({
        method: 'GET',
        url: `/api/tools/ems/employees/${other.id}/ask/threads/${firstThreadId}`,
      });
      expect(crossEmployeeGet.statusCode).toBe(404);

      const crossEmployeeDelete = await app.inject({
        method: 'DELETE',
        url: `/api/tools/ems/employees/${other.id}/ask/threads/${firstThreadId}`,
      });
      expect(crossEmployeeDelete.statusCode).toBe(404);

      const deleted = await app.inject({
        method: 'DELETE',
        url: `/api/tools/ems/employees/${employee.id}/ask/threads/${firstThreadId}`,
      });
      expect(deleted.statusCode).toBe(204);

      const missingThread = await app.inject({
        method: 'GET',
        url: `/api/tools/ems/employees/${employee.id}/ask/threads/${firstThreadId}`,
      });
      expect(missingThread.statusCode).toBe(404);

      app.db
        .prepare(
          `INSERT INTO ems_ask_messages
             (id, thread_id, role, content, steps_json, sources_json,
              suggestions_json, provider, model, created_at)
           VALUES (?, ?, 'user', 'Persist me', '[]', '[]', '[]', NULL, NULL, ?)`,
        )
        .run('persisted-message', secondThreadId, new Date().toISOString());

      const removedEmployee = await app.inject({
        method: 'DELETE',
        url: `/api/tools/ems/employees/${employee.id}`,
      });
      expect(removedEmployee.statusCode).toBe(204);

      const threadCount = app.db
        .prepare('SELECT COUNT(*) AS count FROM ems_ask_threads WHERE employee_id = ?')
        .get(employee.id) as { count: number };
      expect(threadCount.count).toBe(0);
      const messageCount = app.db
        .prepare('SELECT COUNT(*) AS count FROM ems_ask_messages')
        .get() as { count: number };
      expect(messageCount.count).toBe(0);
    } finally {
      await app.close();
    }
  });

  it('requires chat and embeddings configuration before Ask can answer', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    try {
      const employee = await createEmployee(app, 'ASK-CONFIG');
      const note = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes`,
        payload: {
          noteTypeId: 'note-type-feedback',
          noteDate: '01/04/2025',
          title: 'Feedback',
          body: 'A note for configuration checks.',
          sentiment: 'neutral',
        },
      });
      expect(note.statusCode).toBe(201);

      const thread = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/ask/threads`,
        payload: {},
      });
      const threadId = thread.json().id as string;

      const missingChat = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/ask/threads/${threadId}/messages`,
        payload: { message: 'What is in the notes?' },
      });
      expect(missingChat.statusCode).toBe(400);
      expect(missingChat.json().message).toContain('DeepSeek is not configured');

      const deepseek = await app.inject({
        method: 'PUT',
        url: '/api/ai/deepseek/settings',
        payload: {
          baseUrl: 'https://api.deepseek.com',
          apiKey: 'test-key',
          model: 'deepseek-chat',
        },
      });
      expect(deepseek.statusCode).toBe(200);

      const missingEmbeddings = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/ask/threads/${threadId}/messages`,
        payload: { message: 'What is in the notes?' },
      });
      expect(missingEmbeddings.statusCode).toBe(400);
      expect(missingEmbeddings.json().message).toContain(
        'Embeddings provider is not configured',
      );

      const embeddings = await app.inject({
        method: 'PUT',
        url: '/api/ai/settings',
        payload: {
          baseUrl: 'http://mock.local/v1',
          apiKey: 'embed-key',
          embeddingModel: 'model-a',
        },
      });
      expect(embeddings.statusCode).toBe(200);

      const missingChunks = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/ask/threads/${threadId}/messages`,
        payload: { message: 'What is in the notes?' },
      });
      expect(missingChunks.statusCode).toBe(400);
      expect(missingChunks.json().message).toContain(
        'No embedded notes are available',
      );

      const emptyQuestion = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/ask/threads/${threadId}/messages`,
        payload: { message: '   ' },
      });
      expect(emptyQuestion.statusCode).toBe(400);
    } finally {
      await app.close();
    }
  });

  it('streams grounded employee-scoped Ask answers with sources and suggestions', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });
    const originalFetch = globalThis.fetch;
    const captured: {
      url: string;
      body: Record<string, unknown>;
      authorization: string | null;
    }[] = [];

    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      const body = init?.body
        ? (JSON.parse(String(init.body)) as Record<string, unknown>)
        : {};
      const headers = new Headers(init?.headers);
      captured.push({
        url,
        body,
        authorization: headers.get('Authorization'),
      });

      if (url.endsWith('/embeddings')) {
        const inputs = Array.isArray(body.input)
          ? body.input.map((value) => String(value))
          : [String(body.input ?? '')];
        const data = inputs.map((text, index) => {
          const lower = text.toLowerCase();
          const embedding = lower.includes('confidential')
            ? [1, 0]
            : lower.includes('alpha')
              ? [1, 0]
              : [0, 1];
          return { index, embedding };
        });
        return new Response(JSON.stringify({ data }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      if (url.endsWith('/chat/completions')) {
        if (body.stream === true) {
          const sse = [
            'data: {"choices":[{"delta":{"content":"Based only on "}}]}\n\n',
            'data: {"choices":[{"delta":{"content":"the notes, alpha is strong."}}]}\n\n',
            'data: [DONE]\n\n',
          ].join('');
          return new Response(sse, {
            status: 200,
            headers: { 'Content-Type': 'text/event-stream' },
          });
        }
        return new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  role: 'assistant',
                  content:
                    '["What feedback mentions alpha?","Summarize the other notes","What should happen next?"]',
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      throw new Error(`Unexpected fetch URL: ${url}`);
    }) as typeof fetch;

    try {
      const employee = await createEmployee(app, 'ASK-RAG-1');
      const other = await createEmployee(app, 'ASK-RAG-2');

      const embeddings = await app.inject({
        method: 'PUT',
        url: '/api/ai/settings',
        payload: {
          baseUrl: 'http://mock.local/v1',
          apiKey: 'embed-secret',
          embeddingModel: 'model-a',
          aiModel: 'chat-model-x',
        },
      });
      expect(embeddings.statusCode).toBe(200);

      const deepseek = await app.inject({
        method: 'PUT',
        url: '/api/ai/deepseek/settings',
        payload: {
          baseUrl: 'https://deepseek.mock/v1',
          apiKey: 'deepseek-secret',
          model: 'deepseek-chat',
        },
      });
      expect(deepseek.statusCode).toBe(200);

      const alphaNote = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes`,
        payload: {
          noteTypeId: 'note-type-feedback',
          noteDate: '01/04/2025',
          title: 'Alpha note',
          body: 'Alpha delivered strong results in the recent project.',
          sentiment: 'positive',
        },
      });
      expect(alphaNote.statusCode).toBe(201);

      const otherNote = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${other.id}/notes`,
        payload: {
          noteTypeId: 'note-type-feedback',
          noteDate: '02/04/2025',
          title: 'OTHER_SECRET title',
          body: 'CONFIDENTIAL OTHER EMPLOYEE alpha data must never leak.',
          sentiment: 'neutral',
        },
      });
      expect(otherNote.statusCode).toBe(201);

      await waitFor(async () => {
        const [first, second] = await Promise.all([
          app.inject({
            method: 'GET',
            url: `/api/tools/ems/employees/${employee.id}/notes`,
          }),
          app.inject({
            method: 'GET',
            url: `/api/tools/ems/employees/${other.id}/notes`,
          }),
        ]);
        const firstNotes = first.json() as { embeddingStatus: string }[];
        const secondNotes = second.json() as { embeddingStatus: string }[];
        return (
          firstNotes.length > 0 &&
          secondNotes.length > 0 &&
          firstNotes.every((item) => item.embeddingStatus === 'embedded') &&
          secondNotes.every((item) => item.embeddingStatus === 'embedded')
        );
      });

      const thread = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/ask/threads`,
        payload: {},
      });
      const threadId = thread.json().id as string;
      const question = 'What does the alpha note say about results?';

      const streamed = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/ask/threads/${threadId}/messages`,
        payload: { message: question },
      });
      expect(streamed.statusCode).toBe(200);
      expect(streamed.headers['content-type']).toContain('text/event-stream');

      const events = streamed.body
        .split('\n\n')
        .map((block) => block.trim())
        .filter((block) => block.startsWith('data:'))
        .map(
          (block) =>
            JSON.parse(block.slice(5).trim()) as {
              type: string;
              [key: string]: unknown;
            },
        );
      const types = events.map((event) => event.type);
      expect(types).toEqual(
        expect.arrayContaining([
          'steps',
          'sources',
          'delta',
          'suggestions',
          'done',
        ]),
      );
      const deltas = events
        .filter((event) => event.type === 'delta')
        .map((event) => String(event.delta ?? ''))
        .join('');
      expect(deltas).toBe('Based only on the notes, alpha is strong.');
      const doneEvent = events.find((event) => event.type === 'done');
      const assistantMessage = doneEvent?.message as {
        content: string;
        steps: { key: string; status: string }[];
        sources: { noteId: string; title: string; noteDate: string }[];
        suggestions: string[];
      };
      expect(assistantMessage.content).toBe(
        'Based only on the notes, alpha is strong.',
      );
      expect(assistantMessage.sources).toEqual([
        {
          noteId: alphaNote.json().id,
          title: 'Alpha note',
          noteDate: '2025-04-01',
          noteTypeName: 'Feedback',
        },
      ]);
      expect(assistantMessage.suggestions).toEqual([
        'What feedback mentions alpha?',
        'Summarize the other notes',
        'What should happen next?',
      ]);
      expect(assistantMessage.steps.every((step) => step.status === 'done')).toBe(
        true,
      );

      const streamRequest = captured.find(
        (item) =>
          item.url.endsWith('/chat/completions') && item.body.stream === true,
      );
      expect(streamRequest).toBeDefined();
      expect(streamRequest?.url).toBe(
        'https://deepseek.mock/v1/chat/completions',
      );
      expect(streamRequest?.authorization).toBe('Bearer deepseek-secret');
      const messages = streamRequest?.body.messages as {
        role: string;
        content: string;
      }[];
      const systemPrompt = messages.find(
        (message) => message.role === 'system',
      )?.content;
      expect(systemPrompt).toContain('Do not use outside knowledge');
      expect(systemPrompt).toContain(
        "I'm not sure based on this employee's details and notes.",
      );
      expect(systemPrompt).toContain('professional, neutral');
      expect(systemPrompt).toContain('Alpha note');
      expect(systemPrompt).toContain('EMPLOYEE DETAILS:');
      expect(systemPrompt).toContain('Full Legal Name: Employee ASK-RAG-1');
      expect(systemPrompt).toContain('Email Address: ask-rag-1@example.com');
      expect(systemPrompt).toContain('Employee ID: ASK-RAG-1');
      expect(systemPrompt).toContain('Department: Dept ASK-RAG-1');
      expect(systemPrompt).toContain('Date Joined: 01/02/2024');
      expect(systemPrompt).toContain('Status: Hired');
      expect(systemPrompt).not.toContain('OTHER_SECRET');
      expect(systemPrompt).not.toContain('CONFIDENTIAL OTHER EMPLOYEE');
      expect(systemPrompt).not.toContain('ask-rag-2@example.com');
      expect(systemPrompt).not.toContain('Employee ASK-RAG-2');
      expect(messages[messages.length - 1]).toEqual({
        role: 'user',
        content: question,
      });

      const threadAfter = await app.inject({
        method: 'GET',
        url: `/api/tools/ems/employees/${employee.id}/ask/threads/${threadId}`,
      });
      expect(threadAfter.statusCode).toBe(200);
      expect(threadAfter.json()).toMatchObject({
        title: question,
        messageCount: 2,
      });
      const persistedMessages = threadAfter.json().messages as {
        role: string;
        content: string;
        sources: unknown[];
      }[];
      expect(persistedMessages[0]).toMatchObject({
        role: 'user',
        content: question,
      });
      expect(persistedMessages[1]).toMatchObject({
        role: 'assistant',
        content: 'Based only on the notes, alpha is strong.',
      });
      expect(persistedMessages[1]?.sources).toHaveLength(1);

      const switchProvider = await app.inject({
        method: 'PUT',
        url: '/api/ai/chat/settings',
        payload: {
          provider: 'openai_compatible',
        },
      });
      expect(switchProvider.statusCode).toBe(200);
      expect(switchProvider.json()).toMatchObject({
        provider: 'openai_compatible',
        openaiCompatible: {
          baseUrl: 'http://mock.local/v1',
          apiKeyConfigured: true,
          apiKeyMasked: '••••cret',
          chatModel: 'chat-model-x',
          configured: true,
        },
      });

      const followUp = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/ask/threads/${threadId}/messages`,
        payload: { message: 'Please confirm the alpha result.' },
      });
      expect(followUp.statusCode).toBe(200);
      const streamRequests = captured.filter(
        (item) =>
          item.url.endsWith('/chat/completions') && item.body.stream === true,
      );
      const secondStream = streamRequests[streamRequests.length - 1];
      expect(secondStream?.url).toBe(
        'http://mock.local/v1/chat/completions',
      );
      expect(secondStream?.authorization).toBe('Bearer embed-secret');
      expect(secondStream?.body.model).toBe('chat-model-x');
      const secondMessages = secondStream?.body.messages as {
        role: string;
        content: string;
      }[];
      expect(
        secondMessages.some(
          (message) =>
            message.role === 'assistant' &&
            message.content === 'Based only on the notes, alpha is strong.',
        ),
      ).toBe(true);

      const finalThread = await app.inject({
        method: 'GET',
        url: `/api/tools/ems/employees/${employee.id}/ask/threads/${threadId}`,
      });
      expect(finalThread.json().messageCount).toBe(4);
      const threadList = await app.inject({
        method: 'GET',
        url: `/api/tools/ems/employees/${employee.id}/ask/threads`,
      });
      expect(threadList.json()).toEqual([
        expect.objectContaining({ id: threadId, messageCount: 4 }),
      ]);
    } finally {
      globalThis.fetch = originalFetch;
      await app.close();
    }
  });

  it('manages note types and employee notes with validation, attachments, and cascades', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    try {
      const employee = await createEmployee(app);

      const fetched = await app.inject({
        method: 'GET',
        url: `/api/tools/ems/employees/${employee.id}`,
      });
      expect(fetched.statusCode).toBe(200);
      expect(fetched.json()).toMatchObject({ id: employee.id });

      const missingEmployee = await app.inject({
        method: 'GET',
        url: '/api/tools/ems/employees/missing',
      });
      expect(missingEmployee.statusCode).toBe(404);

      const types = await app.inject({
        method: 'GET',
        url: '/api/tools/ems/note-types',
      });
      expect(types.statusCode).toBe(200);
      expect(
        types
          .json()
          .map((type: { name: string }) => type.name)
          .sort(),
      ).toEqual(['Feedback', 'Milestone', 'Performance', 'Ticket Review']);

      const createdType = await app.inject({
        method: 'POST',
        url: '/api/tools/ems/note-types',
        payload: { name: ' Promotion ' },
      });
      expect(createdType.statusCode).toBe(201);
      expect(createdType.json()).toMatchObject({ name: 'Promotion' });

      const duplicateType = await app.inject({
        method: 'POST',
        url: '/api/tools/ems/note-types',
        payload: { name: 'promotion' },
      });
      expect(duplicateType.statusCode).toBe(409);

      const renamedType = await app.inject({
        method: 'PATCH',
        url: `/api/tools/ems/note-types/${createdType.json().id}`,
        payload: { name: 'Career Growth' },
      });
      expect(renamedType.statusCode).toBe(200);
      expect(renamedType.json()).toMatchObject({ name: 'Career Growth' });

      const missingType = await app.inject({
        method: 'PATCH',
        url: '/api/tools/ems/note-types/missing',
        payload: { name: 'Anything' },
      });
      expect(missingType.statusCode).toBe(404);

      const deletedType = await app.inject({
        method: 'DELETE',
        url: `/api/tools/ems/note-types/${createdType.json().id}`,
      });
      expect(deletedType.statusCode).toBe(204);

      const milestone = types
        .json()
        .find((type: { name: string }) => type.name === 'Milestone');

      for (const payload of [
        { noteTypeId: 'missing-type', noteDate: '05/03/2025', body: 'Body', sentiment: 'positive' },
        { noteTypeId: milestone.id, noteDate: '31/02/2025', body: 'Body', sentiment: 'positive' },
        { noteTypeId: milestone.id, noteDate: '05/03/2025', body: '   ', sentiment: 'positive' },
        { noteTypeId: milestone.id, noteDate: '05/03/2025', body: 'Body', sentiment: 'unknown' },
        { noteTypeId: milestone.id, noteDate: '05/03/2025', body: 'Body', sentiment: 'positive', status: 'unknown' },
        { noteTypeId: milestone.id, noteDate: '05/03/2025', body: 'Body', sentiment: 'positive', attachments: [{ name: 'x.txt', mimeType: 'text/plain', dataBase64: '' }] },
        { noteTypeId: milestone.id, noteDate: '05/03/2025', body: 'Body', sentiment: 'positive', attachments: Array.from({ length: 6 }, (_, index) => ({ name: `f${index}.txt`, mimeType: 'text/plain', dataBase64: 'aGVsbG8=' })) },
      ]) {
        const invalid = await app.inject({
          method: 'POST',
          url: `/api/tools/ems/employees/${employee.id}/notes`,
          payload,
        });
        expect(invalid.statusCode).toBe(400);
      }

      const searchUnconfigured = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes/search`,
        payload: { query: 'anything' },
      });
      expect(searchUnconfigured.statusCode).toBe(400);
      expect(searchUnconfigured.json()).toMatchObject({
        message: expect.stringContaining('AI provider is not configured'),
      });

      const createdNote = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes`,
        payload: {
          noteTypeId: milestone.id,
          noteDate: '05/03/2025',
          title: 'Shipped release',
          body: '**Great** work on the release.',
          sentiment: 'positive',
          attachments: [
            {
              name: 'notes.txt',
              mimeType: 'text/plain',
              dataBase64: Buffer.from('hello attachment').toString('base64'),
            },
            {
              name: 'archive.bin',
              mimeType: 'application/octet-stream',
              dataBase64: Buffer.from([1, 2, 3, 4]).toString('base64'),
            },
          ],
        },
      });
      expect(createdNote.statusCode).toBe(201);
      const note = createdNote.json();
      expect(note).toMatchObject({
        employeeId: employee.id,
        noteTypeId: milestone.id,
        noteTypeName: 'Milestone',
        noteDate: '2025-03-05',
        title: 'Shipped release',
        sentiment: 'positive',
        status: 'backlog',
      });
      expect(note.attachments).toHaveLength(2);

      await waitFor(async () => {
        const response = await app.inject({
          method: 'GET',
          url: `/api/tools/ems/employees/${employee.id}/notes`,
        });
        const current = response.json()[0];
        return (
          current.embeddingStatus === 'failed' &&
          current.attachments[0].extractStatus === 'extracted' &&
          current.attachments[1].extractStatus === 'unsupported' &&
          current.attachments[1].embeddingStatus === 'skipped'
        );
      });
      const afterProcessing = await app.inject({
        method: 'GET',
        url: `/api/tools/ems/employees/${employee.id}/notes`,
      });
      const processed = afterProcessing.json()[0];
      expect(processed.embeddingError).toBe('AI provider is not configured.');
      expect(processed.attachments[0]).toMatchObject({
        extractStatus: 'extracted',
        embeddingStatus: 'failed',
      });
      expect(processed.attachments[1]).toMatchObject({
        extractStatus: 'unsupported',
        embeddingStatus: 'skipped',
      });

      const attachmentDownload = await app.inject({
        method: 'GET',
        url: `/api/tools/ems/notes/${note.id}/attachments/${note.attachments[0].id}`,
      });
      expect(attachmentDownload.statusCode).toBe(200);
      expect(attachmentDownload.headers['content-disposition']).toContain(
        'notes.txt',
      );
      expect(attachmentDownload.body).toBe('hello attachment');

      const secondNote = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes`,
        payload: {
          noteTypeId: milestone.id,
          noteDate: '10/03/2025',
          body: 'Second note body',
          sentiment: 'neutral',
        },
      });
      expect(secondNote.statusCode).toBe(201);

      const listed = await app.inject({
        method: 'GET',
        url: `/api/tools/ems/employees/${employee.id}/notes`,
      });
      expect(listed.json()).toHaveLength(2);
      expect(listed.json()[0].noteDate).toBe('2025-03-10');

      const linkedTask = await app.inject({
        method: 'POST',
        url: '/api/tools/todos',
        payload: {
          title: 'Follow up on release',
          priority: 'high',
          emsNoteId: note.id,
        },
      });
      expect(linkedTask.statusCode).toBe(201);
      expect(linkedTask.json()).toMatchObject({
        title: 'Follow up on release',
        priority: 'high',
        status: 'active',
        emsNoteId: note.id,
      });
      const noteTasks = await app.inject({
        method: 'GET',
        url: `/api/tools/todos?emsNoteId=${note.id}`,
      });
      expect(noteTasks.statusCode).toBe(200);
      expect(noteTasks.json()).toHaveLength(1);
      expect(noteTasks.json()[0].title).toBe('Follow up on release');
      const missingNoteTask = await app.inject({
        method: 'POST',
        url: '/api/tools/todos',
        payload: { title: 'Invalid link', emsNoteId: 'missing' },
      });
      expect(missingNoteTask.statusCode).toBe(400);

      const bulk = await app.inject({
        method: 'GET',
        url: `/api/tools/ems/notes?employeeIds=${employee.id},missing`,
      });
      expect(bulk.statusCode).toBe(200);
      expect(bulk.json()).toHaveLength(2);

      const usedTypeDelete = await app.inject({
        method: 'DELETE',
        url: `/api/tools/ems/note-types/${milestone.id}`,
      });
      expect(usedTypeDelete.statusCode).toBe(409);

      const updated = await app.inject({
        method: 'PATCH',
        url: `/api/tools/ems/notes/${note.id}`,
        payload: {
          body: 'Updated body',
          sentiment: 'negative',
          status: 'completed',
          removeAttachmentIds: [note.attachments[1].id],
          attachments: [
            {
              name: 'extra.md',
              mimeType: 'text/markdown',
              dataBase64: Buffer.from('# Extra').toString('base64'),
            },
          ],
        },
      });
      expect(updated.statusCode).toBe(200);
      expect(updated.json().status).toBe('completed');
      expect(updated.json().attachments).toHaveLength(2);
      expect(
        updated
          .json()
          .attachments.map((attachment: { name: string }) => attachment.name),
      ).toEqual(['notes.txt', 'extra.md']);

      const archived = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/archive`,
      });
      expect(archived.statusCode).toBe(200);
      const notesAfterArchive = await app.inject({
        method: 'GET',
        url: `/api/tools/ems/employees/${employee.id}/notes`,
      });
      expect(notesAfterArchive.json()).toHaveLength(2);

      const removedNote = await app.inject({
        method: 'DELETE',
        url: `/api/tools/ems/notes/${note.id}`,
      });
      expect(removedNote.statusCode).toBe(204);
      const tasksAfterNoteDelete = await app.inject({
        method: 'GET',
        url: '/api/tools/todos',
      });
      expect(tasksAfterNoteDelete.json()).toHaveLength(1);
      expect(tasksAfterNoteDelete.json()[0]).toMatchObject({
        title: 'Follow up on release',
        emsNoteId: null,
      });
      const deletedAttachment = await app.inject({
        method: 'GET',
        url: `/api/tools/ems/notes/${note.id}/attachments/${note.attachments[0].id}`,
      });
      expect(deletedAttachment.statusCode).toBe(404);

      const remainingBeforeDelete = await app.inject({
        method: 'GET',
        url: `/api/tools/ems/notes?employeeIds=${employee.id}`,
      });
      expect(remainingBeforeDelete.json()).toHaveLength(1);
      const remainingNoteId = remainingBeforeDelete.json()[0].id;
      const chunkCountBefore = app.db
        .prepare('SELECT COUNT(*) AS count FROM note_chunks')
        .get() as { count: number };
      expect(chunkCountBefore.count).toBe(0);
      app.db
        .prepare(
          `INSERT INTO note_chunks (
            id, note_id, attachment_id, source, chunk_index, content,
            embedding, dimensions, model, created_at
          ) VALUES ('chunk-1', ?, NULL, 'note', 0, 'text', ?, 2, 'model-a', ?)`,
        )
        .run(remainingNoteId, Buffer.alloc(8), new Date().toISOString());

      const removedEmployee = await app.inject({
        method: 'DELETE',
        url: `/api/tools/ems/employees/${employee.id}`,
      });
      expect(removedEmployee.statusCode).toBe(204);
      for (const table of [
        'employee_notes',
        'note_attachments',
        'note_chunks',
      ]) {
        const count = app.db
          .prepare(`SELECT COUNT(*) AS count FROM ${table}`)
          .get() as { count: number };
        expect(count.count).toBe(0);
      }
    } finally {
      await app.close();
    }
  });

  it('embeds notes, searches semantically, re-embeds after a model change, and retries failures', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });
    const originalFetch = globalThis.fetch;
    let failNext = false;
    const requests: Array<{ model: string; input: string[] }> = [];

    globalThis.fetch = (async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as {
        model: string;
        input: string[];
      };
      requests.push(body);
      if (failNext) {
        failNext = false;
        return new Response(
          JSON.stringify({ error: { message: 'temporary outage' } }),
          { status: 500, headers: { 'Content-Type': 'application/json' } },
        );
      }
      const data = body.input.map((text, index) => {
        const lower = text.toLowerCase();
        const embedding = lower.includes('alpha')
          ? [1, 0]
          : lower.includes('beta')
            ? [0, 1]
            : [0.7, 0.7];
        return { index, embedding };
      });
      return new Response(JSON.stringify({ data }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    try {
      const employee = await createEmployee(app, 'EMP-777');
      const milestone = (
        await app.inject({ method: 'GET', url: '/api/tools/ems/note-types' })
      )
        .json()
        .find((type: { name: string }) => type.name === 'Milestone');

      const settings = await app.inject({
        method: 'PUT',
        url: '/api/ai/settings',
        payload: {
          baseUrl: 'http://mock.local/v1',
          apiKey: 'test-key',
          embeddingModel: 'model-a',
        },
      });
      expect(settings.statusCode).toBe(200);

      const alphaNote = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes`,
        payload: {
          noteTypeId: milestone.id,
          noteDate: '01/04/2025',
          title: 'Alpha project',
          body: 'Alpha note body about delivery.',
          sentiment: 'positive',
          attachments: [
            {
              name: 'alpha.txt',
              mimeType: 'text/plain',
              dataBase64: Buffer.from('alpha attachment text').toString('base64'),
            },
            {
              name: 'raw.bin',
              mimeType: 'application/octet-stream',
              dataBase64: Buffer.from([9, 8, 7]).toString('base64'),
            },
          ],
        },
      });
      expect(alphaNote.statusCode).toBe(201);
      const alphaId = alphaNote.json().id;

      const betaNote = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes`,
        payload: {
          noteTypeId: milestone.id,
          noteDate: '02/04/2025',
          title: 'Beta project',
          body: 'Beta note body about support.',
          sentiment: 'negative',
          status: 'pending',
        },
      });
      expect(betaNote.statusCode).toBe(201);
      const betaId = betaNote.json().id;

      await waitFor(async () => {
        const response = await app.inject({
          method: 'GET',
          url: `/api/tools/ems/employees/${employee.id}/notes`,
        });
        const notes = response.json() as Array<{
          id: string;
          embeddingStatus: string;
        }>;
        return notes.every(
          (item) =>
            item.id !== alphaId && item.id !== betaId
              ? true
              : item.embeddingStatus === 'embedded',
        ) && notes.length === 2;
      });

      const notesAfterEmbed = (
        await app.inject({
          method: 'GET',
          url: `/api/tools/ems/employees/${employee.id}/notes`,
        })
      ).json() as Array<{
        id: string;
        embeddingStatus: string;
        embeddingModel: string | null;
        needsReembed: boolean;
        attachments: Array<{
          name: string;
          extractStatus: string;
          embeddingStatus: string;
        }>;
      }>;
      const embeddedAlpha = notesAfterEmbed.find((item) => item.id === alphaId)!;
      expect(embeddedAlpha.embeddingStatus).toBe('embedded');
      expect(embeddedAlpha.embeddingModel).toBe('model-a');
      expect(embeddedAlpha.needsReembed).toBe(false);
      expect(embeddedAlpha.attachments).toMatchObject([
        {
          name: 'alpha.txt',
          extractStatus: 'extracted',
          embeddingStatus: 'embedded',
        },
        {
          name: 'raw.bin',
          extractStatus: 'unsupported',
          embeddingStatus: 'skipped',
        },
      ]);

      const chunks = app.db
        .prepare(
          'SELECT source, model FROM note_chunks WHERE note_id = ? ORDER BY source ASC',
        )
        .all(alphaId) as Array<{ source: string; model: string }>;
      expect(chunks.filter((chunk) => chunk.source === 'note')).toHaveLength(1);
      expect(chunks.filter((chunk) => chunk.source === 'attachment')).toHaveLength(1);
      expect(chunks.every((chunk) => chunk.model === 'model-a')).toBe(true);

      const search = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes/search`,
        payload: { query: 'alpha' },
      });
      expect(search.statusCode).toBe(200);
      expect(search.json().query).toBe('alpha');
      expect(search.json().results[0].noteId).toBe(alphaId);
      expect(search.json().results[0].score).toBeGreaterThan(0.9);
      expect(search.json().results[1].noteId).toBe(betaId);

      const filteredSearch = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes/search`,
        payload: { query: 'alpha', sentiment: 'negative' },
      });
      expect(
        filteredSearch
          .json()
          .results.map((result: { noteId: string }) => result.noteId),
      ).toEqual([betaId]);

      const statusSearch = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes/search`,
        payload: { query: 'alpha', status: 'pending' },
      });
      expect(
        statusSearch
          .json()
          .results.map((result: { noteId: string }) => result.noteId),
      ).toEqual([betaId]);

      const backlogSearch = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes/search`,
        payload: { query: 'alpha', status: 'backlog' },
      });
      expect(
        backlogSearch
          .json()
          .results.map((result: { noteId: string }) => result.noteId),
      ).toEqual([alphaId]);

      const invalidStatusSearch = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes/search`,
        payload: { query: 'alpha', status: 'archived' },
      });
      expect(invalidStatusSearch.statusCode).toBe(400);

      const attachmentSearch = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes/search`,
        payload: { query: 'alpha', hasAttachments: true },
      });
      expect(
        attachmentSearch
          .json()
          .results.map((result: { noteId: string }) => result.noteId),
      ).toEqual([alphaId]);

      const typeSearch = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes/search`,
        payload: { query: 'alpha', noteTypeId: milestone.id },
      });
      expect(typeSearch.json().results).toHaveLength(2);

      const dateFromSearch = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes/search`,
        payload: { query: 'alpha', dateFrom: '2025-04-02' },
      });
      expect(
        dateFromSearch
          .json()
          .results.map((result: { noteId: string }) => result.noteId),
      ).toEqual([betaId]);

      const dateToSearch = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes/search`,
        payload: { query: 'alpha', dateTo: '2025-04-01' },
      });
      expect(
        dateToSearch
          .json()
          .results.map((result: { noteId: string }) => result.noteId),
      ).toEqual([alphaId]);

      const dateRangeSearch = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes/search`,
        payload: { query: 'alpha', dateFrom: '2025-04-01', dateTo: '2025-04-02' },
      });
      expect(dateRangeSearch.json().results).toHaveLength(2);

      const invalidDateSearch = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes/search`,
        payload: { query: 'alpha', dateFrom: '04/01/2025' },
      });
      expect(invalidDateSearch.statusCode).toBe(400);

      const invertedDateSearch = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes/search`,
        payload: { query: 'alpha', dateFrom: '2025-04-02', dateTo: '2025-04-01' },
      });
      expect(invertedDateSearch.statusCode).toBe(400);

      const missingEmployeeSearch = await app.inject({
        method: 'POST',
        url: '/api/tools/ems/employees/missing/notes/search',
        payload: { query: 'alpha' },
      });
      expect(missingEmployeeSearch.statusCode).toBe(404);

      const modelChange = await app.inject({
        method: 'PUT',
        url: '/api/ai/settings',
        payload: {
          baseUrl: 'http://mock.local/v1',
          embeddingModel: 'model-b',
        },
      });
      expect(modelChange.statusCode).toBe(200);

      const afterModelChange = (
        await app.inject({
          method: 'GET',
          url: `/api/tools/ems/employees/${employee.id}/notes`,
        })
      ).json() as Array<{ id: string; needsReembed: boolean }>;
      expect(afterModelChange.every((item) => item.needsReembed)).toBe(true);

      const staleSearch = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes/search`,
        payload: { query: 'alpha' },
      });
      expect(staleSearch.statusCode).toBe(200);
      expect(staleSearch.json().results).toEqual([]);

      const reembed = await app.inject({
        method: 'POST',
        url: '/api/ai/reembed',
      });
      expect(reembed.statusCode).toBe(200);
      expect(reembed.json()).toEqual({ queued: 2, queuedProjects: 0 });

      await waitFor(async () => {
        const response = await app.inject({
          method: 'GET',
          url: `/api/tools/ems/employees/${employee.id}/notes`,
        });
        return (response.json() as Array<{ embeddingStatus: string; embeddingModel: string; needsReembed: boolean }>).every(
          (item) =>
            item.embeddingStatus === 'embedded' &&
            item.embeddingModel === 'model-b' &&
            item.needsReembed === false,
        );
      });

      const freshSearch = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes/search`,
        payload: { query: 'alpha' },
      });
      expect(freshSearch.json().results[0].noteId).toBe(alphaId);

      failNext = true;
      const failedUpdate = await app.inject({
        method: 'PATCH',
        url: `/api/tools/ems/notes/${alphaId}`,
        payload: { body: 'Alpha note body updated with failure.' },
      });
      expect(failedUpdate.statusCode).toBe(200);
      await waitFor(async () => {
        const response = await app.inject({
          method: 'GET',
          url: `/api/tools/ems/employees/${employee.id}/notes`,
        });
        const alpha = (response.json() as Array<{ id: string; embeddingStatus: string; embeddingError: string | null }>).find(
          (item) => item.id === alphaId,
        );
        return (
          alpha?.embeddingStatus === 'failed' &&
          alpha.embeddingError !== null &&
          alpha.embeddingError.includes('temporary outage')
        );
      });

      const retried = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/notes/${alphaId}/retry`,
      });
      expect(retried.statusCode).toBe(200);
      expect(retried.json().embeddingStatus).toBe('pending');
      await waitFor(async () => {
        const response = await app.inject({
          method: 'GET',
          url: `/api/tools/ems/employees/${employee.id}/notes`,
        });
        const alpha = (response.json() as Array<{ id: string; embeddingStatus: string }>).find(
          (item) => item.id === alphaId,
        );
        return alpha?.embeddingStatus === 'embedded';
      });

      const removed = await app.inject({
        method: 'DELETE',
        url: `/api/tools/ems/employees/${employee.id}`,
      });
      expect(removed.statusCode).toBe(204);
      const chunkCount = app.db
        .prepare('SELECT COUNT(*) AS count FROM note_chunks')
        .get() as { count: number };
      expect(chunkCount.count).toBe(0);
      const attachmentCount = app.db
        .prepare('SELECT COUNT(*) AS count FROM note_attachments')
        .get() as { count: number };
      expect(attachmentCount.count).toBe(0);
      expect(requests.length).toBeGreaterThan(0);
    } finally {
      globalThis.fetch = originalFetch;
      await app.close();
    }
  });

  it('exports filtered employee notes as MD, DOCX, and PDF ZIP archives with attachments and todos', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    try {
      const employee = await createEmployee(app, 'EXP-001');
      const typesResponse = await app.inject({
        method: 'GET',
        url: '/api/tools/ems/note-types',
      });
      const types = typesResponse.json() as Array<{ id: string; name: string }>;
      const milestone = types.find((type) => type.name === 'Milestone')!;
      const feedback = types.find((type) => type.name === 'Feedback')!;

      const attachmentText = 'Attachment content';
      const laterNote = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes`,
        payload: {
          noteTypeId: milestone.id,
          noteDate: '10/03/2025',
          title: 'Shipped release',
          body: [
            '## Highlights',
            '',
            'Worked on **bold** and *italic* plus `code`.',
            '',
            '- First point',
            '- Second point',
            '',
            '> A quote',
            '',
            '| Item | Value |',
            '| --- | --- |',
            '| Alpha | 1 |',
            '',
            '```ts',
            'const x = 1;',
            '```',
            '',
            'See [docs](https://example.com/docs).',
          ].join('\n'),
          sentiment: 'positive',
          status: 'ongoing',
          attachments: [
            {
              name: 'notes.txt',
              mimeType: 'text/plain',
              dataBase64: Buffer.from(attachmentText).toString('base64'),
            },
          ],
        },
      });
      expect(laterNote.statusCode).toBe(201);
      const noteA = laterNote.json();

      const earlierNote = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes`,
        payload: {
          noteTypeId: feedback.id,
          noteDate: '05/02/2025',
          body: 'Earlier note body',
          sentiment: 'neutral',
          status: 'completed',
          attachments: [
            {
              name: 'notes.txt',
              mimeType: 'text/plain',
              dataBase64: Buffer.from('Earlier attachment').toString('base64'),
            },
            {
              name: 'extra.txt',
              mimeType: 'text/plain',
              dataBase64: Buffer.from('Extra attachment').toString('base64'),
            },
          ],
        },
      });
      expect(earlierNote.statusCode).toBe(201);
      const noteB = earlierNote.json();

      const excludedNote = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${employee.id}/notes`,
        payload: {
          noteTypeId: milestone.id,
          noteDate: '01/01/2025',
          body: 'Excluded note body',
          sentiment: 'negative',
        },
      });
      expect(excludedNote.statusCode).toBe(201);
      const noteC = excludedNote.json();

      const linkedTodo = await app.inject({
        method: 'POST',
        url: '/api/tools/todos',
        payload: {
          title: 'Follow up on release',
          priority: 'high',
          emsNoteId: noteA.id,
          dueDate: '2025-03-15',
        },
      });
      expect(linkedTodo.statusCode).toBe(201);

      const exportRequest = async (
        format: string,
        noteIds: string[],
        targetEmployeeId = employee.id,
      ) =>
        app.inject({
          method: 'POST',
          url: `/api/tools/ems/employees/${targetEmployeeId}/notes/export`,
          payload: { format, noteIds },
        });

      // Validation errors.
      const badFormat = await exportRequest('txt', [noteA.id, noteB.id]);
      expect(badFormat.statusCode).toBe(400);
      const emptyNotes = await exportRequest('md', []);
      expect(emptyNotes.statusCode).toBe(400);
      const missingEmployee = await exportRequest('md', [noteA.id], 'missing');
      expect(missingEmployee.statusCode).toBe(404);
      const unknownNote = await exportRequest('md', [noteA.id, 'missing']);
      expect(unknownNote.statusCode).toBe(400);

      const otherEmployee = await createEmployee(app, 'EXP-002');
      const foreignNote = await app.inject({
        method: 'POST',
        url: `/api/tools/ems/employees/${otherEmployee.id}/notes`,
        payload: {
          noteTypeId: milestone.id,
          noteDate: '02/02/2025',
          body: 'Other employee note',
          sentiment: 'neutral',
        },
      });
      const foreignExport = await exportRequest('md', [
        noteA.id,
        foreignNote.json().id,
      ]);
      expect(foreignExport.statusCode).toBe(400);

      // Markdown export.
      const mdResponse = await exportRequest('md', [noteA.id, noteB.id]);
      expect(mdResponse.statusCode).toBe(200);
      expect(mdResponse.headers['content-type']).toContain('application/zip');
      expect(mdResponse.headers['content-disposition']).toMatch(
        /attachment; filename="employee-notes-EXP-001-\d{4}-\d{2}-\d{2}\.zip"/,
      );
      const mdEntries = unzipSync(new Uint8Array(mdResponse.rawPayload));
      expect(Object.keys(mdEntries).sort()).toEqual(
        [
          'attachments/01_2025-02-05_extra.txt',
          'attachments/01_2025-02-05_notes.txt',
          'attachments/02_2025-03-10_notes.txt',
          'notes.md',
        ].sort(),
      );
      expect(strFromU8(mdEntries['attachments/02_2025-03-10_notes.txt']!)).toBe(
        attachmentText,
      );
      const md = strFromU8(mdEntries['notes.md']!);
      expect(md).toContain('# Employee Notes — Employee EXP-001');
      expect(md).toContain('- **Full Legal Name:** Employee EXP-001');
      expect(md).toContain('- **Employee ID:** EXP-001');
      expect(md).toContain('- **Archived:** No');
      expect(md).toContain(
        '### Note 1 — Feedback (05/02/2025)',
      );
      expect(md).toContain('### Note 2 — Shipped release (10/03/2025)');
      expect(md).toContain('- **Date:** 10/03/2025');
      expect(md).toContain('- **Note Type:** Milestone');
      expect(md).toContain('- **Title:** Shipped release');
      expect(md).toContain('- **Sentiment:** Positive');
      expect(md).toContain('- **Status:** Ongoing');
      expect(md).toContain('Worked on **bold** and *italic* plus `code`.');
      expect(md).toContain(
        '- [ ] **Follow up on release** — Priority: High · Progress: Open · Status: Active · Due Date: 15/03/2025',
      );
      expect(md).not.toContain('Excluded note body');
      expect(md.indexOf('Note 1 — Feedback')).toBeLessThan(
        md.indexOf('Note 2 — Shipped release'),
      );

      // Export without attachments omits the attachments folder.
      const noAttachments = await exportRequest('md', [noteC.id]);
      expect(noAttachments.statusCode).toBe(200);
      expect(
        Object.keys(unzipSync(new Uint8Array(noAttachments.rawPayload))),
      ).toEqual(['notes.md']);

      // DOCX export.
      const docxResponse = await exportRequest('docx', [noteA.id, noteB.id]);
      expect(docxResponse.statusCode).toBe(200);
      const docxEntries = unzipSync(new Uint8Array(docxResponse.rawPayload));
      expect(docxEntries['notes.docx']).toBeDefined();
      expect(docxEntries['attachments/01_2025-02-05_notes.txt']).toBeDefined();
      const docxInner = unzipSync(docxEntries['notes.docx']!);
      expect(docxInner['word/document.xml']).toBeDefined();
      const documentXml = strFromU8(docxInner['word/document.xml']!);
      expect(documentXml).toContain('Employee Notes — Employee EXP-001');
      expect(documentXml).toContain('Shipped release');
      expect(documentXml).toContain('Follow up on release');
      expect(documentXml).toContain('Worked on');
      expect(documentXml).toContain('☐');
      expect(documentXml).toContain('Earlier note body');
      expect(documentXml).not.toContain('Excluded note body');
      const docxText = [
        ...documentXml.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/g),
      ]
        .map((match) => match[1])
        .join('');
      expect(docxText.indexOf('Note 1 — Feedback')).toBeLessThan(
        docxText.indexOf('Note 2 — Shipped release'),
      );

      // PDF export.
      const pdfResponse = await exportRequest('pdf', [noteA.id, noteB.id]);
      expect(pdfResponse.statusCode).toBe(200);
      const pdfEntries = unzipSync(new Uint8Array(pdfResponse.rawPayload));
      expect(pdfEntries['notes.pdf']).toBeDefined();
      const pdfBytes = pdfEntries['notes.pdf']!;
      expect(Buffer.from(pdfBytes.subarray(0, 5)).toString('utf8')).toBe(
        '%PDF-',
      );
      const { PDFParse } = await import('pdf-parse');
      const parser = new PDFParse({ data: new Uint8Array(pdfBytes) });
      try {
        const result = await parser.getText();
        const pdfText = result.text;
        expect(pdfText).toContain('Employee Notes — Employee EXP-001');
        expect(pdfText).toContain('Employee EXP-001');
        expect(pdfText).toContain('Shipped release');
        expect(pdfText).toContain('Earlier note body');
        expect(pdfText).toContain('Follow up on release');
        expect(pdfText).toContain('Priority: High');
        expect(pdfText).not.toContain('Excluded note body');
        expect(pdfText.indexOf('Note 1 — Feedback')).toBeLessThan(
          pdfText.indexOf('Note 2 — Shipped release'),
        );
      } finally {
        await parser.destroy().catch(() => undefined);
      }
    } finally {
      await app.close();
    }
  });
});

describe('bookmarks tool', () => {
  it('seeds bookmark types and manages types and categories with delete protection', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    const types = await app.inject({
      method: 'GET',
      url: '/api/tools/bookmarks/types',
    });
    expect(types.statusCode).toBe(200);
    expect(types.json().map((type: { name: string }) => type.name)).toEqual([
      'Internal Tool',
      'Confluence',
      'Website',
    ]);
    const websiteTypeId = types
      .json()
      .find((type: { name: string }) => type.name === 'Website').id as string;

    const initial = await app.inject({
      method: 'GET',
      url: '/api/tools/bookmarks/categories',
    });
    expect(initial.statusCode).toBe(200);
    expect(initial.json()).toHaveLength(1);
    expect(initial.json()[0]).toMatchObject({ name: 'General' });

    const created = await app.inject({
      method: 'POST',
      url: '/api/tools/bookmarks/categories',
      payload: { name: '  Documentation  ' },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json()).toMatchObject({ name: 'Documentation' });
    const documentationId = created.json().id as string;

    const duplicate = await app.inject({
      method: 'POST',
      url: '/api/tools/bookmarks/categories',
      payload: { name: 'documentation' },
    });
    expect(duplicate.statusCode).toBe(409);

    const blank = await app.inject({
      method: 'POST',
      url: '/api/tools/bookmarks/categories',
      payload: { name: '   ' },
    });
    expect(blank.statusCode).toBe(400);

    const createdType = await app.inject({
      method: 'POST',
      url: '/api/tools/bookmarks/types',
      payload: { name: '  Portal  ' },
    });
    expect(createdType.statusCode).toBe(201);
    expect(createdType.json()).toMatchObject({ name: 'Portal' });
    const portalTypeId = createdType.json().id as string;

    const duplicateType = await app.inject({
      method: 'POST',
      url: '/api/tools/bookmarks/types',
      payload: { name: 'portal' },
    });
    expect(duplicateType.statusCode).toBe(409);

    const blankType = await app.inject({
      method: 'POST',
      url: '/api/tools/bookmarks/types',
      payload: { name: '   ' },
    });
    expect(blankType.statusCode).toBe(400);

    const generalId = initial.json()[0].id as string;
    const bookmark = await app.inject({
      method: 'POST',
      url: '/api/tools/bookmarks',
      payload: {
        title: 'Team Handbook',
        url: 'https://example.com/handbook',
        typeId: websiteTypeId,
        categoryId: generalId,
      },
    });
    expect(bookmark.statusCode).toBe(201);
    expect(bookmark.json()).toMatchObject({
      typeId: websiteTypeId,
      typeName: 'Website',
    });

    const blockedCategoryDelete = await app.inject({
      method: 'DELETE',
      url: `/api/tools/bookmarks/categories/${generalId}`,
    });
    expect(blockedCategoryDelete.statusCode).toBe(409);

    const blockedTypeDelete = await app.inject({
      method: 'DELETE',
      url: `/api/tools/bookmarks/types/${websiteTypeId}`,
    });
    expect(blockedTypeDelete.statusCode).toBe(409);

    const deletedCategory = await app.inject({
      method: 'DELETE',
      url: `/api/tools/bookmarks/categories/${documentationId}`,
    });
    expect(deletedCategory.statusCode).toBe(204);

    const deletedType = await app.inject({
      method: 'DELETE',
      url: `/api/tools/bookmarks/types/${portalTypeId}`,
    });
    expect(deletedType.statusCode).toBe(204);

    const missingCategory = await app.inject({
      method: 'DELETE',
      url: `/api/tools/bookmarks/categories/${documentationId}`,
    });
    expect(missingCategory.statusCode).toBe(404);

    const missingType = await app.inject({
      method: 'DELETE',
      url: `/api/tools/bookmarks/types/${portalTypeId}`,
    });
    expect(missingType.statusCode).toBe(404);

    const categoryList = await app.inject({
      method: 'GET',
      url: '/api/tools/bookmarks/categories',
    });
    expect(
      categoryList.json().map((category: { name: string }) => category.name),
    ).toEqual(['General']);

    const typeList = await app.inject({
      method: 'GET',
      url: '/api/tools/bookmarks/types',
    });
    expect(typeList.json().map((type: { name: string }) => type.name)).toEqual([
      'Internal Tool',
      'Confluence',
      'Website',
    ]);

    await app.close();
  });

  it('creates, updates, favorites, filters tags, and deletes bookmarks', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    const categories = await app.inject({
      method: 'GET',
      url: '/api/tools/bookmarks/categories',
    });
    const generalId = categories.json()[0].id as string;
    const docs = await app.inject({
      method: 'POST',
      url: '/api/tools/bookmarks/categories',
      payload: { name: 'Docs' },
    });
    const docsId = docs.json().id as string;

    const types = await app.inject({
      method: 'GET',
      url: '/api/tools/bookmarks/types',
    });
    const confluenceTypeId = types
      .json()
      .find((type: { name: string }) => type.name === 'Confluence')
      .id as string;
    const websiteTypeId = types
      .json()
      .find((type: { name: string }) => type.name === 'Website')
      .id as string;
    const portal = await app.inject({
      method: 'POST',
      url: '/api/tools/bookmarks/types',
      payload: { name: 'Portal' },
    });
    const portalTypeId = portal.json().id as string;

    const tasks = await app.inject({
      method: 'POST',
      url: '/api/tools/bookmarks',
      payload: {
        title: 'Tasks',
        url: 'https://tools.example.com/tasks',
        typeId: portalTypeId,
        categoryId: generalId,
        loginType: 'ms_sso',
        tags: ['Daily', 'daily', '  Planning  '],
        favorite: true,
      },
    });
    expect(tasks.statusCode).toBe(201);
    expect(tasks.json()).toMatchObject({
      title: 'Tasks',
      url: 'https://tools.example.com/tasks',
      typeId: portalTypeId,
      typeName: 'Portal',
      categoryId: generalId,
      categoryName: 'General',
      loginType: 'ms_sso',
      tags: ['Daily', 'Planning'],
      favorite: true,
    });

    const wiki = await app.inject({
      method: 'POST',
      url: '/api/tools/bookmarks',
      payload: {
        title: 'Architecture Wiki',
        url: 'https://confluence.example.com/display/ARCH',
        typeId: confluenceTypeId,
        categoryId: docsId,
        tags: ['Reference'],
      },
    });
    expect(wiki.statusCode).toBe(201);
    expect(wiki.json()).toMatchObject({
      typeId: confluenceTypeId,
      typeName: 'Confluence',
      categoryName: 'Docs',
      loginType: 'normal_login',
      favorite: false,
    });
    const wikiId = wiki.json().id as string;

    const list = await app.inject({ method: 'GET', url: '/api/tools/bookmarks' });
    expect(list.statusCode).toBe(200);
    expect(list.json().map((bookmark: { title: string }) => bookmark.title)).toEqual([
      'Tasks',
      'Architecture Wiki',
    ]);

    const updated = await app.inject({
      method: 'PUT',
      url: `/api/tools/bookmarks/${wikiId}`,
      payload: {
        title: 'Architecture Handbook',
        typeId: websiteTypeId,
        categoryId: generalId,
        loginType: 'freeipa',
        tags: ['Reference', 'Engineering'],
        favorite: true,
      },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      title: 'Architecture Handbook',
      typeId: websiteTypeId,
      typeName: 'Website',
      categoryId: generalId,
      categoryName: 'General',
      loginType: 'freeipa',
      tags: ['Reference', 'Engineering'],
      favorite: true,
    });

    const unfavorited = await app.inject({
      method: 'PUT',
      url: `/api/tools/bookmarks/${tasks.json().id}`,
      payload: { favorite: false },
    });
    expect(unfavorited.statusCode).toBe(200);
    expect(unfavorited.json().favorite).toBe(false);
    expect(unfavorited.json().tags).toEqual(['Daily', 'Planning']);

    const missingUpdate = await app.inject({
      method: 'PUT',
      url: '/api/tools/bookmarks/missing',
      payload: { title: 'Nope' },
    });
    expect(missingUpdate.statusCode).toBe(404);

    const removed = await app.inject({
      method: 'DELETE',
      url: `/api/tools/bookmarks/${wikiId}`,
    });
    expect(removed.statusCode).toBe(204);

    const missingDelete = await app.inject({
      method: 'DELETE',
      url: `/api/tools/bookmarks/${wikiId}`,
    });
    expect(missingDelete.statusCode).toBe(404);

    const after = await app.inject({ method: 'GET', url: '/api/tools/bookmarks' });
    expect(after.json()).toHaveLength(1);
    expect(after.json()[0].title).toBe('Tasks');

    const deletedCategory = await app.inject({
      method: 'DELETE',
      url: `/api/tools/bookmarks/categories/${docsId}`,
    });
    expect(deletedCategory.statusCode).toBe(204);

    await app.close();
  });

  it('validates bookmark fields and blocks duplicate normalized URLs', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });

    const categories = await app.inject({
      method: 'GET',
      url: '/api/tools/bookmarks/categories',
    });
    const generalId = categories.json()[0].id as string;
    const types = await app.inject({
      method: 'GET',
      url: '/api/tools/bookmarks/types',
    });
    const internalToolTypeId = types
      .json()
      .find((type: { name: string }) => type.name === 'Internal Tool')
      .id as string;
    const websiteTypeId = types
      .json()
      .find((type: { name: string }) => type.name === 'Website')
      .id as string;

    const missingTitle = await app.inject({
      method: 'POST',
      url: '/api/tools/bookmarks',
      payload: {
        title: '   ',
        url: 'https://example.com',
        typeId: websiteTypeId,
        categoryId: generalId,
      },
    });
    expect(missingTitle.statusCode).toBe(400);

    const invalidType = await app.inject({
      method: 'POST',
      url: '/api/tools/bookmarks',
      payload: {
        title: 'Bad type',
        url: 'https://example.com',
        typeId: 'article',
        categoryId: generalId,
      },
    });
    expect(invalidType.statusCode).toBe(400);

    const invalidScheme = await app.inject({
      method: 'POST',
      url: '/api/tools/bookmarks',
      payload: {
        title: 'Bad scheme',
        url: 'ftp://example.com/file',
        typeId: websiteTypeId,
        categoryId: generalId,
      },
    });
    expect(invalidScheme.statusCode).toBe(400);

    const invalidToolUrl = await app.inject({
      method: 'POST',
      url: '/api/tools/bookmarks',
      payload: {
        title: 'Bad internal',
        url: '/tools/todos',
        typeId: internalToolTypeId,
        categoryId: generalId,
      },
    });
    expect(invalidToolUrl.statusCode).toBe(400);

    const invalidToolScheme = await app.inject({
      method: 'POST',
      url: '/api/tools/bookmarks',
      payload: {
        title: 'Bad external tool',
        url: 'ftp://tools.example.com/app',
        typeId: internalToolTypeId,
        categoryId: generalId,
      },
    });
    expect(invalidToolScheme.statusCode).toBe(400);

    const externalTool = await app.inject({
      method: 'POST',
      url: '/api/tools/bookmarks',
      payload: {
        title: 'External Tool',
        url: 'https://Toolbox.Example.com:443/app',
        typeId: internalToolTypeId,
        categoryId: generalId,
      },
    });
    expect(externalTool.statusCode).toBe(201);
    expect(externalTool.json()).toMatchObject({
      url: 'https://toolbox.example.com/app',
      typeId: internalToolTypeId,
      typeName: 'Internal Tool',
    });

    const duplicateExternalTool = await app.inject({
      method: 'POST',
      url: '/api/tools/bookmarks',
      payload: {
        title: 'External Tool Duplicate',
        url: 'https://toolbox.example.com/app',
        typeId: internalToolTypeId,
        categoryId: generalId,
      },
    });
    expect(duplicateExternalTool.statusCode).toBe(409);

    const missingCategory = await app.inject({
      method: 'POST',
      url: '/api/tools/bookmarks',
      payload: {
        title: 'Missing category',
        url: 'https://example.com',
        typeId: websiteTypeId,
        categoryId: 'missing-category',
      },
    });
    expect(missingCategory.statusCode).toBe(400);

    const created = await app.inject({
      method: 'POST',
      url: '/api/tools/bookmarks',
      payload: {
        title: 'Example',
        url: 'https://Example.com:443/docs',
        typeId: websiteTypeId,
        categoryId: generalId,
      },
    });
    expect(created.statusCode).toBe(201);
    expect(created.json().url).toBe('https://example.com/docs');

    const duplicateExternal = await app.inject({
      method: 'POST',
      url: '/api/tools/bookmarks',
      payload: {
        title: 'Duplicate',
        url: '  https://example.com/docs  ',
        typeId: websiteTypeId,
        categoryId: generalId,
      },
    });
    expect(duplicateExternal.statusCode).toBe(409);

    const sameBookmarkUpdate = await app.inject({
      method: 'PUT',
      url: `/api/tools/bookmarks/${created.json().id}`,
      payload: { title: 'Example Updated' },
    });
    expect(sameBookmarkUpdate.statusCode).toBe(200);

    const duplicateUpdate = await app.inject({
      method: 'PUT',
      url: `/api/tools/bookmarks/${externalTool.json().id}`,
      payload: { url: 'https://example.com/docs', typeId: websiteTypeId },
    });
    expect(duplicateUpdate.statusCode).toBe(409);

    const invalidTags = await app.inject({
      method: 'POST',
      url: '/api/tools/bookmarks',
      payload: {
        title: 'Too many tags',
        url: 'https://tags.example.com',
        typeId: websiteTypeId,
        categoryId: generalId,
        tags: Array.from({ length: 21 }, (_, index) => `tag-${index}`),
      },
    });
    expect(invalidTags.statusCode).toBe(400);

    const invalidLoginType = await app.inject({
      method: 'POST',
      url: '/api/tools/bookmarks',
      payload: {
        title: 'Bad login type',
        url: 'https://login.example.com',
        typeId: websiteTypeId,
        categoryId: generalId,
        loginType: 'magic-link',
      },
    });
    expect(invalidLoginType.statusCode).toBe(400);
    expect(invalidLoginType.json().message).toContain('Login type');

    const updatedLoginType = await app.inject({
      method: 'PUT',
      url: `/api/tools/bookmarks/${created.json().id}`,
      payload: { loginType: 'ms_sso' },
    });
    expect(updatedLoginType.statusCode).toBe(200);
    expect(updatedLoginType.json().loginType).toBe('ms_sso');

    await app.close();
  });

  it('fetches and caches bookmark favicons per origin', async () => {
    const dir = makeTempDir();
    const app = await buildApp({ dbPath: join(dir, 'test.db'), logger: false });
    const originalFetch = globalThis.fetch;

    try {
      const types = await app.inject({
        method: 'GET',
        url: '/api/tools/bookmarks/types',
      });
      const websiteTypeId = types
        .json()
        .find((type: { name: string }) => type.name === 'Website').id as string;
      const categories = await app.inject({
        method: 'GET',
        url: '/api/tools/bookmarks/categories',
      });
      const generalId = categories.json()[0].id as string;

      for (const payload of [
        {
          title: 'Internal Dashboard',
          url: 'https://favicon.example.com/dashboard',
        },
        {
          title: 'Bad Favicon',
          url: 'https://badfav.example.com/',
        },
        {
          title: 'HTML Icon',
          url: 'https://htmlfav.example.com/page',
        },
        {
          title: 'Fallback Icon',
          url: 'https://fallbackfav.example.com/',
        },
      ]) {
        const created = await app.inject({
          method: 'POST',
          url: '/api/tools/bookmarks',
          payload: {
            ...payload,
            typeId: websiteTypeId,
            categoryId: generalId,
          },
        });
        expect(created.statusCode).toBe(201);
      }

      const requests: string[] = [];
      const iconBytes = new Uint8Array([0, 0, 1, 0, 1, 2, 3, 4]);
      const pngBytes = new Uint8Array([
        0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4,
      ]);
      globalThis.fetch = (async (input: string | URL | Request) => {
        const url =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.href
              : input.url;
        requests.push(url);
        if (url === 'https://favicon.example.com/favicon.ico') {
          return new Response(Buffer.from(iconBytes), {
            status: 200,
            headers: { 'content-type': 'image/x-icon' },
          });
        }
        if (url === 'https://badfav.example.com/favicon.ico') {
          return new Response('<html>Not a favicon</html>', {
            status: 200,
            headers: { 'content-type': 'text/html' },
          });
        }
        if (url === 'https://badfav.example.com/') {
          return new Response('<html><head><title>Bad</title></head></html>', {
            status: 200,
            headers: { 'content-type': 'text/html' },
          });
        }
        if (url === 'https://htmlfav.example.com/favicon.ico') {
          return new Response('missing', { status: 404 });
        }
        if (url === 'https://htmlfav.example.com/') {
          return new Response(
            '<html><head><link rel="icon" href="/assets/icon.png"></head></html>',
            {
              status: 200,
              headers: { 'content-type': 'text/html; charset=utf-8' },
            },
          );
        }
        if (url === 'https://htmlfav.example.com/assets/icon.png') {
          return new Response(Buffer.from(pngBytes), {
            status: 200,
            headers: { 'content-type': 'image/png' },
          });
        }
        if (url === 'https://fallbackfav.example.com/favicon.ico') {
          return new Response('not found', { status: 404 });
        }
        if (url === 'https://fallbackfav.example.com/') {
          return new Response(
            `<html><head>
              <link rel="icon" href="data:image/png;base64,AAAA">
              <link rel="icon" href="not-an-icon.txt">
              <link rel="apple-touch-icon" href="icons/touch.png">
            </head></html>`,
            {
              status: 200,
              headers: { 'content-type': 'text/html' },
            },
          );
        }
        if (url === 'https://fallbackfav.example.com/not-an-icon.txt') {
          return new Response('plain text', {
            status: 200,
            headers: { 'content-type': 'text/plain' },
          });
        }
        if (url === 'https://fallbackfav.example.com/icons/touch.png') {
          return new Response(Buffer.from(pngBytes), {
            status: 200,
            headers: { 'content-type': 'image/png' },
          });
        }
        throw new Error(`Unexpected fetch: ${url}`);
      }) as typeof fetch;

      const faviconUrl = (origin: string) =>
        `/api/tools/bookmarks/favicon?url=${encodeURIComponent(origin)}`;

      const first = await app.inject({
        method: 'GET',
        url: faviconUrl('https://favicon.example.com'),
      });
      expect(first.statusCode).toBe(200);
      expect(first.headers['content-type']).toContain('image/x-icon');
      expect(first.headers['cache-control']).toContain('max-age=86400');
      expect(Buffer.from(first.rawPayload)).toEqual(Buffer.from(iconBytes));

      const second = await app.inject({
        method: 'GET',
        url: faviconUrl('https://favicon.example.com'),
      });
      expect(second.statusCode).toBe(200);
      expect(Buffer.from(second.rawPayload)).toEqual(Buffer.from(iconBytes));
      expect(
        requests.filter((url) => url.includes('favicon.example.com')),
      ).toHaveLength(1);

      const fullUrlLookup = await app.inject({
        method: 'GET',
        url: faviconUrl('https://favicon.example.com/dashboard'),
      });
      expect(fullUrlLookup.statusCode).toBe(200);
      expect(
        requests.filter((url) => url.includes('favicon.example.com')),
      ).toHaveLength(1);

      app.db
        .prepare(
          "UPDATE bookmark_favicons SET fetched_at = '2020-01-01T00:00:00.000Z' WHERE origin = ?",
        )
        .run('https://favicon.example.com');
      const oldCached = await app.inject({
        method: 'GET',
        url: faviconUrl('https://favicon.example.com'),
      });
      expect(oldCached.statusCode).toBe(200);
      expect(Buffer.from(oldCached.rawPayload)).toEqual(Buffer.from(iconBytes));
      expect(
        requests.filter((url) => url.includes('favicon.example.com')),
      ).toHaveLength(1);

      const htmlFirst = await app.inject({
        method: 'GET',
        url: faviconUrl('https://htmlfav.example.com'),
      });
      expect(htmlFirst.statusCode).toBe(200);
      expect(htmlFirst.headers['content-type']).toContain('image/png');
      expect(Buffer.from(htmlFirst.rawPayload)).toEqual(Buffer.from(pngBytes));
      expect(
        requests.filter((url) => url.includes('htmlfav.example.com')),
      ).toEqual([
        'https://htmlfav.example.com/favicon.ico',
        'https://htmlfav.example.com/',
        'https://htmlfav.example.com/assets/icon.png',
      ]);
      const htmlSecond = await app.inject({
        method: 'GET',
        url: faviconUrl('https://htmlfav.example.com'),
      });
      expect(htmlSecond.statusCode).toBe(200);
      expect(Buffer.from(htmlSecond.rawPayload)).toEqual(Buffer.from(pngBytes));
      expect(
        requests.filter((url) => url.includes('htmlfav.example.com')),
      ).toHaveLength(3);

      const fallback = await app.inject({
        method: 'GET',
        url: faviconUrl('https://fallbackfav.example.com'),
      });
      expect(fallback.statusCode).toBe(200);
      expect(fallback.headers['content-type']).toContain('image/png');
      expect(Buffer.from(fallback.rawPayload)).toEqual(Buffer.from(pngBytes));
      expect(
        requests.filter((url) => url.includes('fallbackfav.example.com')),
      ).toEqual([
        'https://fallbackfav.example.com/favicon.ico',
        'https://fallbackfav.example.com/',
        'https://fallbackfav.example.com/not-an-icon.txt',
        'https://fallbackfav.example.com/icons/touch.png',
      ]);

      const unknown = await app.inject({
        method: 'GET',
        url: faviconUrl('https://unknown.example.com'),
      });
      expect(unknown.statusCode).toBe(404);
      expect(
        requests.some((url) => url.includes('unknown.example.com')),
      ).toBe(false);

      const invalid = await app.inject({
        method: 'GET',
        url: faviconUrl('ftp://favicon.example.com'),
      });
      expect(invalid.statusCode).toBe(404);

      const badFirst = await app.inject({
        method: 'GET',
        url: faviconUrl('https://badfav.example.com'),
      });
      expect(badFirst.statusCode).toBe(404);
      const badSecond = await app.inject({
        method: 'GET',
        url: faviconUrl('https://badfav.example.com'),
      });
      expect(badSecond.statusCode).toBe(404);
      expect(
        requests.filter((url) => url.includes('badfav.example.com')),
      ).toEqual([
        'https://badfav.example.com/favicon.ico',
        'https://badfav.example.com/',
      ]);

      const stored = app.db
        .prepare(
          'SELECT status, mime_type, data FROM bookmark_favicons WHERE origin = ?',
        )
        .get('https://favicon.example.com') as
        | { status: string; mime_type: string; data: Uint8Array }
        | undefined;
      expect(stored?.status).toBe('ok');
      expect(stored?.mime_type).toBe('image/x-icon');
      expect(Buffer.from(stored!.data)).toEqual(Buffer.from(iconBytes));

      const storedMissing = app.db
        .prepare(
          'SELECT status FROM bookmark_favicons WHERE origin = ?',
        )
        .get('https://badfav.example.com') as
        | { status: string }
        | undefined;
      expect(storedMissing?.status).toBe('missing');
    } finally {
      globalThis.fetch = originalFetch;
      await app.close();
    }
  });
});

import type { DatabaseSync } from 'node:sqlite';
import type {
  DeepSeekSettings,
  UpdateDeepSeekSettingsRequest,
} from '@supertools/shared';
import {
  AiError,
  maskApiKey,
  normalizeApiKey,
  normalizeBaseUrl,
} from './settings.ts';

export interface StoredDeepSeekSettings {
  baseUrl: string;
  apiKey: string | null;
  model: string;
  updatedAt: string;
}

const DEFAULT_BASE_URL = 'https://api.deepseek.com';
const DEFAULT_MODEL = 'deepseek-chat';
const MAX_MODEL_LENGTH = 200;

interface DeepSeekSettingsRow {
  base_url: string;
  api_key: string | null;
  model: string;
  updated_at: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizeDeepSeekModel(value: unknown): string {
  if (typeof value !== 'string') {
    throw new AiError(400, 'DeepSeek model is required.');
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new AiError(400, 'DeepSeek model is required.');
  }
  if (trimmed.length > MAX_MODEL_LENGTH) {
    throw new AiError(
      400,
      'DeepSeek model must be 200 characters or fewer.',
    );
  }
  return trimmed;
}

export function getStoredDeepSeekSettings(
  db: DatabaseSync,
): StoredDeepSeekSettings | undefined {
  const row = db
    .prepare(
      'SELECT base_url, api_key, model, updated_at FROM deepseek_settings WHERE id = 1',
    )
    .get() as unknown as DeepSeekSettingsRow | undefined;
  if (!row) {
    return undefined;
  }
  return {
    baseUrl: row.base_url,
    apiKey: row.api_key,
    model: row.model,
    updatedAt: row.updated_at,
  };
}

export function toDeepSeekSettings(
  stored: StoredDeepSeekSettings | undefined,
): DeepSeekSettings {
  return {
    baseUrl: stored?.baseUrl ?? DEFAULT_BASE_URL,
    apiKeyConfigured: Boolean(stored?.apiKey),
    apiKeyMasked: maskApiKey(stored?.apiKey ?? null),
    model: stored?.model ?? DEFAULT_MODEL,
    configured: stored !== undefined,
    updatedAt: stored?.updatedAt ?? null,
  };
}

export function saveDeepSeekSettings(
  db: DatabaseSync,
  input: unknown,
): StoredDeepSeekSettings {
  if (!isRecord(input)) {
    throw new AiError(400, 'DeepSeek settings must be an object.');
  }
  const body = input as Partial<UpdateDeepSeekSettingsRequest>;
  const baseUrl = normalizeBaseUrl(body.baseUrl);
  const model = normalizeDeepSeekModel(body.model);
  const existing = getStoredDeepSeekSettings(db);

  let apiKey: string | null;
  if (body.clearApiKey === true) {
    apiKey = null;
  } else if (typeof body.apiKey === 'string' && body.apiKey.trim().length > 0) {
    apiKey = normalizeApiKey(body.apiKey);
  } else {
    apiKey = existing?.apiKey ?? null;
  }

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO deepseek_settings (id, base_url, api_key, model, updated_at)
     VALUES (1, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       base_url = excluded.base_url,
       api_key = excluded.api_key,
       model = excluded.model,
       updated_at = excluded.updated_at`,
  ).run(baseUrl, apiKey, model, now);

  return {
    baseUrl,
    apiKey,
    model,
    updatedAt: now,
  };
}

export function resolveDeepSeekTestSettings(
  db: DatabaseSync,
  input: unknown,
): StoredDeepSeekSettings {
  if (input !== undefined && input !== null && !isRecord(input)) {
    throw new AiError(400, 'DeepSeek settings must be an object.');
  }
  const body = (input ?? {}) as Record<string, unknown>;
  const existing = getStoredDeepSeekSettings(db);
  const baseUrl =
    typeof body.baseUrl === 'string' && body.baseUrl.trim().length > 0
      ? normalizeBaseUrl(body.baseUrl)
      : existing?.baseUrl ?? DEFAULT_BASE_URL;
  const model =
    typeof body.model === 'string' && body.model.trim().length > 0
      ? normalizeDeepSeekModel(body.model)
      : existing?.model ?? DEFAULT_MODEL;
  let apiKey: string | null;
  if (body.clearApiKey === true) {
    apiKey = null;
  } else if (typeof body.apiKey === 'string' && body.apiKey.trim().length > 0) {
    apiKey = normalizeApiKey(body.apiKey);
  } else {
    apiKey = existing?.apiKey ?? null;
  }
  return {
    baseUrl,
    apiKey,
    model,
    updatedAt: existing?.updatedAt ?? new Date().toISOString(),
  };
}

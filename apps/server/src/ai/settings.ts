import type { DatabaseSync } from 'node:sqlite';
import type { AiSettings, UpdateAiSettingsRequest } from '@supertools/shared';

export class AiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'AiError';
    this.status = status;
  }
}

export interface StoredAiSettings {
  baseUrl: string;
  apiKey: string | null;
  embeddingModel: string;
  aiModel: string | null;
  updatedAt: string;
}

const DEFAULT_BASE_URL = 'https://openrouter.ai/api/v1';
const DEFAULT_EMBEDDING_MODEL = 'text-embedding-3-small';
export const DEFAULT_AI_MODEL = 'gpt-4o-mini';
const MAX_URL_LENGTH = 500;
const MAX_API_KEY_LENGTH = 500;
const MAX_MODEL_LENGTH = 200;

interface AiSettingsRow {
  base_url: string;
  api_key: string | null;
  embedding_model: string;
  ai_model: string | null;
  updated_at: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function getStoredAiSettings(
  db: DatabaseSync,
): StoredAiSettings | undefined {
  const row = db
    .prepare(
      'SELECT base_url, api_key, embedding_model, ai_model, updated_at FROM ai_settings WHERE id = 1',
    )
    .get() as unknown as AiSettingsRow | undefined;
  if (!row) {
    return undefined;
  }
  return {
    baseUrl: row.base_url,
    apiKey: row.api_key,
    embeddingModel: row.embedding_model,
    aiModel: row.ai_model,
    updatedAt: row.updated_at,
  };
}

export function normalizeBaseUrl(value: unknown): string {
  if (typeof value !== 'string') {
    throw new AiError(400, 'Base URL is required.');
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new AiError(400, 'Base URL is required.');
  }
  if (trimmed.length > MAX_URL_LENGTH) {
    throw new AiError(400, 'Base URL must be 500 characters or fewer.');
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new AiError(400, 'Enter a valid Base URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AiError(400, 'Base URL must start with http:// or https://.');
  }
  return trimmed.replace(/\/+$/, '');
}

export function normalizeEmbeddingModel(value: unknown): string {
  if (typeof value !== 'string') {
    throw new AiError(400, 'Embedding model is required.');
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new AiError(400, 'Embedding model is required.');
  }
  if (trimmed.length > MAX_MODEL_LENGTH) {
    throw new AiError(400, 'Embedding model must be 200 characters or fewer.');
  }
  return trimmed;
}

export function normalizeAiModel(value: unknown): string {
  if (typeof value !== 'string') {
    throw new AiError(400, 'AI model is required.');
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new AiError(400, 'AI model is required.');
  }
  if (trimmed.length > MAX_MODEL_LENGTH) {
    throw new AiError(400, 'AI model must be 200 characters or fewer.');
  }
  return trimmed;
}

export function normalizeApiKey(value: unknown): string | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new AiError(400, 'API key must be text.');
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (trimmed.length > MAX_API_KEY_LENGTH) {
    throw new AiError(400, 'API key must be 500 characters or fewer.');
  }
  return trimmed;
}

export function maskApiKey(apiKey: string | null): string | null {
  if (!apiKey) {
    return null;
  }
  if (apiKey.length <= 4) {
    return '••••';
  }
  return `••••${apiKey.slice(-4)}`;
}

export function toAiSettings(
  stored: StoredAiSettings | undefined,
  legacyChatModel?: string | null,
): AiSettings {
  return {
    baseUrl: stored?.baseUrl ?? DEFAULT_BASE_URL,
    apiKeyConfigured: Boolean(stored?.apiKey),
    apiKeyMasked: maskApiKey(stored?.apiKey ?? null),
    embeddingModel: stored?.embeddingModel ?? DEFAULT_EMBEDDING_MODEL,
    aiModel: stored?.aiModel ?? legacyChatModel ?? DEFAULT_AI_MODEL,
    configured: stored !== undefined,
    updatedAt: stored?.updatedAt ?? null,
  };
}

export function saveAiSettings(
  db: DatabaseSync,
  input: unknown,
): StoredAiSettings {
  if (!isRecord(input)) {
    throw new AiError(400, 'AI settings must be an object.');
  }
  const body = input as Partial<UpdateAiSettingsRequest>;
  const baseUrl = normalizeBaseUrl(body.baseUrl);
  const embeddingModel = normalizeEmbeddingModel(body.embeddingModel);
  const existing = getStoredAiSettings(db);
  const aiModel =
    body.aiModel !== undefined && body.aiModel !== null
      ? normalizeAiModel(body.aiModel)
      : existing?.aiModel ?? null;

  let apiKey: string | null;
  if (body.clearApiKey === true) {
    apiKey = null;
  } else if (typeof body.apiKey === 'string' && body.apiKey.trim().length > 0) {
    apiKey = normalizeApiKey(body.apiKey);
  } else if (body.apiKey === undefined || body.apiKey === null) {
    apiKey = existing?.apiKey ?? null;
  } else {
    apiKey = existing?.apiKey ?? null;
  }

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO ai_settings (id, base_url, api_key, embedding_model, ai_model, updated_at)
     VALUES (1, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       base_url = excluded.base_url,
       api_key = excluded.api_key,
       embedding_model = excluded.embedding_model,
       ai_model = excluded.ai_model,
       updated_at = excluded.updated_at`,
  ).run(baseUrl, apiKey, embeddingModel, aiModel, now);

  return {
    baseUrl,
    apiKey,
    embeddingModel,
    aiModel,
    updatedAt: now,
  };
}

export function resolveTestSettings(
  db: DatabaseSync,
  input: unknown,
): StoredAiSettings {
  if (input !== undefined && input !== null && !isRecord(input)) {
    throw new AiError(400, 'AI settings must be an object.');
  }
  const body = (input ?? {}) as Record<string, unknown>;
  const existing = getStoredAiSettings(db);
  const baseUrl =
    typeof body.baseUrl === 'string' && body.baseUrl.trim().length > 0
      ? normalizeBaseUrl(body.baseUrl)
      : existing?.baseUrl ?? DEFAULT_BASE_URL;
  const embeddingModel =
    typeof body.embeddingModel === 'string' &&
    body.embeddingModel.trim().length > 0
      ? normalizeEmbeddingModel(body.embeddingModel)
      : existing?.embeddingModel ?? DEFAULT_EMBEDDING_MODEL;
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
    embeddingModel,
    aiModel: existing?.aiModel ?? null,
    updatedAt: existing?.updatedAt ?? new Date().toISOString(),
  };
}

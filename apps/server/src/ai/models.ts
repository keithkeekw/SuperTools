import type { DatabaseSync } from 'node:sqlite';
import { HTTP_BODY_LIMITS, readResponseTextLimited } from '../http.ts';
import type {
  AiModelScope,
  RetrieveAiModelsRequest,
} from '@supertools/shared';
import {
  AiError,
  getStoredAiSettings,
  normalizeApiKey,
  normalizeBaseUrl,
} from './settings.ts';
import { getStoredDeepSeekSettings } from './deepseek.ts';
import { getStoredAiChatSettings } from './chat-settings.ts';

const REQUEST_TIMEOUT_MS = 30_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sanitizeMessage(message: string, apiKey: string | null): string {
  let result = message;
  if (apiKey && apiKey.length > 0) {
    result = result.split(apiKey).join('[redacted]');
  }
  result = result.replace(/\s+/g, ' ').trim();
  if (result.length > 300) {
    result = `${result.slice(0, 300)}…`;
  }
  return result;
}

function parseProviderDetail(body: unknown): string | null {
  if (!isRecord(body)) {
    return null;
  }
  if (typeof body.error === 'string') {
    return body.error;
  }
  if (
    typeof body.error === 'object' &&
    body.error !== null &&
    typeof (body.error as { message?: unknown }).message === 'string'
  ) {
    return (body.error as { message: string }).message;
  }
  if (typeof body.message === 'string') {
    return body.message;
  }
  return null;
}

function normalizeScope(value: unknown): AiModelScope {
  if (value === 'embeddings' || value === 'deepseek' || value === 'chat') {
    return value;
  }
  throw new AiError(400, 'Model scope must be embeddings, deepseek, or chat.');
}

function savedApiKeyForScope(
  db: DatabaseSync,
  scope: AiModelScope,
): string | null {
  if (scope === 'embeddings') {
    const row = db
      .prepare('SELECT api_key FROM ai_settings WHERE id = 1')
      .get() as { api_key: string | null } | undefined;
    return row?.api_key ?? null;
  }
  if (scope === 'deepseek') {
    return getStoredDeepSeekSettings(db)?.apiKey ?? null;
  }
  const aiSettings = getStoredAiSettings(db);
  if (aiSettings) {
    return aiSettings.apiKey;
  }
  return getStoredAiChatSettings(db)?.openaiApiKey ?? null;
}

function resolveApiKey(
  db: DatabaseSync,
  input: RetrieveAiModelsRequest,
  scope: AiModelScope,
): string | null {
  if (typeof input.apiKey === 'string' && input.apiKey.trim().length > 0) {
    return normalizeApiKey(input.apiKey);
  }
  if (input.apiKey !== undefined && input.apiKey !== null && typeof input.apiKey !== 'string') {
    throw new AiError(400, 'API key must be text.');
  }
  if (input.useSavedApiKey === false) {
    return null;
  }
  return savedApiKeyForScope(db, scope);
}

export async function retrieveAiModels(
  db: DatabaseSync,
  input: unknown,
): Promise<string[]> {
  if (!isRecord(input)) {
    throw new AiError(400, 'Model retrieval details must be an object.');
  }
  const body = input as Partial<RetrieveAiModelsRequest>;
  const scope = normalizeScope(body.scope);
  const baseUrl = normalizeBaseUrl(body.baseUrl);
  const apiKey = resolveApiKey(db, body as RetrieveAiModelsRequest, scope);

  const url = `${baseUrl.replace(/\/+$/, '')}/models`;
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new AiError(502, 'Model list request timed out.');
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new AiError(
      502,
      `Unable to reach model provider: ${sanitizeMessage(message, apiKey)}`,
    );
  }

  let responseBody: unknown = null;
  const text =
    (await readResponseTextLimited(
      response,
      HTTP_BODY_LIMITS.providerJson,
    )) ?? '';
  if (text.length > 0) {
    try {
      responseBody = JSON.parse(text);
    } catch {
      responseBody = null;
    }
  }

  if (!response.ok) {
    const detail = parseProviderDetail(responseBody) ?? response.statusText ?? '';
    const suffix = detail ? `: ${sanitizeMessage(detail, apiKey)}` : '';
    throw new AiError(
      502,
      `Model provider returned HTTP ${response.status}${suffix}`,
    );
  }

  if (!isRecord(responseBody) || !Array.isArray(responseBody.data)) {
    throw new AiError(502, 'Model provider returned an unexpected response.');
  }

  const modelIds = new Set<string>();
  for (const item of responseBody.data) {
    if (isRecord(item) && typeof item.id === 'string') {
      const id = item.id.trim();
      if (id.length > 0) {
        modelIds.add(id);
      }
    }
  }

  return [...modelIds].sort((left, right) =>
    left.localeCompare(right, undefined, { sensitivity: 'base' }),
  );
}

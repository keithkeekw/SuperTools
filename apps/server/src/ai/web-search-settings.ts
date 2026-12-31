import type { DatabaseSync } from 'node:sqlite';
import type {
  TestWebSearchSettingsRequest,
  UpdateWebSearchSettingsRequest,
  WebSearchProvider,
  WebSearchSettings,
} from '@supertools/shared';
import {
  AiError,
  maskApiKey,
  normalizeApiKey,
  normalizeBaseUrl,
} from './settings.ts';

export interface StoredWebSearchSettings {
  provider: WebSearchProvider;
  baseUrl: string;
  apiKey: string | null;
  updatedAt: string;
}

export const DEFAULT_WEB_SEARCH_BASE_URL = 'https://api.tavily.com';
export const DEFAULT_FIRECRAWL_BASE_URL = 'https://api.firecrawl.dev';

export function defaultWebSearchBaseUrl(provider: WebSearchProvider): string {
  return provider === 'firecrawl'
    ? DEFAULT_FIRECRAWL_BASE_URL
    : DEFAULT_WEB_SEARCH_BASE_URL;
}

const WEB_SEARCH_PROVIDERS: readonly WebSearchProvider[] = [
  'tavily',
  'firecrawl',
];

function normalizeProvider(
  value: unknown,
  fallback: WebSearchProvider,
): WebSearchProvider {
  if (value === undefined || value === null) {
    return fallback;
  }
  if (
    typeof value !== 'string' ||
    !WEB_SEARCH_PROVIDERS.includes(value as WebSearchProvider)
  ) {
    throw new AiError(400, 'Web search provider must be tavily or firecrawl.');
  }
  return value as WebSearchProvider;
}

interface WebSearchSettingsRow {
  provider: WebSearchProvider;
  base_url: string;
  api_key: string | null;
  updated_at: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function getStoredWebSearchSettings(
  db: DatabaseSync,
): StoredWebSearchSettings | undefined {
  const row = db
    .prepare(
      'SELECT provider, base_url, api_key, updated_at FROM web_search_settings WHERE id = 1',
    )
    .get() as unknown as WebSearchSettingsRow | undefined;
  if (!row) {
    return undefined;
  }
  return {
    provider: row.provider === 'firecrawl' ? 'firecrawl' : 'tavily',
    baseUrl: row.base_url,
    apiKey: row.api_key,
    updatedAt: row.updated_at,
  };
}

export function toWebSearchSettings(
  stored: StoredWebSearchSettings | undefined,
): WebSearchSettings {
  const provider = stored?.provider ?? 'tavily';
  return {
    provider,
    baseUrl: stored?.baseUrl ?? defaultWebSearchBaseUrl(provider),
    apiKeyConfigured: Boolean(stored?.apiKey),
    apiKeyMasked: maskApiKey(stored?.apiKey ?? null),
    configured: Boolean(stored?.apiKey),
    updatedAt: stored?.updatedAt ?? null,
  };
}

export function saveWebSearchSettings(
  db: DatabaseSync,
  input: unknown,
): StoredWebSearchSettings {
  if (!isRecord(input)) {
    throw new AiError(400, 'Web search settings must be an object.');
  }
  const body = input as Partial<UpdateWebSearchSettingsRequest>;
  const existing = getStoredWebSearchSettings(db);
  const provider = normalizeProvider(
    body.provider,
    existing?.provider ?? 'tavily',
  );
  const sameProvider = existing?.provider === provider;
  const baseUrl = normalizeBaseUrl(
    typeof body.baseUrl === 'string' && body.baseUrl.trim().length > 0
      ? body.baseUrl
      : sameProvider && existing
        ? existing.baseUrl
        : defaultWebSearchBaseUrl(provider),
  );
  let apiKey: string | null;
  if (body.clearApiKey === true) {
    apiKey = null;
  } else if (typeof body.apiKey === 'string' && body.apiKey.trim().length > 0) {
    apiKey = normalizeApiKey(body.apiKey);
  } else {
    apiKey = sameProvider ? existing?.apiKey ?? null : null;
  }
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO web_search_settings (id, provider, base_url, api_key, updated_at)
     VALUES (1, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       provider = excluded.provider,
       base_url = excluded.base_url,
       api_key = excluded.api_key,
       updated_at = excluded.updated_at`,
  ).run(provider, baseUrl, apiKey, now);
  return { provider, baseUrl, apiKey, updatedAt: now };
}

export function resolveWebSearchTestSettings(
  db: DatabaseSync,
  input: unknown,
): StoredWebSearchSettings {
  if (input !== undefined && input !== null && !isRecord(input)) {
    throw new AiError(400, 'Web search settings must be an object.');
  }
  const body = (input ?? {}) as Partial<TestWebSearchSettingsRequest>;
  const existing = getStoredWebSearchSettings(db);
  const provider = normalizeProvider(
    body.provider,
    existing?.provider ?? 'tavily',
  );
  const sameProvider = existing?.provider === provider;
  const baseUrl =
    typeof body.baseUrl === 'string' && body.baseUrl.trim().length > 0
      ? normalizeBaseUrl(body.baseUrl)
      : sameProvider && existing
        ? existing.baseUrl
        : defaultWebSearchBaseUrl(provider);
  let apiKey: string | null;
  if (body.clearApiKey === true) {
    apiKey = null;
  } else if (typeof body.apiKey === 'string' && body.apiKey.trim().length > 0) {
    apiKey = normalizeApiKey(body.apiKey);
  } else {
    apiKey = sameProvider ? existing?.apiKey ?? null : null;
  }
  const providerName = provider === 'firecrawl' ? 'Firecrawl' : 'Tavily';
  if (!apiKey) {
    throw new AiError(400, `Enter a ${providerName} API key first.`);
  }
  return {
    provider,
    baseUrl,
    apiKey,
    updatedAt: existing?.updatedAt ?? new Date().toISOString(),
  };
}

export function resolveWebSearchSettings(
  db: DatabaseSync,
): StoredWebSearchSettings {
  const stored = getStoredWebSearchSettings(db);
  if (!stored || !stored.apiKey) {
    throw new AiError(
      400,
      'Web Search is not configured. Configure Settings → AI → Web Search or turn off Web for this chat.',
    );
  }
  return stored;
}

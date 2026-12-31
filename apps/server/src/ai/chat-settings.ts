import type { DatabaseSync } from 'node:sqlite';
import type {
  AiChatProvider,
  AiChatSettings,
  UpdateAiChatSettingsRequest,
} from '@supertools/shared';
import {
  AiError,
  DEFAULT_AI_MODEL,
  getStoredAiSettings,
  maskApiKey,
  normalizeApiKey,
  normalizeBaseUrl,
} from './settings.ts';
import { getStoredDeepSeekSettings } from './deepseek.ts';

export interface StoredAiChatSettings {
  provider: AiChatProvider;
  openaiBaseUrl: string;
  openaiApiKey: string | null;
  openaiChatModel: string;
  updatedAt: string;
}

export interface ResolvedChatProvider {
  provider: AiChatProvider;
  baseUrl: string;
  apiKey: string | null;
  model: string;
}

const DEFAULT_PROVIDER: AiChatProvider = 'deepseek';
const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_OPENAI_CHAT_MODEL = 'gpt-4o-mini';
const MAX_MODEL_LENGTH = 200;

interface AiChatSettingsRow {
  provider: AiChatProvider;
  openai_base_url: string;
  openai_api_key: string | null;
  openai_chat_model: string;
  updated_at: string;
}

interface EffectiveOpenAiChatConfig {
  baseUrl: string;
  apiKey: string | null;
  chatModel: string;
  configured: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasLegacyOpenAiChatConfig(stored: StoredAiChatSettings): boolean {
  return (
    stored.openaiApiKey !== null ||
    stored.openaiBaseUrl !== DEFAULT_OPENAI_BASE_URL ||
    stored.openaiChatModel !== DEFAULT_OPENAI_CHAT_MODEL
  );
}

function resolveEffectiveOpenAiChatConfig(
  db: DatabaseSync,
  stored: StoredAiChatSettings | undefined,
): EffectiveOpenAiChatConfig {
  const aiSettings = getStoredAiSettings(db);
  if (aiSettings) {
    return {
      baseUrl: aiSettings.baseUrl,
      apiKey: aiSettings.apiKey,
      chatModel:
        aiSettings.aiModel ??
        stored?.openaiChatModel ??
        DEFAULT_AI_MODEL,
      configured: true,
    };
  }
  if (stored && hasLegacyOpenAiChatConfig(stored)) {
    return {
      baseUrl: stored.openaiBaseUrl,
      apiKey: stored.openaiApiKey,
      chatModel: stored.openaiChatModel,
      configured: true,
    };
  }
  return {
    baseUrl: stored?.openaiBaseUrl ?? DEFAULT_OPENAI_BASE_URL,
    apiKey: stored?.openaiApiKey ?? null,
    chatModel: stored?.openaiChatModel ?? DEFAULT_AI_MODEL,
    configured: false,
  };
}

export function normalizeChatProvider(value: unknown): AiChatProvider {
  if (value === 'deepseek' || value === 'openai_compatible') {
    return value;
  }
  throw new AiError(
    400,
    'Chat provider must be deepseek or openai_compatible.',
  );
}

export function normalizeOpenAiChatModel(value: unknown): string {
  if (typeof value !== 'string') {
    throw new AiError(400, 'Chat model is required.');
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new AiError(400, 'Chat model is required.');
  }
  if (trimmed.length > MAX_MODEL_LENGTH) {
    throw new AiError(400, 'Chat model must be 200 characters or fewer.');
  }
  return trimmed;
}

export function getStoredAiChatSettings(
  db: DatabaseSync,
): StoredAiChatSettings | undefined {
  const row = db
    .prepare(
      `SELECT provider, openai_base_url, openai_api_key,
              openai_chat_model, updated_at
       FROM ai_chat_settings WHERE id = 1`,
    )
    .get() as unknown as AiChatSettingsRow | undefined;
  if (!row) {
    return undefined;
  }
  return {
    provider: row.provider,
    openaiBaseUrl: row.openai_base_url,
    openaiApiKey: row.openai_api_key,
    openaiChatModel: row.openai_chat_model,
    updatedAt: row.updated_at,
  };
}

export function toAiChatSettings(
  db: DatabaseSync,
  stored: StoredAiChatSettings | undefined,
): AiChatSettings {
  const openai = resolveEffectiveOpenAiChatConfig(db, stored);
  return {
    provider: stored?.provider ?? DEFAULT_PROVIDER,
    deepseekConfigured: getStoredDeepSeekSettings(db) !== undefined,
    openaiCompatible: {
      baseUrl: openai.baseUrl,
      apiKeyConfigured: Boolean(openai.apiKey),
      apiKeyMasked: maskApiKey(openai.apiKey),
      chatModel: openai.chatModel,
      configured: openai.configured,
    },
    updatedAt: stored?.updatedAt ?? null,
  };
}

export function saveAiChatSettings(
  db: DatabaseSync,
  input: unknown,
): StoredAiChatSettings {
  if (!isRecord(input)) {
    throw new AiError(400, 'Chat settings must be an object.');
  }
  const body = input as Partial<UpdateAiChatSettingsRequest>;
  const provider = normalizeChatProvider(body.provider);
  const existing = getStoredAiChatSettings(db);
  const openaiBaseUrl =
    body.openaiBaseUrl !== undefined
      ? normalizeBaseUrl(body.openaiBaseUrl)
      : existing?.openaiBaseUrl ?? DEFAULT_OPENAI_BASE_URL;
  const openaiChatModel =
    body.openaiChatModel !== undefined
      ? normalizeOpenAiChatModel(body.openaiChatModel)
      : existing?.openaiChatModel ?? DEFAULT_OPENAI_CHAT_MODEL;

  let openaiApiKey: string | null;
  if (body.clearOpenaiApiKey === true) {
    openaiApiKey = null;
  } else if (
    typeof body.openaiApiKey === 'string' &&
    body.openaiApiKey.trim().length > 0
  ) {
    openaiApiKey = normalizeApiKey(body.openaiApiKey);
  } else {
    openaiApiKey = existing?.openaiApiKey ?? null;
  }

  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO ai_chat_settings (
       id, provider, openai_base_url, openai_api_key, openai_chat_model,
       updated_at
     ) VALUES (1, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       provider = excluded.provider,
       openai_base_url = excluded.openai_base_url,
       openai_api_key = excluded.openai_api_key,
       openai_chat_model = excluded.openai_chat_model,
       updated_at = excluded.updated_at`,
  ).run(provider, openaiBaseUrl, openaiApiKey, openaiChatModel, now);

  return {
    provider,
    openaiBaseUrl,
    openaiApiKey,
    openaiChatModel,
    updatedAt: now,
  };
}

export function resolveOpenAiChatTestSettings(
  db: DatabaseSync,
  input: unknown,
): ResolvedChatProvider {
  if (input !== undefined && input !== null && !isRecord(input)) {
    throw new AiError(400, 'Chat settings must be an object.');
  }
  const body = (input ?? {}) as Record<string, unknown>;
  const existing = getStoredAiChatSettings(db);
  const aiSettings = getStoredAiSettings(db);
  const effective = resolveEffectiveOpenAiChatConfig(db, existing);
  const baseUrl =
    typeof body.openaiBaseUrl === 'string' && body.openaiBaseUrl.trim().length > 0
      ? normalizeBaseUrl(body.openaiBaseUrl)
      : effective.baseUrl;
  const model =
    typeof body.openaiChatModel === 'string' &&
    body.openaiChatModel.trim().length > 0
      ? normalizeOpenAiChatModel(body.openaiChatModel)
      : aiSettings?.aiModel ??
        existing?.openaiChatModel ??
        DEFAULT_OPENAI_CHAT_MODEL;
  let apiKey: string | null;
  if (body.clearOpenaiApiKey === true) {
    apiKey = null;
  } else if (
    typeof body.openaiApiKey === 'string' &&
    body.openaiApiKey.trim().length > 0
  ) {
    apiKey = normalizeApiKey(body.openaiApiKey);
  } else if (aiSettings) {
    apiKey = aiSettings.apiKey;
  } else {
    apiKey = existing?.openaiApiKey ?? null;
  }
  return {
    provider: 'openai_compatible',
    baseUrl,
    apiKey,
    model,
  };
}

export function resolveChatProvider(db: DatabaseSync): ResolvedChatProvider {
  const stored = getStoredAiChatSettings(db);
  const provider = stored?.provider ?? DEFAULT_PROVIDER;

  if (provider === 'deepseek') {
    const deepseek = getStoredDeepSeekSettings(db);
    if (!deepseek) {
      throw new AiError(
        400,
        'DeepSeek is not configured. Configure Settings → AI → DeepSeek to use Ask.',
      );
    }
    return {
      provider: 'deepseek',
      baseUrl: deepseek.baseUrl,
      apiKey: deepseek.apiKey,
      model: deepseek.model,
    };
  }

  const effective = resolveEffectiveOpenAiChatConfig(db, stored);
  if (!effective.configured) {
    throw new AiError(
      400,
      'OpenAI-compatible chat is not configured. Configure Settings → AI → OpenRouter card with the Base URL, API Key, and AI Model to use Ask.',
    );
  }
  return {
    provider: 'openai_compatible',
    baseUrl: effective.baseUrl,
    apiKey: effective.apiKey,
    model: effective.chatModel,
  };
}

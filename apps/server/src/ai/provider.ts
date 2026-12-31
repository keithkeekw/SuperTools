import { HTTP_BODY_LIMITS, readResponseTextLimited } from '../http.ts';
import { AiError, type StoredAiSettings } from './settings.ts';

const BATCH_SIZE = 64;
const REQUEST_TIMEOUT_MS = 30_000;

interface EmbeddingResponse {
  data?: unknown;
  error?: unknown;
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
  if (typeof body !== 'object' || body === null) {
    return null;
  }
  const record = body as Record<string, unknown>;
  if (typeof record.error === 'string') {
    return record.error;
  }
  if (
    typeof record.error === 'object' &&
    record.error !== null &&
    typeof (record.error as { message?: unknown }).message === 'string'
  ) {
    return (record.error as { message: string }).message;
  }
  if (typeof record.message === 'string') {
    return record.message;
  }
  return null;
}

function parseEmbeddingVector(value: unknown): number[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new AiError(502, 'Embedding provider returned an invalid vector.');
  }
  const vector: number[] = [];
  for (const entry of value) {
    if (typeof entry !== 'number' || !Number.isFinite(entry)) {
      throw new AiError(502, 'Embedding provider returned an invalid vector.');
    }
    vector.push(entry);
  }
  return vector;
}

async function requestBatch(
  settings: StoredAiSettings,
  inputs: string[],
  signal?: AbortSignal,
): Promise<number[][]> {
  const url = `${settings.baseUrl.replace(/\/+$/, '')}/embeddings`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (settings.apiKey) {
    headers.Authorization = `Bearer ${settings.apiKey}`;
  }

  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model: settings.embeddingModel, input: inputs }),
      signal: combined,
    });
  } catch (error) {
    if (signal?.aborted) {
      throw new AiError(502, 'Embedding request was cancelled.');
    }
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new AiError(502, 'Embedding request timed out.');
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new AiError(
      502,
      `Unable to reach embedding provider: ${sanitizeMessage(message, settings.apiKey)}`,
    );
  }

  let body: unknown = null;
  const text =
    (await readResponseTextLimited(
      response,
      HTTP_BODY_LIMITS.providerJson,
    )) ?? '';
  if (text.length > 0) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }

  if (!response.ok) {
    const detail = parseProviderDetail(body) ?? response.statusText ?? '';
    const suffix = detail ? `: ${sanitizeMessage(detail, settings.apiKey)}` : '';
    throw new AiError(
      502,
      `Embedding provider returned HTTP ${response.status}${suffix}`,
    );
  }

  const payload = (body ?? {}) as EmbeddingResponse;
  if (!Array.isArray(payload.data)) {
    throw new AiError(502, 'Embedding provider returned an unexpected response.');
  }

  const items = payload.data
    .map((item) => {
      if (typeof item !== 'object' || item === null) {
        return null;
      }
      const record = item as { embedding?: unknown; index?: unknown };
      if (typeof record.index !== 'number' || !Number.isInteger(record.index)) {
        return null;
      }
      return {
        index: record.index,
        embedding: parseEmbeddingVector(record.embedding),
      };
    })
    .filter((item): item is { index: number; embedding: number[] } => item !== null);

  if (items.length !== inputs.length) {
    throw new AiError(502, 'Embedding provider returned an unexpected response.');
  }

  const ordered = [...items].sort((left, right) => left.index - right.index);
  const dimensions = ordered[0]?.embedding.length ?? 0;
  return ordered.map((item, position) => {
    if (item.index !== position || item.embedding.length !== dimensions) {
      throw new AiError(502, 'Embedding provider returned an unexpected response.');
    }
    return item.embedding;
  });
}

export async function embedTexts(
  settings: StoredAiSettings,
  inputs: string[],
  signal?: AbortSignal,
): Promise<number[][]> {
  if (inputs.length === 0) {
    return [];
  }
  const results: number[][] = [];
  for (let start = 0; start < inputs.length; start += BATCH_SIZE) {
    const batch = inputs.slice(start, start + BATCH_SIZE);
    const vectors = await requestBatch(settings, batch, signal);
    results.push(...vectors);
  }
  return results;
}

export async function testEmbeddingConnection(
  settings: StoredAiSettings,
): Promise<{ dimensions: number }> {
  const [vector] = await embedTexts(settings, ['connection test']);
  if (!vector) {
    throw new AiError(502, 'Embedding provider returned no vector.');
  }
  return { dimensions: vector.length };
}

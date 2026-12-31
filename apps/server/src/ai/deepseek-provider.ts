import { HTTP_BODY_LIMITS, readResponseTextLimited } from '../http.ts';
import { AiError } from './settings.ts';
import type { StoredDeepSeekSettings } from './deepseek.ts';

const REQUEST_TIMEOUT_MS = 30_000;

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

export async function testDeepSeekConnection(
  settings: StoredDeepSeekSettings,
): Promise<{ model: string }> {
  const url = `${settings.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (settings.apiKey) {
    headers.Authorization = `Bearer ${settings.apiKey}`;
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: settings.model,
        messages: [{ role: 'user', content: 'Reply with OK.' }],
        max_tokens: 5,
        stream: false,
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new AiError(502, 'DeepSeek request timed out.');
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new AiError(
      502,
      `Unable to reach DeepSeek provider: ${sanitizeMessage(message, settings.apiKey)}`,
    );
  }

  let body: unknown = null;
  const text =
    (await readResponseTextLimited(response, HTTP_BODY_LIMITS.providerError)) ??
    '';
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
      `DeepSeek provider returned HTTP ${response.status}${suffix}`,
    );
  }

  if (
    typeof body !== 'object' ||
    body === null ||
    !Array.isArray((body as { choices?: unknown }).choices) ||
    (body as { choices: unknown[] }).choices.length === 0
  ) {
    throw new AiError(502, 'DeepSeek provider returned an unexpected response.');
  }

  return { model: settings.model };
}

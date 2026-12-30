import { AiError } from './settings.ts';
import type { ResolvedChatProvider } from './chat-settings.ts';

const REQUEST_TIMEOUT_MS = 120_000;

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface ChatCompletionOptions {
  maxTokens?: number;
  temperature?: number;
  signal?: AbortSignal;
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

async function fetchChatResponse(
  provider: ResolvedChatProvider,
  messages: ChatMessage[],
  options: ChatCompletionOptions & { stream: boolean },
): Promise<Response> {
  const url = `${provider.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: options.stream ? 'text/event-stream' : 'application/json',
  };
  if (provider.apiKey) {
    headers.Authorization = `Bearer ${provider.apiKey}`;
  }

  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const combined = options.signal
    ? AbortSignal.any([options.signal, timeout])
    : timeout;

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: provider.model,
        messages,
        max_tokens: options.maxTokens ?? 800,
        temperature: options.temperature ?? 0.2,
        stream: options.stream,
      }),
      signal: combined,
    });
  } catch (error) {
    if (options.signal?.aborted) {
      throw new AiError(502, 'Chat request was cancelled.');
    }
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new AiError(502, 'Chat request timed out.');
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new AiError(
      502,
      `Unable to reach chat provider: ${sanitizeMessage(message, provider.apiKey)}`,
    );
  }

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    let body: unknown = null;
    if (text.length > 0) {
      try {
        body = JSON.parse(text);
      } catch {
        body = null;
      }
    }
    const detail = parseProviderDetail(body) ?? response.statusText ?? '';
    const suffix = detail
      ? `: ${sanitizeMessage(detail, provider.apiKey)}`
      : '';
    throw new AiError(
      502,
      `Chat provider returned HTTP ${response.status}${suffix}`,
    );
  }

  return response;
}

export async function chatCompletion(
  provider: ResolvedChatProvider,
  messages: ChatMessage[],
  options: ChatCompletionOptions = {},
): Promise<string> {
  const response = await fetchChatResponse(provider, messages, {
    ...options,
    stream: false,
  });
  const text = await response.text().catch(() => '');
  let body: unknown = null;
  if (text.length > 0) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }
  if (typeof body !== 'object' || body === null) {
    throw new AiError(502, 'Chat provider returned an unexpected response.');
  }
  const choices = (body as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || choices.length === 0) {
    throw new AiError(502, 'Chat provider returned an unexpected response.');
  }
  const first = choices[0] as {
    message?: { content?: unknown };
  };
  const content = first?.message?.content;
  if (typeof content !== 'string') {
    throw new AiError(502, 'Chat provider returned an unexpected response.');
  }
  return content;
}

function parseStreamBlock(block: string, apiKey: string | null): string | null {
  let content = '';
  for (const rawLine of block.split('\n')) {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) {
      continue;
    }
    const data = line.slice(5).trim();
    if (data.length === 0 || data === '[DONE]') {
      continue;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(data);
    } catch {
      continue;
    }
    if (typeof parsed !== 'object' || parsed === null) {
      continue;
    }
    const record = parsed as {
      error?: unknown;
      choices?: {
        delta?: { content?: unknown };
      }[];
    };
    const detail = parseProviderDetail(record);
    if (detail && (!record.choices || record.choices.length === 0)) {
      throw new AiError(
        502,
        `Chat provider stream error: ${sanitizeMessage(detail, apiKey)}`,
      );
    }
    const delta = record.choices?.[0]?.delta?.content;
    if (typeof delta === 'string' && delta.length > 0) {
      content += delta;
    }
  }
  return content.length > 0 ? content : null;
}

export async function* streamChatCompletion(
  provider: ResolvedChatProvider,
  messages: ChatMessage[],
  options: ChatCompletionOptions = {},
): AsyncGenerator<string> {
  const response = await fetchChatResponse(provider, messages, {
    ...options,
    stream: true,
  });
  const body = response.body;
  if (!body) {
    throw new AiError(502, 'Chat provider returned an empty stream.');
  }
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let finished = false;

  try {
    while (!finished) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n');
      let separator = buffer.indexOf('\n\n');
      while (separator !== -1) {
        const block = buffer.slice(0, separator);
        buffer = buffer.slice(separator + 2);
        if (block.includes('data: [DONE]')) {
          finished = true;
          break;
        }
        const delta = parseStreamBlock(block, provider.apiKey);
        if (delta) {
          yield delta;
        }
        separator = buffer.indexOf('\n\n');
      }
    }
    buffer += decoder.decode().replace(/\r\n/g, '\n');
    if (!finished && buffer.trim().length > 0) {
      if (!buffer.includes('data: [DONE]')) {
        const delta = parseStreamBlock(buffer, provider.apiKey);
        if (delta) {
          yield delta;
        }
      }
    }
  } catch (error) {
    if (error instanceof AiError) {
      throw error;
    }
    if (options.signal?.aborted) {
      throw new AiError(502, 'Chat request was cancelled.');
    }
    throw new AiError(502, 'Chat provider stream failed.');
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Ignore cancellation errors from closed streams.
    }
  }
}

export async function testChatConnection(
  provider: ResolvedChatProvider,
): Promise<{ model: string }> {
  await chatCompletion(
    provider,
    [{ role: 'user', content: 'Reply with OK.' }],
    { maxTokens: 5, temperature: 0 },
  );
  return { model: provider.model };
}

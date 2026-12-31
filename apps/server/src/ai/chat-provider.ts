import { HTTP_BODY_LIMITS, readResponseTextLimited } from '../http.ts';
import { AiError } from './settings.ts';
import type { ResolvedChatProvider } from './chat-settings.ts';

const REQUEST_TIMEOUT_MS = 120_000;

export interface ChatToolCallPayload {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  tool_calls?: ChatToolCallPayload[];
  tool_call_id?: string;
  server_tool_calls?: unknown[];
}

export interface ChatFunctionToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatDeepSeekWebToolDefinition {
  type: 'deepseek_web_search' | 'deepseek_read_url';
}

export type ChatToolDefinition =
  | ChatFunctionToolDefinition
  | ChatDeepSeekWebToolDefinition;

interface ChatCompletionOptions {
  maxTokens?: number;
  temperature?: number;
  model?: string;
  signal?: AbortSignal;
  tools?: ChatToolDefinition[];
  toolChoice?: 'auto' | 'none';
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
        model: options.model ?? provider.model,
        messages,
        max_tokens: options.maxTokens ?? 800,
        temperature: options.temperature ?? 0.2,
        stream: options.stream,
        ...(options.tools && options.tools.length > 0
          ? { tools: options.tools, tool_choice: options.toolChoice ?? 'auto' }
          : {}),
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
    const text =
      (await readResponseTextLimited(
        response,
        HTTP_BODY_LIMITS.providerError,
      )) ?? '';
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
  const text =
    (await readResponseTextLimited(response, HTTP_BODY_LIMITS.chatJson)) ?? '';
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

export type ChatTurnEvent =
  | { type: 'content'; delta: string }
  | { type: 'reasoning'; delta: string }
  | { type: 'server_tool_event'; event: Record<string, unknown> }
  | {
      type: 'done';
      content: string;
      reasoning: string;
      toolCalls: ChatToolCallPayload[];
      serverToolCalls?: unknown[];
      annotations?: unknown[];
    };

interface StreamToolCallAccumulator {
  index: number;
  id?: string;
  name?: string;
  arguments?: string;
}

function parseTurnBlock(
  block: string,
  apiKey: string | null,
): {
  content: string[];
  reasoning: string[];
  toolCalls: StreamToolCallAccumulator[];
  serverToolEvents: Record<string, unknown>[];
  serverToolCalls: unknown[] | null;
  annotations: unknown[] | null;
} {
  const content: string[] = [];
  const reasoning: string[] = [];
  const toolCalls: StreamToolCallAccumulator[] = [];
  const serverToolEvents: Record<string, unknown>[] = [];
  let serverToolCalls: unknown[] | null = null;
  let annotations: unknown[] | null = null;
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
        delta?: {
          content?: unknown;
          reasoning_content?: unknown;
          reasoning?: unknown;
          tool_calls?: unknown;
          server_tool_calls?: unknown;
          annotations?: unknown;
        };
        server_tool_event?: unknown;
      }[];
    };
    const detail = parseProviderDetail(record);
    if (detail && (!record.choices || record.choices.length === 0)) {
      throw new AiError(
        502,
        `Chat provider stream error: ${sanitizeMessage(detail, apiKey)}`,
      );
    }
    const choice = record.choices?.[0];
    if (
      choice?.server_tool_event &&
      typeof choice.server_tool_event === 'object' &&
      !Array.isArray(choice.server_tool_event)
    ) {
      serverToolEvents.push(
        choice.server_tool_event as Record<string, unknown>,
      );
    }
    const delta = choice?.delta;
    if (!delta) {
      continue;
    }
    if (Array.isArray(delta.server_tool_calls)) {
      serverToolCalls = delta.server_tool_calls;
    }
    if (Array.isArray(delta.annotations)) {
      annotations = delta.annotations;
    }
    if (typeof delta.content === 'string' && delta.content.length > 0) {
      content.push(delta.content);
    }
    const reasoningDelta =
      typeof delta.reasoning_content === 'string'
        ? delta.reasoning_content
        : typeof delta.reasoning === 'string'
          ? delta.reasoning
          : '';
    if (reasoningDelta.length > 0) {
      reasoning.push(reasoningDelta);
    }
    if (Array.isArray(delta.tool_calls)) {
      for (const rawCall of delta.tool_calls) {
        if (typeof rawCall !== 'object' || rawCall === null) continue;
        const call = rawCall as {
          index?: unknown;
          id?: unknown;
          function?: { name?: unknown; arguments?: unknown };
        };
        const index =
          typeof call.index === 'number' ? call.index : toolCalls.length;
        toolCalls.push({
          index,
          id: typeof call.id === 'string' ? call.id : undefined,
          name:
            typeof call.function?.name === 'string'
              ? call.function.name
              : undefined,
          arguments:
            typeof call.function?.arguments === 'string'
              ? call.function.arguments
              : undefined,
        });
      }
    }
  }
  return {
    content,
    reasoning,
    toolCalls,
    serverToolEvents,
    serverToolCalls,
    annotations,
  };
}

export async function* streamChatTurn(
  provider: ResolvedChatProvider,
  messages: ChatMessage[],
  options: ChatCompletionOptions = {},
): AsyncGenerator<ChatTurnEvent> {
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
  let content = '';
  let reasoning = '';
  let serverToolCalls: unknown[] | null = null;
  let annotations: unknown[] | null = null;
  const toolMap = new Map<number, Required<StreamToolCallAccumulator>>();

  const applyBlock = (block: string): ChatTurnEvent[] => {
    const parsed = parseTurnBlock(block, provider.apiKey);
    const events: ChatTurnEvent[] = [];
    for (const delta of parsed.content) {
      content += delta;
      events.push({ type: 'content', delta });
    }
    for (const delta of parsed.reasoning) {
      reasoning += delta;
      events.push({ type: 'reasoning', delta });
    }
    for (const event of parsed.serverToolEvents) {
      events.push({ type: 'server_tool_event', event });
    }
    if (parsed.serverToolCalls) {
      serverToolCalls = parsed.serverToolCalls;
    }
    if (parsed.annotations) {
      annotations = parsed.annotations;
    }
    for (const tool of parsed.toolCalls) {
      const existing = toolMap.get(tool.index);
      if (existing) {
        if (tool.id) existing.id = tool.id;
        if (tool.name) existing.name = tool.name;
        if (tool.arguments) existing.arguments += tool.arguments;
      } else {
        toolMap.set(tool.index, {
          index: tool.index,
          id: tool.id ?? '',
          name: tool.name ?? '',
          arguments: tool.arguments ?? '',
        });
      }
    }
    return events;
  };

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
        for (const event of applyBlock(block)) {
          yield event;
        }
        separator = buffer.indexOf('\n\n');
      }
    }
    buffer += decoder.decode().replace(/\r\n/g, '\n');
    if (!finished && buffer.trim().length > 0) {
      if (!buffer.includes('data: [DONE]')) {
        for (const event of applyBlock(buffer)) {
          yield event;
        }
      }
    }
    const toolCalls: ChatToolCallPayload[] = [...toolMap.entries()]
      .sort((left, right) => left[0] - right[0])
      .map(([index, tool]) => ({
        id: tool.id || `call_${index}`,
        type: 'function' as const,
        function: {
          name: tool.name,
          arguments: tool.arguments || '{}',
        },
      }))
      .filter((tool) => tool.function.name.length > 0);
    yield {
      type: 'done',
      content,
      reasoning,
      toolCalls,
      ...(serverToolCalls ? { serverToolCalls } : {}),
      ...(annotations ? { annotations } : {}),
    };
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

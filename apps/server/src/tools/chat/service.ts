import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  ChatMessage as SharedChatMessage,
  ChatSource,
  ChatStreamEvent,
  ChatToolCall,
  ChatTraceStep,
} from '@supertools/shared';
import { AiError } from '../../ai/settings.ts';
import {
  resolveChatProvider,
  type ResolvedChatProvider,
} from '../../ai/chat-settings.ts';
import {
  streamChatTurn,
  type ChatMessage as ProviderChatMessage,
  type ChatToolCallPayload,
  type ChatToolDefinition,
} from '../../ai/chat-provider.ts';
import {
  resolveWebSearchSettings,
  type StoredWebSearchSettings,
} from '../../ai/web-search-settings.ts';
import { webFetchUrl, webSearch } from '../../ai/web-search.ts';
import {
  ChatError,
  autoTitleChatThread,
  createChatCheckpoint,
  createChatMessage,
  deleteChatMessage,
  deleteMessagesAfter,
  getChatAttachmentExtractedText,
  getChatMessage,
  getChatThread,
  getChatThreadSummary,
  linkChatAttachments,
  listChatCheckpoints,
  normalizeChatMessageContent,
  updateChatMessage,
} from './repository.ts';

const DEFAULT_SYSTEM_PROMPT =
  'You are SuperTools Chat, a helpful, accurate assistant. Answer clearly and concisely using Markdown when helpful. ' +
  'If web tools are available, use them when they improve accuracy, and cite the sources you used. ' +
  'Never claim to have searched the web or read a page unless a tool returned that information.';

const MAX_HISTORY_MESSAGES = 30;
const MAX_ATTACHMENT_CONTEXT_CHARS = 24_000;
const MAX_PER_ATTACHMENT_CHARS = 8_000;
const MAX_TOOL_ROUNDS = 5;
const MAX_TOOL_OUTPUT_CHARS = 12_000;

const WEB_TOOL_DEFINITIONS: ChatToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'web_search',
      description:
        'Search the public web with the configured web search provider and return result titles, URLs, and snippets.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'The web search query.',
          },
        },
        required: ['query'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'web_fetch',
      description:
        'Fetch a public http:// or https:// web page and return its readable text.',
      parameters: {
        type: 'object',
        properties: {
          url: {
            type: 'string',
            description: 'The absolute http:// or https:// URL to read.',
          },
        },
        required: ['url'],
        additionalProperties: false,
      },
    },
  },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export interface PreparedChatTurn {
  threadId: string;
  provider: ResolvedChatProvider;
  history: SharedChatMessage[];
  triggerMessage: SharedChatMessage | null;
  planMode: boolean;
  approval: boolean;
  webEnabled: boolean;
  webSettings: StoredWebSearchSettings | null;
  initialEvents: ChatStreamEvent[];
}

function resolvePreparedProvider(db: DatabaseSync): ResolvedChatProvider {
  try {
    return resolveChatProvider(db);
  } catch (error) {
    throw new AiError(
      error instanceof AiError ? error.status : 400,
      errorText(error),
    );
  }
}

function resolvePreparedWebSettings(
  db: DatabaseSync,
  webEnabled: boolean,
): StoredWebSearchSettings | null {
  if (!webEnabled) {
    return null;
  }
  return resolveWebSearchSettings(db);
}

function attachmentSource(attachment: SharedChatMessage['attachments'][number]): ChatSource {
  const url =
    attachment.kind === 'vault' && attachment.vaultFileId
      ? `/api/tools/vault/files/${encodeURIComponent(attachment.vaultFileId)}/content`
      : `/api/tools/chat/attachments/${encodeURIComponent(attachment.id)}/content`;
  return {
    id: `attachment-${attachment.id}`,
    type: 'file',
    title: attachment.name,
    url,
    subtitle:
      attachment.kind === 'vault'
        ? 'Vault file'
        : attachment.kind === 'note'
          ? 'Notes'
          : 'Uploaded file',
  };
}

function buildAttachmentSources(message: SharedChatMessage | null): ChatSource[] {
  if (!message) return [];
  return message.attachments.map(attachmentSource);
}

function buildProviderMessages(
  db: DatabaseSync,
  history: SharedChatMessage[],
  options: { planMode: boolean; approval: boolean },
): ProviderChatMessage[] {
  let systemPrompt = DEFAULT_SYSTEM_PROMPT;
  if (options.planMode) {
    systemPrompt +=
      ' Plan mode is enabled. Do not answer the request yet. Instead, produce a concise, numbered Markdown plan describing how you will answer it.';
  }
  const messages: ProviderChatMessage[] = [
    { role: 'system', content: systemPrompt },
  ];
  let attachmentBudget = MAX_ATTACHMENT_CONTEXT_CHARS;
  const selectedHistory = history.slice(-MAX_HISTORY_MESSAGES);
  for (const message of selectedHistory) {
    if (message.role === 'user') {
      let content = message.content;
      for (const attachment of message.attachments) {
        if (attachmentBudget <= 0) break;
        const text = getChatAttachmentExtractedText(db, attachment.id);
        if (text && text.length > 0) {
          const slice = text.slice(
            0,
            Math.min(MAX_PER_ATTACHMENT_CHARS, attachmentBudget),
          );
          attachmentBudget -= slice.length;
          content += `\n\n[Attached file: ${attachment.name}]\n${slice}`;
        } else {
          content += `\n\n[Attached file: ${attachment.name}: no extractable text (${attachment.extractStatus})]`;
        }
      }
      messages.push({ role: 'user', content });
    } else {
      if (message.kind === 'plan' && message.content.trim().length === 0) {
        continue;
      }
      if (message.content.trim().length > 0) {
        messages.push({ role: 'assistant', content: message.content });
      }
    }
  }
  if (options.approval) {
    messages.push({
      role: 'user',
      content:
        'The plan above is approved. Now carry out the plan and provide the final answer to my original request.',
    });
  }
  return messages;
}

export function prepareSendMessage(
  db: DatabaseSync,
  threadId: string,
  input: unknown,
): PreparedChatTurn {
  const threadSummary = getChatThreadSummary(db, threadId);
  if (!threadSummary) {
    throw new ChatError(404, 'Chat thread not found.');
  }
  if (!isRecord(input)) {
    throw new ChatError(400, 'Message details are required.');
  }
  const content = normalizeChatMessageContent(input.content);
  const planMode = input.planMode === true;
  const provider = resolvePreparedProvider(db);
  const webSettings = resolvePreparedWebSettings(db, threadSummary.webEnabled);

  const userMessage = createChatMessage(db, threadId, {
    role: 'user',
    content,
  });
  let linkedMessage = userMessage;
  try {
    if (input.attachmentIds !== undefined && input.attachmentIds !== null) {
      linkChatAttachments(db, threadId, userMessage.id, input.attachmentIds);
      linkedMessage = getChatMessage(db, userMessage.id) ?? userMessage;
    }
  } catch (error) {
    deleteChatMessage(db, userMessage.id);
    throw error;
  }
  const updatedThread =
    autoTitleChatThread(db, threadId, content) ?? threadSummary;
  const thread = getChatThread(db, threadId);
  if (!thread) {
    throw new ChatError(404, 'Chat thread not found.');
  }
  return {
    threadId,
    provider,
    history: thread.messages,
    triggerMessage: linkedMessage,
    planMode,
    approval: false,
    webEnabled: threadSummary.webEnabled,
    webSettings,
    initialEvents: [
      { type: 'thread', thread: updatedThread },
      { type: 'message', message: linkedMessage },
    ],
  };
}

export function prepareEditMessage(
  db: DatabaseSync,
  threadId: string,
  messageId: string,
  input: unknown,
): PreparedChatTurn {
  const threadSummary = getChatThreadSummary(db, threadId);
  if (!threadSummary) {
    throw new ChatError(404, 'Chat thread not found.');
  }
  if (!isRecord(input)) {
    throw new ChatError(400, 'Message details are required.');
  }
  const content = normalizeChatMessageContent(input.content);
  const planMode = input.planMode === true;
  const provider = resolvePreparedProvider(db);
  const webSettings = resolvePreparedWebSettings(db, threadSummary.webEnabled);
  const thread = getChatThread(db, threadId);
  if (!thread) {
    throw new ChatError(404, 'Chat thread not found.');
  }
  const target = thread.messages.find((message) => message.id === messageId);
  if (!target) {
    throw new ChatError(404, 'Message not found.');
  }
  if (target.role !== 'user') {
    throw new ChatError(400, 'Only user messages can be edited.');
  }
  const latest = thread.messages[thread.messages.length - 1];
  if (latest) {
    createChatCheckpoint(db, threadId, latest.id, 'Before edit');
  }
  deleteMessagesAfter(db, threadId, messageId);
  updateChatMessage(db, messageId, { content });
  if (input.attachmentIds !== undefined && input.attachmentIds !== null) {
    linkChatAttachments(db, threadId, messageId, input.attachmentIds);
  }
  const updated = getChatMessage(db, messageId);
  if (!updated) {
    throw new ChatError(404, 'Message not found.');
  }
  const reloaded = getChatThread(db, threadId);
  if (!reloaded) {
    throw new ChatError(404, 'Chat thread not found.');
  }
  return {
    threadId,
    provider,
    history: reloaded.messages,
    triggerMessage: updated,
    planMode,
    approval: false,
    webEnabled: threadSummary.webEnabled,
    webSettings,
    initialEvents: [
      {
        type: 'checkpoints',
        threadId,
        checkpoints: listChatCheckpoints(db, threadId),
      },
      { type: 'message-updated', message: updated },
    ],
  };
}

export function prepareApprovePlan(
  db: DatabaseSync,
  threadId: string,
  messageId: string,
  input: unknown,
): PreparedChatTurn {
  const threadSummary = getChatThreadSummary(db, threadId);
  if (!threadSummary) {
    throw new ChatError(404, 'Chat thread not found.');
  }
  if (!isRecord(input)) {
    throw new ChatError(400, 'Plan details are required.');
  }
  if (typeof input.plan !== 'string' || input.plan.trim().length === 0) {
    throw new ChatError(400, 'Plan is required.');
  }
  const plan = input.plan.trim();
  if (plan.length > 30_000) {
    throw new ChatError(400, 'Plan must be 30,000 characters or fewer.');
  }
  const provider = resolvePreparedProvider(db);
  const webSettings = resolvePreparedWebSettings(db, threadSummary.webEnabled);
  const thread = getChatThread(db, threadId);
  if (!thread) {
    throw new ChatError(404, 'Chat thread not found.');
  }
  const planMessage = thread.messages.find((message) => message.id === messageId);
  if (!planMessage) {
    throw new ChatError(404, 'Message not found.');
  }
  if (planMessage.role !== 'assistant' || planMessage.kind !== 'plan') {
    throw new ChatError(400, 'Message is not a plan.');
  }
  const updatedPlan = updateChatMessage(db, messageId, {
    content: plan,
    planStatus: 'approved',
    status: 'complete',
  });
  if (!updatedPlan) {
    throw new ChatError(404, 'Message not found.');
  }
  const planIndex = thread.messages.findIndex((message) => message.id === messageId);
  let previousUser: SharedChatMessage | null = null;
  for (let index = planIndex - 1; index >= 0; index -= 1) {
    const candidate = thread.messages[index];
    if (candidate?.role === 'user') {
      previousUser = candidate;
      break;
    }
  }
  const reloaded = getChatThread(db, threadId);
  if (!reloaded) {
    throw new ChatError(404, 'Chat thread not found.');
  }
  return {
    threadId,
    provider,
    history: reloaded.messages,
    triggerMessage: previousUser,
    planMode: false,
    approval: true,
    webEnabled: threadSummary.webEnabled,
    webSettings,
    initialEvents: [{ type: 'message-updated', message: updatedPlan }],
  };
}

async function executeWebTool(
  settings: StoredWebSearchSettings,
  name: string,
  args: Record<string, unknown>,
  signal: AbortSignal,
): Promise<{ output: string; sources: ChatSource[] }> {
  if (name === 'web_search') {
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    if (query.length === 0) {
      throw new AiError(400, 'web_search requires a query.');
    }
    const result = await webSearch(settings, query, {
      maxResults: 5,
      signal,
    });
    const sources: ChatSource[] = result.results.map((item) => ({
      id: randomUUID(),
      type: 'web',
      title: item.title,
      url: item.url,
      subtitle: item.content.length > 0 ? item.content.slice(0, 180) : null,
    }));
    const payload = {
      query: result.query,
      results: result.results.map((item) => ({
        title: item.title,
        url: item.url,
        content: item.content.slice(0, 2000),
      })),
    };
    return {
      output: JSON.stringify(payload).slice(0, MAX_TOOL_OUTPUT_CHARS),
      sources,
    };
  }
  if (name === 'web_fetch') {
    const url = typeof args.url === 'string' ? args.url.trim() : '';
    if (url.length === 0) {
      throw new AiError(400, 'web_fetch requires a url.');
    }
    const result = await webFetchUrl(url, { signal });
    const source: ChatSource = {
      id: randomUUID(),
      type: 'web',
      title: result.title,
      url: result.url,
      subtitle: result.text.slice(0, 180) || null,
    };
    return {
      output: JSON.stringify({
        url: result.url,
        title: result.title,
        contentType: result.contentType,
        text: result.text.slice(0, MAX_TOOL_OUTPUT_CHARS),
        truncated: result.truncated,
      }).slice(0, MAX_TOOL_OUTPUT_CHARS),
      sources: [source],
    };
  }
  throw new AiError(400, `Unknown tool: ${name}`);
}

function parseToolArgs(raw: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(raw || '{}');
    return isRecord(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function markTraceComplete(trace: ChatTraceStep[]): void {
  for (const step of trace) {
    if (step.status === 'running' || step.status === 'pending') {
      step.status = 'complete';
    }
  }
}

export async function* streamPreparedTurn(
  db: DatabaseSync,
  prepared: PreparedChatTurn,
  signal: AbortSignal,
): AsyncGenerator<ChatStreamEvent> {
  const initialSources = buildAttachmentSources(prepared.triggerMessage);
  const placeholderTrace: ChatTraceStep[] = [
    { id: 'thinking', title: 'Thinking', status: 'running' },
  ];
  let assistant: SharedChatMessage;
  try {
    assistant = createChatMessage(db, prepared.threadId, {
      role: 'assistant',
      kind: prepared.planMode ? 'plan' : 'message',
      content: '',
      status: 'streaming',
      planStatus: prepared.planMode ? 'pending' : null,
      trace: placeholderTrace,
      tools: [],
      sources: initialSources,
    });
  } catch (error) {
    yield { type: 'error', message: errorText(error) };
    return;
  }
  yield { type: 'message', message: assistant };

  let content = '';
  let reasoning = '';
  const trace: ChatTraceStep[] = [{ id: 'thinking', title: 'Thinking', status: 'running' }];
  const tools: ChatToolCall[] = [];
  const sources = new Map<string, ChatSource>();
  for (const source of initialSources) {
    sources.set(source.id, source);
  }

  const emitToolState = function* (): Generator<ChatStreamEvent> {
    yield { type: 'tools', messageId: assistant.id, tools: [...tools] };
    yield { type: 'trace', messageId: assistant.id, trace: trace.map((s) => ({ ...s })) };
    yield { type: 'sources', messageId: assistant.id, sources: [...sources.values()] };
  };

  try {
    const messages = buildProviderMessages(db, prepared.history, {
      planMode: prepared.planMode,
      approval: prepared.approval,
    });

    if (prepared.planMode) {
      for await (const event of streamChatTurn(prepared.provider, messages, {
        maxTokens: 2048,
        temperature: 0.2,
        signal,
      })) {
        if (event.type === 'content') {
          content += event.delta;
          yield { type: 'delta', messageId: assistant.id, delta: event.delta };
        } else if (event.type === 'reasoning') {
          reasoning += event.delta;
          yield { type: 'reasoning', messageId: assistant.id, delta: event.delta };
        } else if (event.type === 'done') {
          if (content.length === 0 && event.content.length > 0) {
            content = event.content;
          }
          if (reasoning.length === 0 && event.reasoning.length > 0) {
            reasoning = event.reasoning;
          }
        }
      }
      const planTrace: ChatTraceStep[] = [
        { id: 'thinking', title: 'Drafted plan', status: 'complete' },
      ];
      const final = updateChatMessage(db, assistant.id, {
        content,
        reasoning: reasoning.length > 0 ? reasoning : null,
        status: 'complete',
        planStatus: 'pending',
        trace: planTrace,
        tools: [],
        sources: [...sources.values()],
      });
      if (final) {
        yield { type: 'trace', messageId: assistant.id, trace: planTrace };
        yield { type: 'done', message: final };
      }
      return;
    }

    const toolDefinitions = prepared.webEnabled
      ? WEB_TOOL_DEFINITIONS
      : undefined;
    let providerMessages: ProviderChatMessage[] = messages;
    let writingStarted = false;
    for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
      const controller = new AbortController();
      const onAbort = () => controller.abort();
      if (signal.aborted) controller.abort();
      signal.addEventListener('abort', onAbort, { once: true });
      let turnContent = '';
      let turnReasoning = '';
      let toolCalls: ChatToolCallPayload[] = [];
      try {
        for await (const event of streamChatTurn(prepared.provider, providerMessages, {
          maxTokens: 4096,
          temperature: 0.3,
          signal: controller.signal,
          tools: toolDefinitions,
          toolChoice: toolDefinitions ? 'auto' : undefined,
        })) {
          if (event.type === 'content') {
            if (!writingStarted) {
              writingStarted = true;
              const thinking = trace.find((step) => step.id === 'thinking');
              if (thinking) thinking.status = 'complete';
              trace.push({
                id: 'writing',
                title: 'Writing response',
                status: 'running',
              });
              yield {
                type: 'trace',
                messageId: assistant.id,
                trace: trace.map((step) => ({ ...step })),
              };
            }
            turnContent += event.delta;
            content += event.delta;
            yield { type: 'delta', messageId: assistant.id, delta: event.delta };
          } else if (event.type === 'reasoning') {
            turnReasoning += event.delta;
            reasoning += event.delta;
            yield { type: 'reasoning', messageId: assistant.id, delta: event.delta };
          } else if (event.type === 'done') {
            toolCalls = event.toolCalls;
            if (turnContent.length === 0 && event.content.length > 0) {
              turnContent = event.content;
              content += event.content;
            }
            if (turnReasoning.length === 0 && event.reasoning.length > 0) {
              turnReasoning = event.reasoning;
              reasoning += event.reasoning;
            }
          }
        }
      } finally {
        signal.removeEventListener('abort', onAbort);
      }

      if (toolCalls.length === 0) {
        break;
      }
      if (round === MAX_TOOL_ROUNDS - 1) {
        throw new AiError(502, 'Too many tool calls in one response.');
      }
      if (prepared.webSettings === null) {
        throw new AiError(400, 'Web Search is not configured.');
      }
      providerMessages = [
        ...providerMessages,
        {
          role: 'assistant',
          content: turnContent,
          tool_calls: toolCalls,
        },
      ];
      for (const call of toolCalls) {
        const args = parseToolArgs(call.function.arguments);
        const inputSummary =
          call.function.name === 'web_search'
            ? typeof args.query === 'string'
              ? args.query
              : ''
            : call.function.name === 'web_fetch'
              ? typeof args.url === 'string'
                ? args.url
                : ''
              : call.function.arguments.slice(0, 200);
        const toolCall: ChatToolCall = {
          id: call.id,
          name: call.function.name,
          status: 'running',
          input: inputSummary,
          output: null,
          error: null,
        };
        tools.push(toolCall);
        const stepId = `tool-${call.id}`;
        trace.push({
          id: stepId,
          title:
            call.function.name === 'web_search'
              ? `Searching the web: ${inputSummary}`
              : call.function.name === 'web_fetch'
                ? `Reading page: ${inputSummary}`
                : `Calling tool: ${call.function.name}`,
          status: 'running',
        });
        yield* emitToolState();
        let toolOutput: string;
        try {
          const result = await executeWebTool(
            prepared.webSettings,
            call.function.name,
            args,
            signal,
          );
          toolCall.status = 'complete';
          toolCall.output = result.output.slice(0, MAX_TOOL_OUTPUT_CHARS);
          toolOutput = result.output;
          for (const source of result.sources) {
            sources.set(source.id, source);
          }
          const step = trace.find((item) => item.id === stepId);
          if (step) step.status = 'complete';
        } catch (toolError) {
          const message = errorText(toolError);
          toolCall.status = 'error';
          toolCall.error = message;
          toolOutput = JSON.stringify({ error: message });
          const step = trace.find((item) => item.id === stepId);
          if (step) {
            step.status = 'error';
            step.detail = message;
          }
        }
        yield* emitToolState();
        providerMessages = [
          ...providerMessages,
          {
            role: 'tool',
            tool_call_id: call.id,
            content: toolOutput.slice(0, MAX_TOOL_OUTPUT_CHARS),
          },
        ];
      }
    }

    if (!writingStarted) {
      trace.push({ id: 'writing', title: 'Response ready', status: 'complete' });
    }
    markTraceComplete(trace);
    const final = updateChatMessage(db, assistant.id, {
      content,
      reasoning: reasoning.length > 0 ? reasoning : null,
      status: 'complete',
      planStatus: null,
      trace: trace.map((step) => ({ ...step })),
      tools,
      sources: [...sources.values()],
    });
    if (final) {
      yield { type: 'trace', messageId: assistant.id, trace: final.trace };
      yield { type: 'tools', messageId: assistant.id, tools: final.tools };
      yield { type: 'sources', messageId: assistant.id, sources: final.sources };
      yield { type: 'done', message: final };
    }
  } catch (error) {
    if (signal.aborted) {
      const stopped = updateChatMessage(db, assistant.id, {
        content,
        reasoning: reasoning.length > 0 ? reasoning : null,
        status: 'stopped',
        error: null,
        trace: trace.map((step) => ({ ...step })),
        tools,
        sources: [...sources.values()],
      });
      if (stopped) {
        yield { type: 'done', message: stopped };
      }
      return;
    }
    const message =
      error instanceof AiError || error instanceof ChatError
        ? error.message
        : errorText(error);
    const failed = updateChatMessage(db, assistant.id, {
      content,
      reasoning: reasoning.length > 0 ? reasoning : null,
      status: 'error',
      error: message,
      trace: trace.map((step) => ({ ...step })),
      tools,
      sources: [...sources.values()],
    });
    yield { type: 'error', message, messageId: assistant.id };
    if (failed) {
      yield { type: 'message-updated', message: failed };
    }
  }
}

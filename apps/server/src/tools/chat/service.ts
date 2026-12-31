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
const DEEPSEEK_WEB_MODEL = 'deepseek-flash';

const DEEPSEEK_WEB_TOOL_DEFINITIONS: ChatToolDefinition[] = [
  { type: 'deepseek_web_search' },
  { type: 'deepseek_read_url' },
];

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
  provider: ResolvedChatProvider,
  webEnabled: boolean,
): StoredWebSearchSettings | null {
  if (!webEnabled || provider.provider === 'deepseek') {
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
  options: {
    planMode: boolean;
    approval: boolean;
    passServerToolCalls: boolean;
  },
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
      const passServerToolCalls =
        options.passServerToolCalls &&
        Array.isArray(message.serverToolCalls) &&
        message.serverToolCalls.length > 0;
      if (message.content.trim().length > 0 || passServerToolCalls) {
        messages.push({
          role: 'assistant',
          content: message.content,
          ...(passServerToolCalls
            ? { server_tool_calls: message.serverToolCalls }
            : {}),
        });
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
  const webSettings = resolvePreparedWebSettings(
    db,
    provider,
    threadSummary.webEnabled,
  );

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
  const webSettings = resolvePreparedWebSettings(
    db,
    provider,
    threadSummary.webEnabled,
  );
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
  const webSettings = resolvePreparedWebSettings(
    db,
    provider,
    threadSummary.webEnabled,
  );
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

interface DeepSeekWebSource {
  title: string | null;
  url: string;
  snippet: string | null;
  siteName: string | null;
  publishedAt: string | null;
}

interface DeepSeekWebPage {
  url: string;
  title: string | null;
  publishedAt: string | null;
}

interface DeepSeekWebCallInfo {
  id: string;
  type: string;
  kind: string;
  action: Record<string, unknown>;
  status: string;
  sources: DeepSeekWebSource[];
  page: DeepSeekWebPage | null;
  errorCode: string | null;
}

interface DeepSeekWebCallUpdate {
  id: string;
  type?: string;
  kind?: string;
  action?: Record<string, unknown>;
  status?: string;
  sources?: DeepSeekWebSource[];
  page?: DeepSeekWebPage | null;
  errorCode?: string | null;
}

function stringValue(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0
    ? value.trim()
    : null;
}

function parseDeepSeekCallUpdate(
  raw: unknown,
  fallbackId: string,
): DeepSeekWebCallUpdate | null {
  if (!isRecord(raw)) {
    return null;
  }
  const update: DeepSeekWebCallUpdate = {
    id: stringValue(raw.id) ?? fallbackId,
  };
  const type = stringValue(raw.type);
  if (type) update.type = type;
  const kind = stringValue(raw.kind);
  if (kind) update.kind = kind;
  if (isRecord(raw.action)) {
    update.action = raw.action;
  }
  const status = stringValue(raw.status);
  if (status) update.status = status;
  if (Array.isArray(raw.sources)) {
    update.sources = raw.sources
      .filter(isRecord)
      .map((source) => ({
        title: stringValue(source.title),
        url: stringValue(source.url) ?? '',
        snippet: stringValue(source.snippet),
        siteName: stringValue(source.site_name),
        publishedAt: stringValue(source.published_at),
      }))
      .filter((source) => source.url.length > 0);
  }
  if ('page' in raw) {
    if (isRecord(raw.page)) {
      const url = stringValue(raw.page.url) ?? '';
      update.page = url
        ? {
            url,
            title: stringValue(raw.page.title),
            publishedAt: stringValue(raw.page.published_at),
          }
        : null;
    } else {
      update.page = null;
    }
  }
  if ('error' in raw) {
    update.errorCode = isRecord(raw.error)
      ? stringValue(raw.error.code) ?? 'unavailable'
      : null;
  }
  return update;
}

function mergeDeepSeekCall(
  existing: DeepSeekWebCallInfo | undefined,
  update: DeepSeekWebCallUpdate,
): DeepSeekWebCallInfo {
  return {
    id: update.id,
    type: update.type ?? existing?.type ?? '',
    kind: update.kind ?? existing?.kind ?? '',
    action: update.action ?? existing?.action ?? {},
    status: update.status ?? existing?.status ?? '',
    sources: update.sources ?? existing?.sources ?? [],
    page: update.page !== undefined ? update.page : existing?.page ?? null,
    errorCode:
      update.errorCode !== undefined
        ? update.errorCode
        : existing?.errorCode ?? null,
  };
}

function deepSeekCallToolName(call: DeepSeekWebCallInfo): string {
  if (call.type) {
    return call.type;
  }
  const actionType = stringValue(call.action.type);
  return actionType === 'read_link'
    ? 'deepseek_read_url'
    : 'deepseek_web_search';
}

function deepSeekCallInput(call: DeepSeekWebCallInfo): string {
  const queries = Array.isArray(call.action.queries)
    ? call.action.queries.filter(
        (value): value is string =>
          typeof value === 'string' && value.trim().length > 0,
      )
    : [];
  const actionType = stringValue(call.action.type) ?? '';
  if (actionType === 'search' || queries.length > 0) {
    return queries.length > 0 ? queries.join(' · ') : 'Image search';
  }
  if (actionType === 'find_in_page') {
    const url = stringValue(call.action.url) ?? '';
    const pattern = stringValue(call.action.pattern);
    return pattern ? `${url} — “${pattern}”` : url;
  }
  const url = stringValue(call.action.url);
  if (url) {
    return url;
  }
  return JSON.stringify(call.action).slice(0, 200);
}

function deepSeekCallTraceTitle(call: DeepSeekWebCallInfo): string {
  const actionType = stringValue(call.action.type) ?? '';
  const input = deepSeekCallInput(call);
  if (actionType === 'search' || Array.isArray(call.action.queries)) {
    return input ? `Searching the web: ${input}` : 'Searching the web';
  }
  if (actionType === 'find_in_page') {
    return `Finding text in page: ${input}`;
  }
  if (actionType === 'open_page') {
    return `Opening page: ${input}`;
  }
  if (actionType === 'read_link' || call.type === 'deepseek_read_url') {
    return `Reading page: ${input}`;
  }
  return input ? `Searching the web: ${input}` : 'Using DeepSeek web tool';
}

function deepSeekCallOutput(call: DeepSeekWebCallInfo): string | null {
  const actionType = stringValue(call.action.type) ?? '';
  const queries = Array.isArray(call.action.queries)
    ? call.action.queries.filter(
        (value): value is string =>
          typeof value === 'string' && value.trim().length > 0,
      )
    : [];
  const parts: string[] = [];
  if (actionType === 'search' || queries.length > 0) {
    if (queries.length > 0) {
      parts.push(`Queries: ${queries.join(', ')}`);
    }
    if (call.sources.length > 0) {
      parts.push(
        call.sources
          .map(
            (source, index) =>
              `${index + 1}. ${source.title ?? source.url}\n   ${source.url}${
                source.snippet ? `\n   ${source.snippet}` : ''
              }`,
          )
          .join('\n'),
      );
    }
  } else if (
    actionType === 'open_page' ||
    actionType === 'find_in_page' ||
    actionType === 'read_link'
  ) {
    if (call.page) {
      parts.push(`${call.page.title ?? call.page.url}\n${call.page.url}`);
    } else {
      const url = stringValue(call.action.url);
      if (url) parts.push(url);
    }
    const pattern = stringValue(call.action.pattern);
    if (actionType === 'find_in_page' && pattern) {
      parts.push(`Pattern: ${pattern}`);
    }
  } else if (call.page) {
    parts.push(`${call.page.title ?? call.page.url}\n${call.page.url}`);
  } else if (Object.keys(call.action).length > 0) {
    parts.push(JSON.stringify(call.action));
  }
  return parts.length > 0 ? parts.join('\n\n') : null;
}

function addDeepSeekSource(
  sources: Map<string, ChatSource>,
  input: {
    id: string;
    title: string | null;
    url: string;
    subtitle: string | null;
  },
): void {
  const url = input.url.trim();
  if (url.length === 0) {
    return;
  }
  for (const existing of sources.values()) {
    if (existing.type === 'web' && existing.url === url) {
      if (existing.title === existing.url && input.title) {
        existing.title = input.title;
      }
      if (!existing.subtitle && input.subtitle) {
        existing.subtitle = input.subtitle;
      }
      return;
    }
  }
  let id = input.id;
  let suffix = 2;
  while (sources.has(id)) {
    id = `${input.id}-${suffix}`;
    suffix += 1;
  }
  sources.set(id, {
    id,
    type: 'web',
    title: input.title?.trim() || url,
    url,
    subtitle: input.subtitle,
  });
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
  const deepSeekWeb =
    prepared.provider.provider === 'deepseek' && prepared.webEnabled;
  const deepSeekCalls = new Map<string, DeepSeekWebCallInfo>();
  let deepSeekServerToolCalls: unknown[] = [];
  let deepSeekAnnotations: unknown[] = [];

  const emitToolState = function* (): Generator<ChatStreamEvent> {
    yield { type: 'tools', messageId: assistant.id, tools: [...tools] };
    yield { type: 'trace', messageId: assistant.id, trace: trace.map((s) => ({ ...s })) };
    yield { type: 'sources', messageId: assistant.id, sources: [...sources.values()] };
  };

  const applyDeepSeekCall = (
    raw: unknown,
    fallbackId: string,
    options: { defaultStatus?: string } = {},
  ): void => {
    const update = parseDeepSeekCallUpdate(raw, fallbackId);
    if (!update) {
      return;
    }
    const existing = deepSeekCalls.get(update.id);
    const merged = mergeDeepSeekCall(existing, {
      ...update,
      status: update.status ?? options.defaultStatus,
    });
    deepSeekCalls.set(merged.id, merged);
    const uiStatus: ChatToolCall['status'] =
      merged.errorCode || merged.status === 'failed'
        ? 'error'
        : merged.status === 'completed'
          ? 'complete'
          : 'running';
    const name = deepSeekCallToolName(merged);
    const input = deepSeekCallInput(merged);
    const output = deepSeekCallOutput(merged);
    const error = merged.errorCode
      ? `DeepSeek web tool failed: ${merged.errorCode}`
      : null;
    const existingTool = tools.find((item) => item.id === merged.id);
    if (existingTool) {
      existingTool.name = name;
      existingTool.status = uiStatus;
      existingTool.input = input;
      existingTool.output = output;
      existingTool.error = error;
    } else {
      tools.push({
        id: merged.id,
        name,
        status: uiStatus,
        input,
        output,
        error,
      });
    }
    const stepId = `deepseek-tool-${merged.id}`;
    const traceStatus =
      uiStatus === 'complete'
        ? 'complete'
        : uiStatus === 'error'
          ? 'error'
          : 'running';
    let step = trace.find((item) => item.id === stepId);
    if (!step) {
      step = {
        id: stepId,
        title: deepSeekCallTraceTitle(merged),
        status: traceStatus,
      };
      trace.push(step);
    } else {
      step.title = deepSeekCallTraceTitle(merged);
      step.status = traceStatus;
    }
    if (uiStatus === 'error' && error) {
      step.detail = error;
    }
    merged.sources.forEach((source, index) => {
      const details =
        source.snippet ??
        (source.siteName && source.publishedAt
          ? `${source.siteName} · ${source.publishedAt}`
          : source.siteName ?? source.publishedAt);
      addDeepSeekSource(sources, {
        id: `deepseek-${merged.id}-source-${index}`,
        title: source.title,
        url: source.url,
        subtitle: details ? details.slice(0, 180) : null,
      });
    });
    if (merged.page) {
      addDeepSeekSource(sources, {
        id: `deepseek-${merged.id}-page`,
        title: merged.page.title,
        url: merged.page.url,
        subtitle: merged.page.publishedAt
          ? `Read page · ${merged.page.publishedAt}`
          : 'Read page',
      });
    }
  };

  const applyDeepSeekFinalState = (steps: unknown[]): void => {
    steps.forEach((rawStep, stepPosition) => {
      if (!isRecord(rawStep) || !Array.isArray(rawStep.calls)) {
        return;
      }
      const stepIndex =
        typeof rawStep.index === 'number' ? rawStep.index : stepPosition;
      rawStep.calls.forEach((rawCall, callIndex) => {
        const fallbackId = `deepseek-${stepIndex}-${callIndex}`;
        applyDeepSeekCall(rawCall, fallbackId, {
          defaultStatus: 'completed',
        });
      });
    });
  };

  const applyDeepSeekAnnotations = (annotations: unknown[]): void => {
    annotations.forEach((raw, index) => {
      if (!isRecord(raw)) {
        return;
      }
      const citation = isRecord(raw.url_citation) ? raw.url_citation : null;
      if (!citation) {
        return;
      }
      const url = stringValue(citation.url);
      if (!url) {
        return;
      }
      addDeepSeekSource(sources, {
        id: `deepseek-citation-${index}`,
        title: stringValue(citation.title),
        url,
        subtitle: 'Cited source',
      });
    });
  };

  try {
    const messages = buildProviderMessages(db, prepared.history, {
      planMode: prepared.planMode,
      approval: prepared.approval,
      passServerToolCalls: prepared.provider.provider === 'deepseek',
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
      ? deepSeekWeb
        ? DEEPSEEK_WEB_TOOL_DEFINITIONS
        : WEB_TOOL_DEFINITIONS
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
          model: deepSeekWeb ? DEEPSEEK_WEB_MODEL : undefined,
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
          } else if (event.type === 'server_tool_event') {
            const serverEvent = event.event;
            const eventType = stringValue(serverEvent.type);
            if (
              (eventType === 'call_started' ||
                eventType === 'call_completed') &&
              isRecord(serverEvent.call)
            ) {
              const rawCall = serverEvent.call;
              const step =
                typeof serverEvent.step === 'number' ? serverEvent.step : 0;
              const callIndex =
                typeof rawCall.index === 'number' ? rawCall.index : 0;
              const fallbackId =
                stringValue(rawCall.id) ?? `deepseek-${step}-${callIndex}`;
              applyDeepSeekCall(rawCall, fallbackId, {
                defaultStatus:
                  eventType === 'call_started' ? 'running' : 'completed',
              });
              yield* emitToolState();
            }
          } else if (event.type === 'done') {
            toolCalls = event.toolCalls;
            if (event.serverToolCalls) {
              deepSeekServerToolCalls = event.serverToolCalls;
            }
            if (event.annotations) {
              deepSeekAnnotations = event.annotations;
            }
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

      if (deepSeekWeb) {
        if (deepSeekServerToolCalls.length > 0) {
          applyDeepSeekFinalState(deepSeekServerToolCalls);
        }
        if (deepSeekAnnotations.length > 0) {
          applyDeepSeekAnnotations(deepSeekAnnotations);
        }
        if (
          deepSeekServerToolCalls.length > 0 ||
          deepSeekAnnotations.length > 0
        ) {
          yield* emitToolState();
        }
        break;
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
      serverToolCalls: deepSeekServerToolCalls,
      annotations: deepSeekAnnotations,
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
        serverToolCalls: deepSeekServerToolCalls,
        annotations: deepSeekAnnotations,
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
      serverToolCalls: deepSeekServerToolCalls,
      annotations: deepSeekAnnotations,
    });
    yield { type: 'error', message, messageId: assistant.id };
    if (failed) {
      yield { type: 'message-updated', message: failed };
    }
  }
}

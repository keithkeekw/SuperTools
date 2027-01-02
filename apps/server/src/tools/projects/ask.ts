import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  AskStep,
  ProjectAskMessage,
  ProjectAskSource,
  ProjectAskSourceKind,
  ProjectAskStreamEvent,
  ProjectAskThread,
  ProjectAskThreadSummary,
  ProjectDetail,
  ProjectStatus,
} from '@supertools/shared';
import { AiError, getStoredAiSettings } from '../../ai/settings.ts';
import { embedTexts } from '../../ai/provider.ts';
import { cosineSimilarity, decodeVector } from '../../ai/vectors.ts';
import {
  chatCompletion,
  streamChatCompletion,
  type ChatMessage,
} from '../../ai/chat-provider.ts';
import {
  resolveChatProvider,
  type ResolvedChatProvider,
} from '../../ai/chat-settings.ts';
import { ProjectError, getProjectDetail } from './repository.ts';

const MAX_QUESTION_LENGTH = 2000;
const MAX_THREAD_TITLE_LENGTH = 120;
const MAX_AUTO_TITLE_LENGTH = 72;
const MAX_CONTEXT_CHUNKS = 8;
const MAX_CHUNKS_PER_SOURCE = 2;
const MAX_CONTEXT_CHARS = 12_000;
const MAX_HISTORY_MESSAGES = 12;
const MAX_SUGGESTIONS = 3;
const FALLBACK_SUGGESTIONS = [
  'What is the current status and progress of this project?',
  'Which tasks are still open or pending?',
  'What do the latest project notes say?',
];

interface ThreadRow {
  id: string;
  project_id: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count?: number;
}

interface MessageRow {
  id: string;
  thread_id: string;
  role: 'user' | 'assistant';
  content: string;
  steps_json: string;
  sources_json: string;
  suggestions_json: string;
  provider: string | null;
  model: string | null;
  created_at: string;
}

interface ChunkRow {
  chunk_id: string;
  source: ProjectAskSourceKind;
  source_id: string;
  title: string;
  subtitle: string | null;
  content: string;
  embedding: Uint8Array;
  dimensions: number;
}

interface RetrievedChunk {
  chunkId: string;
  source: ProjectAskSourceKind;
  sourceId: string;
  title: string;
  subtitle: string;
  content: string;
  score: number;
}

interface RetrievalResult {
  sources: ProjectAskSource[];
  contextText: string;
  chunkCount: number;
  sourceCount: number;
}

export interface PreparedProjectAsk {
  thread: ProjectAskThread;
  question: string;
  userMessage: ProjectAskMessage;
  provider: ResolvedChatProvider;
  messages: ChatMessage[];
  sources: ProjectAskSource[];
  retrievalDetail: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseJsonArray<T>(value: string): T[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function rowToThreadSummary(row: ThreadRow): ProjectAskThreadSummary {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    messageCount: row.message_count ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToMessage(row: MessageRow): ProjectAskMessage {
  return {
    id: row.id,
    threadId: row.thread_id,
    role: row.role,
    content: row.content,
    steps: parseJsonArray<AskStep>(row.steps_json),
    sources: parseJsonArray<ProjectAskSource>(row.sources_json),
    suggestions: parseJsonArray<string>(row.suggestions_json),
    provider: row.provider,
    model: row.model,
    createdAt: row.created_at,
  };
}

function projectExists(db: DatabaseSync, projectId: string): boolean {
  return (
    db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId) !==
    undefined
  );
}

export function listProjectAskThreads(
  db: DatabaseSync,
  projectId: string,
): ProjectAskThreadSummary[] | undefined {
  if (!projectExists(db, projectId)) {
    return undefined;
  }
  const rows = db
    .prepare(
      `SELECT t.id, t.project_id, t.title, t.created_at, t.updated_at,
              (SELECT COUNT(*) FROM project_ask_messages m WHERE m.thread_id = t.id)
                AS message_count
       FROM project_ask_threads t
       WHERE t.project_id = ?
       ORDER BY t.updated_at DESC, t.created_at DESC, t.id DESC`,
    )
    .all(projectId) as unknown as ThreadRow[];
  return rows.map(rowToThreadSummary);
}

function normalizeThreadTitle(value: unknown): string {
  if (value === undefined || value === null) {
    return 'New Chat';
  }
  if (typeof value !== 'string') {
    throw new ProjectError(400, 'Thread title must be text.');
  }
  const title = value.trim();
  if (title.length === 0) {
    return 'New Chat';
  }
  if (title.length > MAX_THREAD_TITLE_LENGTH) {
    throw new ProjectError(
      400,
      `Thread title must be ${MAX_THREAD_TITLE_LENGTH} characters or fewer.`,
    );
  }
  return title;
}

export function createProjectAskThread(
  db: DatabaseSync,
  projectId: string,
  input: unknown,
): ProjectAskThread {
  if (!projectExists(db, projectId)) {
    throw new ProjectError(404, 'Project not found.');
  }
  if (input !== undefined && input !== null && !isRecord(input)) {
    throw new ProjectError(400, 'Thread details must be an object.');
  }
  const body = (input ?? {}) as { title?: unknown };
  const title = normalizeThreadTitle(body.title);
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO project_ask_threads
       (id, project_id, title, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(id, projectId, title, now, now);
  return {
    id,
    projectId,
    title,
    messageCount: 0,
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

export function getProjectAskThread(
  db: DatabaseSync,
  projectId: string,
  threadId: string,
): ProjectAskThread | undefined {
  const row = db
    .prepare(
      `SELECT id, project_id, title, created_at, updated_at
       FROM project_ask_threads
       WHERE id = ? AND project_id = ?`,
    )
    .get(threadId, projectId) as unknown as ThreadRow | undefined;
  if (!row) {
    return undefined;
  }
  const messageRows = db
    .prepare(
      `SELECT id, thread_id, role, content, steps_json, sources_json,
              suggestions_json, provider, model, created_at
       FROM project_ask_messages
       WHERE thread_id = ?
       ORDER BY created_at ASC, rowid ASC`,
    )
    .all(threadId) as unknown as MessageRow[];
  const messages = messageRows.map(rowToMessage);
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    messageCount: messages.length,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    messages,
  };
}

export function deleteProjectAskThread(
  db: DatabaseSync,
  projectId: string,
  threadId: string,
): boolean {
  const result = db
    .prepare(
      'DELETE FROM project_ask_threads WHERE id = ? AND project_id = ?',
    )
    .run(threadId, projectId);
  return Number(result.changes) > 0;
}

function validateQuestion(input: unknown): string {
  if (!isRecord(input)) {
    throw new ProjectError(400, 'Question details are required.');
  }
  if (typeof input.message !== 'string') {
    throw new ProjectError(400, 'Enter a question.');
  }
  const question = input.message.trim();
  if (question.length === 0) {
    throw new ProjectError(400, 'Enter a question.');
  }
  if (question.length > MAX_QUESTION_LENGTH) {
    throw new ProjectError(
      400,
      `Question must be ${MAX_QUESTION_LENGTH} characters or fewer.`,
    );
  }
  return question;
}

function autoTitleFromQuestion(question: string): string {
  const normalized = question.replace(/\s+/g, ' ').trim();
  if (normalized.length <= MAX_AUTO_TITLE_LENGTH) {
    return normalized;
  }
  return `${normalized.slice(0, MAX_AUTO_TITLE_LENGTH - 1).trimEnd()}…`;
}

function appendUserMessage(
  db: DatabaseSync,
  thread: ProjectAskThread,
  question: string,
): ProjectAskMessage {
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO project_ask_messages
       (id, thread_id, role, content, steps_json, sources_json,
        suggestions_json, provider, model, created_at)
     VALUES (?, ?, 'user', ?, '[]', '[]', '[]', NULL, NULL, ?)`,
  ).run(id, thread.id, question, now);

  if (thread.title === 'New Chat') {
    db.prepare(
      `UPDATE project_ask_threads
       SET title = ?, updated_at = ?
       WHERE id = ?`,
    ).run(autoTitleFromQuestion(question), now, thread.id);
  } else {
    db.prepare(
      'UPDATE project_ask_threads SET updated_at = ? WHERE id = ?',
    ).run(now, thread.id);
  }

  return {
    id,
    threadId: thread.id,
    role: 'user',
    content: question,
    steps: [],
    sources: [],
    suggestions: [],
    provider: null,
    model: null,
    createdAt: now,
  };
}

function saveAssistantMessage(
  db: DatabaseSync,
  threadId: string,
  data: {
    content: string;
    steps: AskStep[];
    sources: ProjectAskSource[];
    suggestions: string[];
    provider: ResolvedChatProvider;
  },
): ProjectAskMessage {
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO project_ask_messages
       (id, thread_id, role, content, steps_json, sources_json,
        suggestions_json, provider, model, created_at)
     VALUES (?, ?, 'assistant', ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    threadId,
    data.content,
    JSON.stringify(data.steps),
    JSON.stringify(data.sources),
    JSON.stringify(data.suggestions),
    data.provider.provider,
    data.provider.model,
    now,
  );
  db.prepare(
    'UPDATE project_ask_threads SET updated_at = ? WHERE id = ?',
  ).run(now, threadId);
  return {
    id,
    threadId,
    role: 'assistant',
    content: data.content,
    steps: data.steps,
    sources: data.sources,
    suggestions: data.suggestions,
    provider: data.provider.provider,
    model: data.provider.model,
    createdAt: now,
  };
}

function selectRetrievedChunks(
  rows: ChunkRow[],
  queryVector: Float32Array,
): RetrievedChunk[] {
  const scored: RetrievedChunk[] = [];
  for (const row of rows) {
    if (row.dimensions !== queryVector.length) {
      continue;
    }
    const score = cosineSimilarity(queryVector, decodeVector(row.embedding));
    if (!Number.isFinite(score)) {
      continue;
    }
    scored.push({
      chunkId: row.chunk_id,
      source: row.source,
      sourceId: row.source_id,
      title: row.title,
      subtitle: row.subtitle ?? '',
      content: row.content,
      score,
    });
  }

  scored.sort(
    (left, right) =>
      right.score - left.score ||
      left.chunkId.localeCompare(right.chunkId),
  );

  const selected: RetrievedChunk[] = [];
  const perSource = new Map<string, number>();
  let contextChars = 0;

  for (const chunk of scored) {
    if (selected.length >= MAX_CONTEXT_CHUNKS) {
      break;
    }
    const key = `${chunk.source}:${chunk.sourceId}`;
    const used = perSource.get(key) ?? 0;
    if (used >= MAX_CHUNKS_PER_SOURCE) {
      continue;
    }
    if (
      selected.length > 0 &&
      contextChars + chunk.content.length > MAX_CONTEXT_CHARS
    ) {
      continue;
    }
    selected.push(chunk);
    perSource.set(key, used + 1);
    contextChars += chunk.content.length;
  }

  return selected;
}

function buildContextAndSources(selected: RetrievedChunk[]): RetrievalResult {
  const sourceOrder: string[] = [];
  const sourceByKey = new Map<string, ProjectAskSource>();
  for (const chunk of selected) {
    const key = `${chunk.source}:${chunk.sourceId}`;
    if (!sourceByKey.has(key)) {
      sourceOrder.push(key);
      sourceByKey.set(key, {
        id: chunk.sourceId,
        kind: chunk.source,
        title: chunk.title,
        subtitle: chunk.subtitle,
      });
    }
  }

  const contextParts = selected.map((chunk) => {
    const key = `${chunk.source}:${chunk.sourceId}`;
    const sourceNumber = sourceOrder.indexOf(key) + 1;
    const subtitle = chunk.subtitle ? ` | ${chunk.subtitle}` : '';
    return `[Source ${sourceNumber}: ${chunk.title}${subtitle}]\n${chunk.content}`;
  });

  return {
    sources: sourceOrder
      .map((key) => sourceByKey.get(key))
      .filter((source): source is ProjectAskSource => source !== undefined),
    contextText: contextParts.join('\n\n'),
    chunkCount: selected.length,
    sourceCount: sourceOrder.length,
  };
}

async function retrieveProjectData(
  db: DatabaseSync,
  projectId: string,
  question: string,
): Promise<RetrievalResult> {
  const embeddingSettings = getStoredAiSettings(db);
  if (!embeddingSettings) {
    throw new AiError(
      400,
      'Embeddings provider is not configured. Configure Settings → AI → OpenRouter card to use Ask.',
    );
  }

  const rows = db
    .prepare(
      `SELECT c.id AS chunk_id, c.source, c.source_id, c.title, c.subtitle,
              c.content, c.embedding, c.dimensions
       FROM project_chunks c
       WHERE c.project_id = ? AND c.model = ?`,
    )
    .all(projectId, embeddingSettings.embeddingModel) as unknown as ChunkRow[];
  if (rows.length === 0) {
    throw new AiError(
      400,
      'No embedded project data is available for this project. Wait for project indexing to finish or check Settings → AI.',
    );
  }

  const [queryVectorValues] = await embedTexts(embeddingSettings, [question]);
  if (!queryVectorValues) {
    throw new AiError(502, 'Embedding provider returned no vector.');
  }
  const queryVector = Float32Array.from(queryVectorValues);
  const selected = selectRetrievedChunks(rows, queryVector);
  if (selected.length === 0) {
    throw new AiError(
      400,
      'No embedded project data is available for this project. Re-embed from Settings → AI and try again.',
    );
  }
  return buildContextAndSources(selected);
}

function formatProjectDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

function projectStatusLabel(status: ProjectStatus): string {
  switch (status) {
    case 'initiate':
      return 'Initiate';
    case 'in_progress':
      return 'In-Progress';
    case 'on_hold':
      return 'On-Hold';
    case 'completed':
      return 'Completed';
  }
}

function buildProjectDetailsContext(project: ProjectDetail): string {
  const lines = [
    `Title: ${project.title}`,
    `Description: ${project.description ?? 'Not recorded'}`,
    `Project Objectives: ${project.objectives ?? 'Not recorded'}`,
    `Status: ${projectStatusLabel(project.status)}`,
    `Start Date: ${formatProjectDate(project.startDate)}`,
    `Due Date: ${formatProjectDate(project.dueDate)}`,
    `Progress: ${project.progress}%`,
    `Tasks: ${project.taskCount}`,
    `Archived: ${project.archived ? 'Yes' : 'No'}`,
    ...(project.archived && project.archivedAt
      ? [`Archived At: ${formatProjectDate(project.archivedAt)}`]
      : []),
    `Stakeholders: ${
      project.stakeholders.length > 0
        ? project.stakeholders.join(', ')
        : 'None recorded'
    }`,
    `Attachments: ${
      project.attachments.length > 0
        ? project.attachments.map((attachment) => attachment.name).join(', ')
        : 'None'
    }`,
  ];
  return lines.join('\n');
}

function buildSystemPrompt(
  projectTitle: string,
  projectDetails: string,
  contextText: string,
): string {
  return [
    `You are a project assistant for ${projectTitle}.`,
    'Answer the question using ONLY the project details and project data provided below.',
    'Rules:',
    '- Do not use outside knowledge, assumptions, speculation, or information about any other project.',
    '- If the project details and project data do not contain enough information to answer, respond exactly: "I\'m not sure based on this project\'s details and data."',
    '- Use a professional, neutral, and non-judgmental tone. Avoid bias and subjective judgments.',
    '- Cite project item titles, dates, and kinds when useful, and keep the answer concise.',
    '- You are read-only. Do not claim to create, edit, or delete project items.',
    '',
    'PROJECT DETAILS:',
    projectDetails,
    'END PROJECT DETAILS.',
    '',
    'PROJECT DATA:',
    contextText,
    'END PROJECT DATA.',
  ].join('\n');
}

function buildConversationMessages(
  history: ProjectAskMessage[],
  question: string,
  systemPrompt: string,
): ChatMessage[] {
  const messages: ChatMessage[] = [{ role: 'system', content: systemPrompt }];
  const recent = history.slice(-MAX_HISTORY_MESSAGES);
  for (const message of recent) {
    if (message.role === 'user' || message.role === 'assistant') {
      messages.push({ role: message.role, content: message.content });
    }
  }
  messages.push({ role: 'user', content: question });
  return messages;
}

export async function prepareProjectAsk(
  db: DatabaseSync,
  projectId: string,
  threadId: string,
  input: unknown,
): Promise<PreparedProjectAsk> {
  const thread = getProjectAskThread(db, projectId, threadId);
  if (!thread) {
    throw new ProjectError(404, 'Ask thread not found.');
  }
  const project = getProjectDetail(db, projectId);
  if (!project) {
    throw new ProjectError(404, 'Project not found.');
  }
  const question = validateQuestion(input);
  const provider = resolveChatProvider(db);
  const retrieval = await retrieveProjectData(db, projectId, question);
  const systemPrompt = buildSystemPrompt(
    project.title,
    buildProjectDetailsContext(project),
    retrieval.contextText,
  );
  const messages = buildConversationMessages(
    thread.messages,
    question,
    systemPrompt,
  );
  const userMessage = appendUserMessage(db, thread, question);
  const retrievalDetail = `Reviewed ${retrieval.chunkCount} snippet${
    retrieval.chunkCount === 1 ? '' : 's'
  } from ${retrieval.sourceCount} project item${
    retrieval.sourceCount === 1 ? '' : 's'
  }.`;
  const profileSource: ProjectAskSource = {
    id: project.id,
    kind: 'project',
    title: project.title,
    subtitle: 'Project details',
  };
  const sources = [
    profileSource,
    ...retrieval.sources.filter(
      (source) => !(source.kind === 'project' && source.id === project.id),
    ),
  ];

  return {
    thread,
    question,
    userMessage,
    provider,
    messages,
    sources,
    retrievalDetail,
  };
}

function initialSteps(retrievalDetail: string): AskStep[] {
  return [
    {
      key: 'project',
      label: 'Reviewing project details',
      status: 'done',
    },
    {
      key: 'search',
      label: 'Searching this project’s data',
      status: 'done',
      detail: retrievalDetail,
    },
    {
      key: 'review',
      label: 'Reviewing cited sources',
      status: 'done',
    },
    {
      key: 'draft',
      label: 'Drafting response',
      status: 'running',
    },
  ];
}

function finishedSteps(retrievalDetail: string): AskStep[] {
  return initialSteps(retrievalDetail).map((step) => ({
    ...step,
    status: 'done',
  }));
}

function parseSuggestions(raw: string): string[] {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '');
  const start = cleaned.indexOf('[');
  const end = cleaned.lastIndexOf(']');
  if (start === -1 || end === -1 || end <= start) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(cleaned.slice(start, end + 1));
    if (!Array.isArray(parsed)) {
      return [];
    }
    const suggestions = parsed
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter((item) => item.length > 0 && item.length <= 160);
    return [...new Set(suggestions)].slice(0, MAX_SUGGESTIONS);
  } catch {
    return [];
  }
}

async function generateFollowUpSuggestions(
  provider: ResolvedChatProvider,
  question: string,
  answer: string,
  sources: ProjectAskSource[],
  signal: AbortSignal,
): Promise<string[]> {
  const sourceList =
    sources.length > 0
      ? sources
          .map((source) => `- ${source.title} (${source.subtitle})`)
          .join('\n')
      : '- No sources';
  const raw = await chatCompletion(
    provider,
    [
      {
        role: 'system',
        content:
          'You suggest follow-up questions for a chat about a project. Return ONLY a JSON array of 3 concise follow-up question strings. Do not include markdown.',
      },
      {
        role: 'user',
        content: `Question: ${question}\n\nAnswer: ${answer.slice(0, 4000)}\n\nSources:\n${sourceList}\n\nReturn 3 follow-up questions as a JSON array.`,
      },
    ],
    { maxTokens: 220, temperature: 0.3, signal },
  );
  const parsed = parseSuggestions(raw);
  return parsed.length > 0 ? parsed : FALLBACK_SUGGESTIONS;
}

export async function* streamProjectAskResponse(
  db: DatabaseSync,
  prepared: PreparedProjectAsk,
  signal: AbortSignal,
): AsyncGenerator<ProjectAskStreamEvent> {
  const steps = initialSteps(prepared.retrievalDetail);
  yield { type: 'steps', steps };
  yield { type: 'sources', sources: prepared.sources };

  let content = '';
  try {
    for await (const delta of streamChatCompletion(
      prepared.provider,
      prepared.messages,
      {
        maxTokens: 900,
        temperature: 0.2,
        signal,
      },
    )) {
      content += delta;
      yield { type: 'delta', delta };
    }
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unable to get an answer.';
    yield { type: 'error', message };
    return;
  }

  const finalContent = content.trim();
  if (finalContent.length === 0) {
    yield {
      type: 'error',
      message: 'Chat provider returned an empty response.',
    };
    return;
  }

  const finalSteps = finishedSteps(prepared.retrievalDetail);
  yield { type: 'steps', steps: finalSteps };

  let suggestions: string[];
  try {
    suggestions = await generateFollowUpSuggestions(
      prepared.provider,
      prepared.question,
      finalContent,
      prepared.sources,
      signal,
    );
  } catch {
    suggestions = FALLBACK_SUGGESTIONS;
  }

  const assistantMessage = saveAssistantMessage(db, prepared.thread.id, {
    content: finalContent,
    steps: finalSteps,
    sources: prepared.sources,
    suggestions,
    provider: prepared.provider,
  });

  yield { type: 'suggestions', suggestions };
  yield { type: 'done', message: assistantMessage };
}

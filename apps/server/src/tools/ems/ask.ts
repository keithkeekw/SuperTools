import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  AskMessage,
  AskSource,
  AskStep,
  AskStreamEvent,
  AskThread,
  AskThreadSummary,
  Employee,
  EmployeeStatus,
  EmsNoteSentiment,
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
import { EmsError, getEmployee } from './repository.ts';

const MAX_QUESTION_LENGTH = 2000;
const MAX_THREAD_TITLE_LENGTH = 120;
const MAX_AUTO_TITLE_LENGTH = 72;
const MAX_CONTEXT_CHUNKS = 8;
const MAX_CHUNKS_PER_NOTE = 2;
const MAX_CONTEXT_CHARS = 12_000;
const MAX_HISTORY_MESSAGES = 12;
const MAX_SUGGESTIONS = 3;
const FALLBACK_SUGGESTIONS = [
  'Can you summarize the key points from these notes?',
  'What recent feedback is included in the notes?',
  'What areas for improvement are mentioned?',
];

interface ThreadRow {
  id: string;
  employee_id: string;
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
  note_id: string;
  note_title: string | null;
  note_date: string;
  note_type_name: string;
  sentiment: EmsNoteSentiment;
  source: 'note' | 'attachment';
  attachment_name: string | null;
  content: string;
  embedding: Uint8Array;
  dimensions: number;
}

interface RetrievedChunk {
  chunkId: string;
  noteId: string;
  noteTitle: string;
  noteDate: string;
  noteTypeName: string;
  sentiment: EmsNoteSentiment;
  source: 'note' | 'attachment';
  attachmentName: string | null;
  content: string;
  score: number;
}

interface RetrievalResult {
  sources: AskSource[];
  contextText: string;
  chunkCount: number;
  noteCount: number;
}

export interface PreparedAsk {
  thread: AskThread;
  question: string;
  userMessage: AskMessage;
  provider: ResolvedChatProvider;
  messages: ChatMessage[];
  sources: AskSource[];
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

function rowToThreadSummary(row: ThreadRow): AskThreadSummary {
  return {
    id: row.id,
    employeeId: row.employee_id,
    title: row.title,
    messageCount: row.message_count ?? 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToMessage(row: MessageRow): AskMessage {
  return {
    id: row.id,
    threadId: row.thread_id,
    role: row.role,
    content: row.content,
    steps: parseJsonArray<AskStep>(row.steps_json),
    sources: parseJsonArray<AskSource>(row.sources_json),
    suggestions: parseJsonArray<string>(row.suggestions_json),
    provider: row.provider,
    model: row.model,
    createdAt: row.created_at,
  };
}

function employeeExists(db: DatabaseSync, employeeId: string): boolean {
  return (
    db.prepare('SELECT id FROM employees WHERE id = ?').get(employeeId) !==
    undefined
  );
}

export function listAskThreads(
  db: DatabaseSync,
  employeeId: string,
): AskThreadSummary[] | undefined {
  if (!employeeExists(db, employeeId)) {
    return undefined;
  }
  const rows = db
    .prepare(
      `SELECT t.id, t.employee_id, t.title, t.created_at, t.updated_at,
              (SELECT COUNT(*) FROM ems_ask_messages m WHERE m.thread_id = t.id)
                AS message_count
       FROM ems_ask_threads t
       WHERE t.employee_id = ?
       ORDER BY t.updated_at DESC, t.created_at DESC, t.id DESC`,
    )
    .all(employeeId) as unknown as ThreadRow[];
  return rows.map(rowToThreadSummary);
}

function normalizeThreadTitle(value: unknown): string {
  if (value === undefined || value === null) {
    return 'New Chat';
  }
  if (typeof value !== 'string') {
    throw new EmsError(400, 'Thread title must be text.');
  }
  const title = value.trim();
  if (title.length === 0) {
    return 'New Chat';
  }
  if (title.length > MAX_THREAD_TITLE_LENGTH) {
    throw new EmsError(
      400,
      `Thread title must be ${MAX_THREAD_TITLE_LENGTH} characters or fewer.`,
    );
  }
  return title;
}

export function createAskThread(
  db: DatabaseSync,
  employeeId: string,
  input: unknown,
): AskThread {
  if (!employeeExists(db, employeeId)) {
    throw new EmsError(404, 'Employee not found.');
  }
  if (input !== undefined && input !== null && !isRecord(input)) {
    throw new EmsError(400, 'Thread details must be an object.');
  }
  const body = (input ?? {}) as { title?: unknown };
  const title = normalizeThreadTitle(body.title);
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO ems_ask_threads
       (id, employee_id, title, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(id, employeeId, title, now, now);
  return {
    id,
    employeeId,
    title,
    messageCount: 0,
    createdAt: now,
    updatedAt: now,
    messages: [],
  };
}

export function getAskThread(
  db: DatabaseSync,
  employeeId: string,
  threadId: string,
): AskThread | undefined {
  const row = db
    .prepare(
      `SELECT id, employee_id, title, created_at, updated_at
       FROM ems_ask_threads
       WHERE id = ? AND employee_id = ?`,
    )
    .get(threadId, employeeId) as unknown as ThreadRow | undefined;
  if (!row) {
    return undefined;
  }
  const messageRows = db
    .prepare(
      `SELECT id, thread_id, role, content, steps_json, sources_json,
              suggestions_json, provider, model, created_at
       FROM ems_ask_messages
       WHERE thread_id = ?
       ORDER BY created_at ASC, rowid ASC`,
    )
    .all(threadId) as unknown as MessageRow[];
  const messages = messageRows.map(rowToMessage);
  return {
    id: row.id,
    employeeId: row.employee_id,
    title: row.title,
    messageCount: messages.length,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    messages,
  };
}

export function deleteAskThread(
  db: DatabaseSync,
  employeeId: string,
  threadId: string,
): boolean {
  const result = db
    .prepare('DELETE FROM ems_ask_threads WHERE id = ? AND employee_id = ?')
    .run(threadId, employeeId);
  return Number(result.changes) > 0;
}

function validateQuestion(input: unknown): string {
  if (!isRecord(input)) {
    throw new EmsError(400, 'Question details are required.');
  }
  if (typeof input.message !== 'string') {
    throw new EmsError(400, 'Enter a question.');
  }
  const question = input.message.trim();
  if (question.length === 0) {
    throw new EmsError(400, 'Enter a question.');
  }
  if (question.length > MAX_QUESTION_LENGTH) {
    throw new EmsError(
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
  thread: AskThread,
  question: string,
): AskMessage {
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO ems_ask_messages
       (id, thread_id, role, content, steps_json, sources_json,
        suggestions_json, provider, model, created_at)
     VALUES (?, ?, 'user', ?, '[]', '[]', '[]', NULL, NULL, ?)`,
  ).run(id, thread.id, question, now);

  if (thread.title === 'New Chat') {
    db.prepare(
      `UPDATE ems_ask_threads
       SET title = ?, updated_at = ?
       WHERE id = ?`,
    ).run(autoTitleFromQuestion(question), now, thread.id);
  } else {
    db.prepare('UPDATE ems_ask_threads SET updated_at = ? WHERE id = ?').run(
      now,
      thread.id,
    );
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
    sources: AskSource[];
    suggestions: string[];
    provider: ResolvedChatProvider;
  },
): AskMessage {
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO ems_ask_messages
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
  db.prepare('UPDATE ems_ask_threads SET updated_at = ? WHERE id = ?').run(
    now,
    threadId,
  );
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
      noteId: row.note_id,
      noteTitle: row.note_title?.trim() || 'Untitled note',
      noteDate: row.note_date,
      noteTypeName: row.note_type_name,
      sentiment: row.sentiment,
      source: row.source,
      attachmentName: row.attachment_name,
      content: row.content,
      score,
    });
  }

  scored.sort(
    (left, right) =>
      right.score - left.score ||
      left.noteDate.localeCompare(right.noteDate) ||
      left.chunkId.localeCompare(right.chunkId),
  );

  const selected: RetrievedChunk[] = [];
  const perNote = new Map<string, number>();
  let contextChars = 0;

  for (const chunk of scored) {
    if (selected.length >= MAX_CONTEXT_CHUNKS) {
      break;
    }
    const used = perNote.get(chunk.noteId) ?? 0;
    if (used >= MAX_CHUNKS_PER_NOTE) {
      continue;
    }
    if (
      selected.length > 0 &&
      contextChars + chunk.content.length > MAX_CONTEXT_CHARS
    ) {
      continue;
    }
    selected.push(chunk);
    perNote.set(chunk.noteId, used + 1);
    contextChars += chunk.content.length;
  }

  return selected;
}

function buildContextAndSources(selected: RetrievedChunk[]): RetrievalResult {
  const sourceOrder: string[] = [];
  const sourceByNote = new Map<string, AskSource>();
  for (const chunk of selected) {
    if (!sourceByNote.has(chunk.noteId)) {
      sourceOrder.push(chunk.noteId);
      sourceByNote.set(chunk.noteId, {
        noteId: chunk.noteId,
        title: chunk.noteTitle,
        noteDate: chunk.noteDate,
        noteTypeName: chunk.noteTypeName,
      });
    }
  }

  const contextParts = selected.map((chunk) => {
    const noteNumber = sourceOrder.indexOf(chunk.noteId) + 1;
    const attachment =
      chunk.source === 'attachment' && chunk.attachmentName
        ? ` | Attachment: ${chunk.attachmentName}`
        : '';
    return `[Note ${noteNumber}: ${chunk.noteTitle} | Date: ${chunk.noteDate} | Type: ${chunk.noteTypeName} | Sentiment: ${chunk.sentiment}${attachment}]\n${chunk.content}`;
  });

  return {
    sources: sourceOrder
      .map((id) => sourceByNote.get(id))
      .filter((source): source is AskSource => source !== undefined),
    contextText: contextParts.join('\n\n'),
    chunkCount: selected.length,
    noteCount: sourceOrder.length,
  };
}

async function retrieveEmployeeNotes(
  db: DatabaseSync,
  employee: { id: string; fullLegalName: string },
  question: string,
): Promise<RetrievalResult> {
  const noteCount = db
    .prepare(
      'SELECT COUNT(*) AS count FROM employee_notes WHERE employee_id = ?',
    )
    .get(employee.id) as { count: number };
  if (noteCount.count === 0) {
    throw new AiError(400, 'This employee has no notes to ask about.');
  }

  const embeddingSettings = getStoredAiSettings(db);
  if (!embeddingSettings) {
    throw new AiError(
      400,
      'Embeddings provider is not configured. Configure Settings → AI → OpenRouter card to use Ask.',
    );
  }

  const rows = db
    .prepare(
      `SELECT c.id AS chunk_id, c.content, c.embedding, c.dimensions,
              c.source, a.file_name AS attachment_name,
              n.id AS note_id, n.title AS note_title, n.note_date,
              n.sentiment, t.name AS note_type_name
       FROM note_chunks c
       JOIN employee_notes n ON n.id = c.note_id
       JOIN note_types t ON t.id = n.note_type_id
       LEFT JOIN note_attachments a ON a.id = c.attachment_id
       WHERE n.employee_id = ? AND c.model = ?`,
    )
    .all(employee.id, embeddingSettings.embeddingModel) as unknown as ChunkRow[];
  if (rows.length === 0) {
    throw new AiError(
      400,
      'No embedded notes are available for this employee. Wait for note embedding to finish or check Settings → AI.',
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
      'No embedded notes are available for this employee. Re-embed notes from Settings → AI and try again.',
    );
  }
  return buildContextAndSources(selected);
}

function formatEmployeeDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value;
}

function employeeStatusLabel(status: EmployeeStatus): string {
  if (status === 'probation') {
    return 'Probation';
  }
  if (status === 'pip') {
    return 'PIP';
  }
  if (status === 'terminated') {
    return 'Terminated';
  }
  return 'Hired';
}

function buildEmployeeDetailsContext(employee: Employee): string {
  const lines = [
    `Full Legal Name: ${employee.fullLegalName}`,
    ...(employee.alsoKnownAs
      ? [`Also Known As: ${employee.alsoKnownAs}`]
      : []),
    `Employee ID: ${employee.employeeId}`,
    `Email Address: ${employee.email}`,
    `Department: ${employee.departmentName}`,
    `Team: ${employee.teamName ?? 'Not assigned'}`,
    `Birth Date: ${employee.birthDate ?? 'Not recorded'}`,
    `Date Joined: ${formatEmployeeDate(employee.dateJoined)}`,
    `Status: ${employeeStatusLabel(employee.status)}`,
    `Archived: ${employee.archived ? 'Yes' : 'No'}`,
    ...(employee.archived && employee.archivedAt
      ? [`Archived At: ${formatEmployeeDate(employee.archivedAt)}`]
      : []),
  ];
  return lines.join('\n');
}

function buildSystemPrompt(
  employeeName: string,
  employeeDetails: string,
  contextText: string,
): string {
  return [
    `You are an employee assistant for ${employeeName}.`,
    'Answer the question using ONLY the employee details and employee notes provided below.',
    'Rules:',
    '- Do not use outside knowledge, assumptions, speculation, or information about any other employee.',
    '- If the employee details and notes do not contain enough information to answer, respond exactly: "I\'m not sure based on this employee\'s details and notes."',
    '- Use a professional, neutral, and non-judgmental tone. Avoid bias and subjective judgments.',
    '- Cite note titles and dates when useful, and keep the answer concise.',
    '',
    'EMPLOYEE DETAILS:',
    employeeDetails,
    'END EMPLOYEE DETAILS.',
    '',
    'EMPLOYEE NOTES:',
    contextText,
    'END EMPLOYEE NOTES.',
  ].join('\n');
}

function buildConversationMessages(
  history: AskMessage[],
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

export async function prepareAsk(
  db: DatabaseSync,
  employeeId: string,
  threadId: string,
  input: unknown,
): Promise<PreparedAsk> {
  const thread = getAskThread(db, employeeId, threadId);
  if (!thread) {
    throw new EmsError(404, 'Ask thread not found.');
  }
  const employee = getEmployee(db, employeeId);
  if (!employee) {
    throw new EmsError(404, 'Employee not found.');
  }
  const question = validateQuestion(input);
  const provider = resolveChatProvider(db);
  const retrieval = await retrieveEmployeeNotes(
    db,
    { id: employee.id, fullLegalName: employee.fullLegalName },
    question,
  );
  const systemPrompt = buildSystemPrompt(
    employee.fullLegalName,
    buildEmployeeDetailsContext(employee),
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
  } from ${retrieval.noteCount} note${retrieval.noteCount === 1 ? '' : 's'}.`;

  return {
    thread,
    question,
    userMessage,
    provider,
    messages,
    sources: retrieval.sources,
    retrievalDetail,
  };
}

function initialSteps(retrievalDetail: string): AskStep[] {
  return [
    {
      key: 'employee',
      label: 'Reviewing employee details',
      status: 'done',
    },
    {
      key: 'search',
      label: 'Searching this employee’s notes',
      status: 'done',
      detail: retrievalDetail,
    },
    {
      key: 'review',
      label: 'Reviewing cited notes',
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
  sources: AskSource[],
  signal: AbortSignal,
): Promise<string[]> {
  const sourceList =
    sources.length > 0
      ? sources
          .map(
            (source) =>
              `- ${source.title} (${source.noteDate}, ${source.noteTypeName})`,
          )
          .join('\n')
      : '- No sources';
  const raw = await chatCompletion(
    provider,
    [
      {
        role: 'system',
        content:
          'You suggest follow-up questions for a chat about employee notes. Return ONLY a JSON array of 3 concise follow-up question strings. Do not include markdown.',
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

export async function* streamAskResponse(
  db: DatabaseSync,
  prepared: PreparedAsk,
  signal: AbortSignal,
): AsyncGenerator<AskStreamEvent> {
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

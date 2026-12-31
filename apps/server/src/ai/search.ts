import type { DatabaseSync } from 'node:sqlite';
import type {
  EmsNoteSentiment,
  EmsNoteStatus,
  SemanticSearchResult,
} from '@supertools/shared';
import { cosineSimilarity, decodeVector } from './vectors.ts';
import { embedTexts } from './provider.ts';
import { AiError, getStoredAiSettings } from './settings.ts';

export interface SemanticSearchOptions {
  employeeId: string;
  query: unknown;
  noteTypeId?: unknown;
  sentiment?: unknown;
  status?: unknown;
  hasAttachments?: unknown;
  dateFrom?: unknown;
  dateTo?: unknown;
}

function parseIsoDateFilter(value: unknown, label: string): string | null {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  if (typeof value !== 'string') {
    throw new AiError(400, `${label} date filter is invalid.`);
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new AiError(400, `${label} date filter is invalid.`);
  }
  const year = Number(trimmed.slice(0, 4));
  const month = Number(trimmed.slice(5, 7));
  const day = Number(trimmed.slice(8, 10));
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (
    parsed.getUTCFullYear() !== year ||
    parsed.getUTCMonth() !== month - 1 ||
    parsed.getUTCDate() !== day
  ) {
    throw new AiError(400, `${label} date filter is invalid.`);
  }
  return trimmed;
}

function parseBooleanFilter(value: unknown): boolean | null {
  if (value === true || value === 'true' || value === '1') {
    return true;
  }
  if (value === false || value === 'false' || value === '0') {
    return false;
  }
  return null;
}

export async function semanticSearchNotes(
  db: DatabaseSync,
  options: SemanticSearchOptions,
): Promise<{ query: string; results: SemanticSearchResult[] }> {
  const employee = db
    .prepare('SELECT id FROM employees WHERE id = ?')
    .get(options.employeeId);
  if (!employee) {
    throw new AiError(404, 'Employee not found.');
  }
  if (typeof options.query !== 'string' || options.query.trim().length === 0) {
    throw new AiError(400, 'Enter a search query.');
  }
  const query = options.query.trim();
  if (query.length > 2000) {
    throw new AiError(400, 'Search query must be 2,000 characters or fewer.');
  }

  const settings = getStoredAiSettings(db);
  if (!settings) {
    throw new AiError(
      400,
      'AI provider is not configured. Configure Settings → AI → OpenRouter card to use semantic search.',
    );
  }

  let sentiment: EmsNoteSentiment | null = null;
  if (typeof options.sentiment === 'string' && options.sentiment.length > 0) {
    const normalized = options.sentiment.trim().toLowerCase();
    if (
      normalized !== 'positive' &&
      normalized !== 'neutral' &&
      normalized !== 'negative'
    ) {
      throw new AiError(400, 'Sentiment filter is invalid.');
    }
    sentiment = normalized;
  }
  let status: EmsNoteStatus | null = null;
  if (typeof options.status === 'string' && options.status.length > 0) {
    const normalized = options.status.trim().toLowerCase();
    if (
      normalized !== 'backlog' &&
      normalized !== 'ongoing' &&
      normalized !== 'pending' &&
      normalized !== 'completed'
    ) {
      throw new AiError(400, 'Status filter is invalid.');
    }
    status = normalized;
  }
  const noteTypeId =
    typeof options.noteTypeId === 'string' && options.noteTypeId.trim().length > 0
      ? options.noteTypeId.trim()
      : null;
  const hasAttachments = parseBooleanFilter(options.hasAttachments);
  const dateFrom = parseIsoDateFilter(options.dateFrom, 'From');
  const dateTo = parseIsoDateFilter(options.dateTo, 'To');
  if (dateFrom !== null && dateTo !== null && dateFrom > dateTo) {
    throw new AiError(400, 'From date must be on or before To date.');
  }

  const [queryVectorValues] = await embedTexts(settings, [query]);
  if (!queryVectorValues) {
    throw new AiError(502, 'Embedding provider returned no vector.');
  }
  const queryVector = Float32Array.from(queryVectorValues);

  const conditions = ['n.employee_id = ?', 'c.model = ?'];
  const params: (string | number)[] = [options.employeeId, settings.embeddingModel];
  if (noteTypeId !== null) {
    conditions.push('n.note_type_id = ?');
    params.push(noteTypeId);
  }
  if (sentiment !== null) {
    conditions.push('n.sentiment = ?');
    params.push(sentiment);
  }
  if (status !== null) {
    conditions.push('n.status = ?');
    params.push(status);
  }
  if (hasAttachments === true) {
    conditions.push(
      'EXISTS (SELECT 1 FROM note_attachments a WHERE a.note_id = n.id)',
    );
  } else if (hasAttachments === false) {
    conditions.push(
      'NOT EXISTS (SELECT 1 FROM note_attachments a WHERE a.note_id = n.id)',
    );
  }
  if (dateFrom !== null) {
    conditions.push('n.note_date >= ?');
    params.push(dateFrom);
  }
  if (dateTo !== null) {
    conditions.push('n.note_date <= ?');
    params.push(dateTo);
  }

  const rows = db
    .prepare(
      `SELECT c.note_id AS note_id, c.embedding AS embedding,
              c.dimensions AS dimensions
       FROM note_chunks c
       JOIN employee_notes n ON n.id = c.note_id
       WHERE ${conditions.join(' AND ')}`,
    )
    .all(...params) as unknown as {
    note_id: string;
    embedding: Uint8Array;
    dimensions: number;
  }[];

  const bestByNote = new Map<string, number>();
  for (const row of rows) {
    if (row.dimensions !== queryVector.length) {
      continue;
    }
    const vector = decodeVector(row.embedding);
    const score = cosineSimilarity(queryVector, vector);
    if (!Number.isFinite(score)) {
      continue;
    }
    const previous = bestByNote.get(row.note_id);
    if (previous === undefined || score > previous) {
      bestByNote.set(row.note_id, score);
    }
  }

  const results: SemanticSearchResult[] = [...bestByNote.entries()]
    .map(([noteId, score]) => ({ noteId, score }))
    .sort(
      (left, right) =>
        right.score - left.score || left.noteId.localeCompare(right.noteId),
    )
    .slice(0, 100);

  return { query, results };
}

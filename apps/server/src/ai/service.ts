import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { chunkText } from './chunk.ts';
import { extractAttachmentText } from './extract.ts';
import { embedTexts } from './provider.ts';
import { getStoredAiSettings } from './settings.ts';
import { encodeVector } from './vectors.ts';
import {
  getNoteAttachmentsForEmbedding,
  getNoteForEmbedding,
  listAllNoteIds,
  listPendingNoteIds,
  markAllNotesForReembed,
} from '../tools/ems/notes.ts';

interface PreparedChunk {
  source: 'note' | 'attachment';
  attachmentId: string | null;
  chunkIndex: number;
  content: string;
}

export class EmbeddingService {
  private readonly db: DatabaseSync;
  private readonly controller = new AbortController();
  private readonly pending = new Set<string>();
  private timer: NodeJS.Timeout | null = null;
  private drainPromise: Promise<void> | null = null;
  private closed = false;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  start(): void {
    const ids = listPendingNoteIds(this.db);
    this.enqueueMany(ids);
  }

  enqueue(noteId: string): void {
    if (this.closed) {
      return;
    }
    this.pending.add(noteId);
    this.schedule();
  }

  enqueueMany(noteIds: string[]): void {
    if (this.closed) {
      return;
    }
    for (const id of noteIds) {
      this.pending.add(id);
    }
    if (noteIds.length > 0) {
      this.schedule();
    }
  }

  reembedAll(): number {
    const count = markAllNotesForReembed(this.db);
    this.enqueueMany(listAllNoteIds(this.db));
    return count;
  }

  async close(): Promise<void> {
    this.closed = true;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.controller.abort();
    if (this.drainPromise) {
      await this.drainPromise.catch(() => undefined);
    }
  }

  private schedule(): void {
    if (this.closed || this.timer || this.drainPromise) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.drain();
    }, 0);
    this.timer.unref?.();
  }

  private async drain(): Promise<void> {
    if (this.drainPromise) {
      return;
    }
    this.drainPromise = this.runDrain();
    try {
      await this.drainPromise;
    } finally {
      this.drainPromise = null;
      if (!this.closed && this.pending.size > 0) {
        this.schedule();
      }
    }
  }

  private async runDrain(): Promise<void> {
    while (!this.closed && this.pending.size > 0) {
      const first = this.pending.values().next();
      if (first.done) {
        break;
      }
      const noteId = first.value;
      this.pending.delete(noteId);
      await this.processNote(noteId).catch(() => undefined);
    }
  }

  private async processNote(noteId: string): Promise<void> {
    if (this.closed) {
      this.pending.add(noteId);
      return;
    }
    const note = getNoteForEmbedding(this.db, noteId);
    if (!note) {
      return;
    }

    const attachments = getNoteAttachmentsForEmbedding(this.db, noteId);
    const now = new Date().toISOString();
    const attachmentOutcomes = new Map<
      string,
      {
        embeddingStatus: 'pending' | 'skipped' | 'failed';
        error: string | null;
        text: string | null;
      }
    >();

    for (const attachment of attachments) {
      let extractStatus = attachment.extract_status;
      let extractedText = attachment.extracted_text;
      let extractError = attachment.extract_error;
      if (extractStatus === 'pending') {
        const result = await extractAttachmentText(
          attachment.file_name,
          Buffer.from(attachment.data),
        );
        extractStatus = result.status;
        extractedText = result.text;
        extractError = result.error;
        try {
          this.db
            .prepare(
              `UPDATE note_attachments SET extract_status = ?,
                 extracted_text = ?, extract_error = ?, updated_at = ?
               WHERE id = ?`,
            )
            .run(extractStatus, extractedText, extractError, now, attachment.id);
        } catch {
          return;
        }
      }

      if (extractStatus === 'extracted' && extractedText?.trim()) {
        attachmentOutcomes.set(attachment.id, {
          embeddingStatus: 'pending',
          error: null,
          text: extractedText,
        });
      } else if (extractStatus === 'failed') {
        attachmentOutcomes.set(attachment.id, {
          embeddingStatus: 'failed',
          error: extractError ?? 'Text extraction failed.',
          text: null,
        });
      } else {
        attachmentOutcomes.set(attachment.id, {
          embeddingStatus: 'skipped',
          error: null,
          text: null,
        });
      }
    }

    if (this.closed) {
      this.pending.add(noteId);
      return;
    }

    const settings = getStoredAiSettings(this.db);
    if (!settings) {
      this.markFailed(noteId, 'AI provider is not configured.', attachmentOutcomes);
      return;
    }

    const prepared: PreparedChunk[] = [];
    const noteText = [note.title ?? '', note.body]
      .filter((part) => part.trim().length > 0)
      .join('\n\n');
    for (const [index, content] of chunkText(noteText).entries()) {
      prepared.push({
        source: 'note',
        attachmentId: null,
        chunkIndex: index,
        content,
      });
    }
    for (const attachment of attachments) {
      const outcome = attachmentOutcomes.get(attachment.id);
      if (!outcome || outcome.embeddingStatus !== 'pending' || !outcome.text) {
        continue;
      }
      for (const [index, content] of chunkText(outcome.text).entries()) {
        prepared.push({
          source: 'attachment',
          attachmentId: attachment.id,
          chunkIndex: index,
          content,
        });
      }
    }

    let vectors: number[][];
    try {
      vectors = await embedTexts(
        settings,
        prepared.map((chunk) => chunk.content),
        this.controller.signal,
      );
    } catch (error) {
      if (this.closed) {
        this.pending.add(noteId);
        return;
      }
      const message =
        error instanceof Error ? error.message : 'Unable to create embeddings.';
      this.markFailed(noteId, message, attachmentOutcomes);
      return;
    }

    if (this.closed) {
      this.pending.add(noteId);
      return;
    }

    const model = settings.embeddingModel;
    const embeddedAt = new Date().toISOString();
    try {
      this.db.exec('BEGIN');
      try {
        this.db.prepare('DELETE FROM note_chunks WHERE note_id = ?').run(noteId);
        const insertChunk = this.db.prepare(
          `INSERT INTO note_chunks (
            id, note_id, attachment_id, source, chunk_index, content,
            embedding, dimensions, model, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        for (const [index, chunk] of prepared.entries()) {
          const vector = vectors[index];
          if (!vector) {
            throw new Error('Embedding provider returned incomplete results.');
          }
          insertChunk.run(
            randomUUID(),
            noteId,
            chunk.attachmentId,
            chunk.source,
            chunk.chunkIndex,
            chunk.content,
            encodeVector(vector),
            vector.length,
            model,
            embeddedAt,
          );
        }

        this.db
          .prepare(
            `UPDATE employee_notes SET embedding_status = 'embedded',
               embedding_error = NULL, embedding_model = ?, embedded_at = ?
             WHERE id = ?`,
          )
          .run(model, embeddedAt, noteId);

        const updateAttachment = this.db.prepare(
          `UPDATE note_attachments SET embedding_status = ?,
             embedding_error = ?, embedding_model = ?, updated_at = ?
           WHERE id = ?`,
        );
        for (const attachment of attachments) {
          const outcome = attachmentOutcomes.get(attachment.id);
          if (!outcome) {
            continue;
          }
          if (outcome.embeddingStatus === 'pending') {
            updateAttachment.run('embedded', null, model, embeddedAt, attachment.id);
          } else if (outcome.embeddingStatus === 'failed') {
            updateAttachment.run('failed', outcome.error, null, embeddedAt, attachment.id);
          } else {
            updateAttachment.run('skipped', null, null, embeddedAt, attachment.id);
          }
        }
        this.db.exec('COMMIT');
      } catch (error) {
        this.db.exec('ROLLBACK');
        throw error;
      }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to store embeddings.';
      this.markFailed(noteId, message, attachmentOutcomes);
    }
  }

  private markFailed(
    noteId: string,
    message: string,
    outcomes?: Map<
      string,
      {
        embeddingStatus: 'pending' | 'skipped' | 'failed';
        error: string | null;
        text: string | null;
      }
    >,
  ): void {
    if (this.closed) {
      return;
    }
    try {
      const now = new Date().toISOString();
      this.db.exec('BEGIN');
      try {
        this.db
          .prepare(
            `UPDATE employee_notes SET embedding_status = 'failed',
               embedding_error = ?, embedding_model = NULL, embedded_at = NULL
             WHERE id = ?`,
          )
          .run(message, noteId);
        if (outcomes && outcomes.size > 0) {
          const updateAttachment = this.db.prepare(
            `UPDATE note_attachments SET embedding_status = ?,
               embedding_error = ?, embedding_model = NULL, updated_at = ?
             WHERE id = ?`,
          );
          for (const [attachmentId, outcome] of outcomes) {
            if (outcome.embeddingStatus === 'pending') {
              updateAttachment.run('failed', message, now, attachmentId);
            } else if (outcome.embeddingStatus === 'failed') {
              updateAttachment.run(
                'failed',
                outcome.error ?? message,
                now,
                attachmentId,
              );
            } else {
              updateAttachment.run('skipped', null, now, attachmentId);
            }
          }
        }
        this.db.exec('COMMIT');
      } catch (error) {
        this.db.exec('ROLLBACK');
        throw error;
      }
    } catch {
      // The database may be closing; the note stays pending and resumes later.
    }
  }
}

import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  ProjectAskSourceKind,
  ProjectStatus,
  ProjectTaskStatus,
} from '@supertools/shared';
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
import {
  getProjectEmbeddingData,
  listAllProjectIds,
} from '../tools/projects/repository.ts';

interface PreparedChunk {
  source: 'note' | 'attachment';
  attachmentId: string | null;
  chunkIndex: number;
  content: string;
}

interface PreparedProjectChunk {
  source: ProjectAskSourceKind;
  sourceId: string;
  title: string;
  subtitle: string;
  chunkIndex: number;
  content: string;
}

function formatIsoDate(value: string): string {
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

function projectTaskStatusLabel(status: ProjectTaskStatus): string {
  switch (status) {
    case 'open':
      return 'Open';
    case 'ongoing':
      return 'On-Going';
    case 'on_hold':
      return 'On-Hold';
    case 'pending':
      return 'Pending';
    case 'completed':
      return 'Completed';
  }
}

function firstLineTitle(text: string, fallback: string): string {
  const line = text
    .split(/\r?\n/)
    .map((part) => part.trim())
    .find((part) => part.length > 0);
  if (!line) return fallback;
  return line.length > 100 ? `${line.slice(0, 99).trimEnd()}…` : line;
}

export class EmbeddingService {
  private readonly db: DatabaseSync;
  private readonly controller = new AbortController();
  private readonly pending = new Set<string>();
  private readonly pendingProjects = new Set<string>();
  private timer: NodeJS.Timeout | null = null;
  private drainPromise: Promise<void> | null = null;
  private closed = false;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  start(): void {
    const ids = listPendingNoteIds(this.db);
    this.enqueueMany(ids);
    if (getStoredAiSettings(this.db)) {
      this.enqueueAllProjects();
    }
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

  enqueueProject(projectId: string): void {
    if (this.closed) {
      return;
    }
    this.pendingProjects.add(projectId);
    this.schedule();
  }

  enqueueAllProjects(): void {
    if (this.closed) {
      return;
    }
    const ids = listAllProjectIds(this.db);
    for (const id of ids) {
      this.pendingProjects.add(id);
    }
    if (ids.length > 0) {
      this.schedule();
    }
  }

  reembedAll(): { queued: number; queuedProjects: number } {
    const count = markAllNotesForReembed(this.db);
    this.enqueueMany(listAllNoteIds(this.db));
    const projectIds = listAllProjectIds(this.db);
    this.enqueueAllProjects();
    return { queued: count, queuedProjects: projectIds.length };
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
      if (
        !this.closed &&
        (this.pending.size > 0 || this.pendingProjects.size > 0)
      ) {
        this.schedule();
      }
    }
  }

  private async runDrain(): Promise<void> {
    while (
      !this.closed &&
      (this.pending.size > 0 || this.pendingProjects.size > 0)
    ) {
      if (this.pending.size > 0) {
        const first = this.pending.values().next();
        if (first.done) {
          break;
        }
        const noteId = first.value;
        this.pending.delete(noteId);
        await this.processNote(noteId).catch(() => undefined);
        continue;
      }
      const firstProject = this.pendingProjects.values().next();
      if (firstProject.done) {
        break;
      }
      const projectId = firstProject.value;
      this.pendingProjects.delete(projectId);
      await this.processProject(projectId).catch(() => undefined);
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

  private clearProjectChunks(projectId: string): void {
    try {
      this.db
        .prepare('DELETE FROM project_chunks WHERE project_id = ?')
        .run(projectId);
    } catch {
      // The database may be closing; the project will be re-indexed later.
    }
  }

  private async processProject(projectId: string): Promise<void> {
    if (this.closed) {
      this.pendingProjects.add(projectId);
      return;
    }
    const data = getProjectEmbeddingData(this.db, projectId);
    if (!data) {
      return;
    }
    const settings = getStoredAiSettings(this.db);
    if (!settings) {
      this.clearProjectChunks(projectId);
      return;
    }

    const { project, projectAttachments, taskAttachments } = data;
    const taskById = new Map(project.tasks.map((task) => [task.id, task]));
    const prepared: PreparedProjectChunk[] = [];

    const addChunks = (
      source: ProjectAskSourceKind,
      sourceId: string,
      title: string,
      subtitle: string,
      text: string,
    ) => {
      for (const [index, content] of chunkText(text).entries()) {
        prepared.push({
          source,
          sourceId,
          title,
          subtitle,
          chunkIndex: index,
          content,
        });
      }
    };

    const projectLines = [
      `Project: ${project.title}`,
      `Status: ${projectStatusLabel(project.status)}`,
      `Start Date: ${formatIsoDate(project.startDate)}`,
      `Due Date: ${formatIsoDate(project.dueDate)}`,
      `Progress: ${project.progress}%`,
      `Tasks: ${project.taskCount}`,
      `Archived: ${project.archived ? 'Yes' : 'No'}`,
      ...(project.archived && project.archivedAt
        ? [`Archived At: ${formatIsoDate(project.archivedAt)}`]
        : []),
      ...(project.stakeholders.length > 0
        ? [`Stakeholders: ${project.stakeholders.join(', ')}`]
        : []),
      ...(project.description ? [`Description:\n${project.description}`] : []),
      ...(project.objectives
        ? [`Project Objectives:\n${project.objectives}`]
        : []),
      ...(project.attachments.length > 0
        ? [
            `Attachments: ${project.attachments
              .map((attachment) => attachment.name)
              .join(', ')}`,
          ]
        : []),
    ];
    addChunks(
      'project',
      project.id,
      project.title,
      'Project details',
      projectLines.join('\n'),
    );

    for (const task of project.tasks) {
      const dependencies = task.dependsOnIds
        .map((id) => taskById.get(id)?.title)
        .filter((title): title is string => Boolean(title));
      const lines = [
        `Task: ${task.title}`,
        `Status: ${projectTaskStatusLabel(task.status)}`,
        `Category: ${task.category ?? 'Uncategorized'}`,
        `Start Date: ${formatIsoDate(task.startDate)}`,
        `Due Date: ${formatIsoDate(task.dueDate)}`,
        `Progress: ${task.progress}%`,
        `Milestone: ${task.isMilestone ? 'Yes' : 'No'}`,
        ...(dependencies.length > 0
          ? [`Depends On: ${dependencies.join(', ')}`]
          : []),
        ...(task.attachments.length > 0
          ? [`Attachments: ${task.attachments.map((item) => item.name).join(', ')}`]
          : []),
        ...(task.notes ? [`Notes:\n${task.notes}`] : []),
      ];
      addChunks(
        'task',
        task.id,
        task.title,
        `Task · ${projectTaskStatusLabel(task.status)} · ${formatIsoDate(task.startDate)} – ${formatIsoDate(task.dueDate)}`,
        lines.join('\n'),
      );
    }

    for (const milestone of project.milestones) {
      addChunks(
        'milestone',
        milestone.id,
        milestone.title,
        `Milestone · ${formatIsoDate(milestone.date)}`,
        [
          `Milestone: ${milestone.title}`,
          `Date: ${formatIsoDate(milestone.date)}`,
          `Project: ${project.title}`,
        ].join('\n'),
      );
    }

    for (const note of project.notes) {
      const dateLabel = formatIsoDate(note.date);
      addChunks(
        'note',
        note.id,
        firstLineTitle(note.text, `Project note · ${dateLabel}`),
        `Project note · ${dateLabel}`,
        [`Project note date: ${dateLabel}`, note.text].join('\n\n'),
      );
    }

    for (const attachment of projectAttachments) {
      if (this.closed) {
        this.pendingProjects.add(projectId);
        return;
      }
      const extraction = await extractAttachmentText(
        attachment.name,
        attachment.data,
      );
      if (
        extraction.status === 'extracted' &&
        extraction.text &&
        extraction.text.trim().length > 0
      ) {
        addChunks(
          'attachment',
          attachment.id,
          attachment.name,
          'Project attachment',
          extraction.text,
        );
      }
    }

    for (const attachment of taskAttachments) {
      if (this.closed) {
        this.pendingProjects.add(projectId);
        return;
      }
      const extraction = await extractAttachmentText(
        attachment.name,
        attachment.data,
      );
      if (
        extraction.status === 'extracted' &&
        extraction.text &&
        extraction.text.trim().length > 0
      ) {
        addChunks(
          'attachment',
          attachment.id,
          attachment.name,
          `Task attachment · ${attachment.taskTitle}`,
          extraction.text,
        );
      }
    }

    if (this.closed) {
      this.pendingProjects.add(projectId);
      return;
    }

    if (prepared.length === 0) {
      this.clearProjectChunks(projectId);
      return;
    }

    let vectors: number[][];
    try {
      vectors = await embedTexts(
        settings,
        prepared.map((chunk) => chunk.content),
        this.controller.signal,
      );
    } catch {
      if (this.closed) {
        this.pendingProjects.add(projectId);
        return;
      }
      this.clearProjectChunks(projectId);
      return;
    }

    if (this.closed) {
      this.pendingProjects.add(projectId);
      return;
    }

    const model = settings.embeddingModel;
    const embeddedAt = new Date().toISOString();
    try {
      this.db.exec('BEGIN');
      try {
        this.db
          .prepare('DELETE FROM project_chunks WHERE project_id = ?')
          .run(projectId);
        const insertChunk = this.db.prepare(
          `INSERT INTO project_chunks (
            id, project_id, source, source_id, title, subtitle, chunk_index,
            content, embedding, dimensions, model, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        for (const [index, chunk] of prepared.entries()) {
          const vector = vectors[index];
          if (!vector) {
            throw new Error('Embedding provider returned incomplete results.');
          }
          insertChunk.run(
            randomUUID(),
            projectId,
            chunk.source,
            chunk.sourceId,
            chunk.title,
            chunk.subtitle,
            chunk.chunkIndex,
            chunk.content,
            encodeVector(vector),
            vector.length,
            model,
            embeddedAt,
          );
        }
        this.db.exec('COMMIT');
      } catch (error) {
        this.db.exec('ROLLBACK');
        throw error;
      }
    } catch {
      this.clearProjectChunks(projectId);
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

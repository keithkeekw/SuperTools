import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type {
  NewProjectAttachment,
  Project,
  ProjectAttachment,
  ProjectDetail,
  ProjectMilestone,
  ProjectNote,
  ProjectStatus,
  ProjectTask,
  ProjectTaskStatus,
} from '@supertools/shared';

export class ProjectError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ProjectError';
    this.status = status;
  }
}

export const MAX_PROJECT_ATTACHMENTS = 5;
export const MAX_PROJECT_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const MAX_TITLE_LENGTH = 200;
const MAX_DESCRIPTION_LENGTH = 50_000;
const MAX_OBJECTIVES_LENGTH = 50_000;
const MAX_NOTES_LENGTH = 50_000;
const MAX_CATEGORY_LENGTH = 80;
const MAX_STAKEHOLDERS = 20;
const MAX_STAKEHOLDER_LENGTH = 80;

interface ProjectRow {
  id: string;
  title: string;
  description: string | null;
  objectives: string | null;
  start_date: string;
  due_date: string;
  status: ProjectStatus;
  archived: number;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

interface ProjectTaskRow {
  id: string;
  project_id: string;
  title: string;
  category: string | null;
  status: ProjectTaskStatus;
  start_date: string;
  due_date: string;
  notes: string | null;
  progress: number;
  is_milestone: number;
  created_at: string;
  updated_at: string;
}

interface ProjectMilestoneRow {
  id: string;
  project_id: string;
  title: string;
  date: string;
  created_at: string;
  updated_at: string;
}

interface ProjectNoteRow {
  id: string;
  project_id: string;
  note_date: string;
  text: string;
  created_at: string;
  updated_at: string;
}

interface AttachmentRow {
  id: string;
  project_id?: string;
  task_id?: string;
  file_name: string;
  mime_type: string;
  size: number;
  data: Uint8Array;
  created_at: string;
}

export interface ParsedAttachment {
  name: string;
  mimeType: string;
  data: Buffer;
}

export interface ProjectAttachmentWithData {
  attachment: ProjectAttachment;
  data: Buffer;
}

export interface ProjectEmbeddingAttachment {
  id: string;
  name: string;
  mimeType: string;
  data: Buffer;
}

export interface ProjectTaskEmbeddingAttachment extends ProjectEmbeddingAttachment {
  taskId: string;
  taskTitle: string;
}

export interface ProjectEmbeddingData {
  project: ProjectDetail;
  projectAttachments: ProjectEmbeddingAttachment[];
  taskAttachments: ProjectTaskEmbeddingAttachment[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function normalizeText(
  value: unknown,
  label: string,
  maxLength: number,
  required: boolean,
): string {
  if (value === undefined || value === null) {
    if (required) {
      throw new ProjectError(400, `${label} is required.`);
    }
    return '';
  }
  if (typeof value !== 'string') {
    throw new ProjectError(400, `${label} must be text.`);
  }
  const trimmed = value.trim();
  if (required && trimmed.length === 0) {
    throw new ProjectError(400, `${label} is required.`);
  }
  if (trimmed.length > maxLength) {
    throw new ProjectError(
      400,
      `${label} must be ${maxLength.toLocaleString('en-US')} characters or fewer.`,
    );
  }
  return trimmed;
}

function normalizeNullableText(
  value: unknown,
  label: string,
  maxLength: number,
): string | null {
  const text = normalizeText(value, label, maxLength, false);
  return text.length > 0 ? text : null;
}

function normalizeIsoDate(value: unknown, label: string): string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    throw new ProjectError(400, `${label} must be a valid date.`);
  }
  const trimmed = value.trim();
  const [year, month, day] = trimmed.split('-').map(Number);
  const date = new Date(Date.UTC(year!, month! - 1, day!));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month! - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new ProjectError(400, `${label} must be a valid date.`);
  }
  return trimmed;
}

function normalizeNoteDate(value: unknown): string {
  const date = normalizeIsoDate(value, 'Note date');
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  if (date > today) {
    throw new ProjectError(400, 'Note date cannot be in the future.');
  }
  return date;
}

function normalizeProgress(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new ProjectError(400, 'Progress must be a whole number from 0 to 100.');
  }
  if (value < 0 || value > 100) {
    throw new ProjectError(400, 'Progress must be between 0 and 100.');
  }
  return value;
}

function normalizeOnHold(value: unknown): boolean {
  if (value === undefined) {
    return false;
  }
  if (typeof value !== 'boolean') {
    throw new ProjectError(400, 'On-Hold must be true or false.');
  }
  return value;
}

function normalizeBoolean(value: unknown, label: string): boolean {
  if (value === undefined) {
    return false;
  }
  if (typeof value !== 'boolean') {
    throw new ProjectError(400, `${label} must be true or false.`);
  }
  return value;
}

function normalizeAttachmentName(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new ProjectError(400, 'Attachment name is required.');
  }
  const base = value.trim().split(/[\\/]/).pop() ?? '';
  if (base.length === 0 || base === '.' || base === '..') {
    throw new ProjectError(400, 'Attachment name is invalid.');
  }
  const safe = base.replace(/[\u0000-\u001f\u007f]/g, '_').slice(0, 255);
  if (safe.length === 0) {
    throw new ProjectError(400, 'Attachment name is invalid.');
  }
  return safe;
}

function normalizeStakeholders(value: unknown): string[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new ProjectError(400, 'Stakeholders must be a list of names.');
  }
  const stakeholders: string[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (typeof raw !== 'string') {
      throw new ProjectError(400, 'Stakeholders must be a list of names.');
    }
    const name = raw.trim();
    if (name.length === 0) continue;
    if (name.length > MAX_STAKEHOLDER_LENGTH) {
      throw new ProjectError(
        400,
        `Stakeholder names must be ${MAX_STAKEHOLDER_LENGTH} characters or fewer.`,
      );
    }
    const key = name.toLocaleLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      stakeholders.push(name);
    }
  }
  if (stakeholders.length > MAX_STAKEHOLDERS) {
    throw new ProjectError(
      400,
      `A project can have at most ${MAX_STAKEHOLDERS} stakeholders.`,
    );
  }
  return stakeholders;
}

function readProjectStakeholders(db: DatabaseSync, projectId: string): string[] {
  const rows = db
    .prepare(
      `SELECT name FROM project_stakeholders
       WHERE project_id = ? ORDER BY position ASC, rowid ASC`,
    )
    .all(projectId) as { name: string }[];
  return rows.map((row) => row.name);
}

function replaceProjectStakeholders(
  db: DatabaseSync,
  projectId: string,
  stakeholders: readonly string[],
): void {
  db.prepare('DELETE FROM project_stakeholders WHERE project_id = ?').run(projectId);
  const statement = db.prepare(
    `INSERT INTO project_stakeholders (project_id, name, position)
     VALUES (?, ?, ?)`,
  );
  stakeholders.forEach((name, index) => {
    statement.run(projectId, name, index);
  });
}

function normalizeAttachments(value: unknown): ParsedAttachment[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new ProjectError(400, 'Attachments must be a list.');
  }
  if (value.length > MAX_PROJECT_ATTACHMENTS) {
    throw new ProjectError(
      400,
      `An item can have at most ${MAX_PROJECT_ATTACHMENTS} attachments.`,
    );
  }
  const attachments: ParsedAttachment[] = [];
  for (const raw of value) {
    if (!isRecord(raw)) {
      throw new ProjectError(400, 'Attachment details are required.');
    }
    const item = raw as Partial<NewProjectAttachment>;
    const name = normalizeAttachmentName(item.name);
    const mimeType =
      typeof item.mimeType === 'string' && item.mimeType.trim().length > 0
        ? item.mimeType.trim().toLowerCase().slice(0, 120)
        : 'application/octet-stream';
    if (typeof item.dataBase64 !== 'string' || item.dataBase64.length === 0) {
      throw new ProjectError(400, 'Attachment file is empty.');
    }
    const data = Buffer.from(item.dataBase64, 'base64');
    if (data.length === 0) {
      throw new ProjectError(400, 'Attachment file is empty.');
    }
    if (data.length > MAX_PROJECT_ATTACHMENT_BYTES) {
      throw new ProjectError(
        400,
        `Attachments must be ${MAX_PROJECT_ATTACHMENT_BYTES / (1024 * 1024)} MB or smaller.`,
      );
    }
    attachments.push({ name, mimeType, data });
  }
  return attachments;
}

function normalizeAttachmentIds(value: unknown): string[] {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value) || value.some((id) => typeof id !== 'string')) {
    throw new ProjectError(400, 'Attachment IDs must be a list of text values.');
  }
  return [...new Set(value as string[])];
}

function attachmentFromRow(row: AttachmentRow): ProjectAttachment {
  return {
    id: row.id,
    name: row.file_name,
    mimeType: row.mime_type,
    size: row.size,
    createdAt: row.created_at,
  };
}

function readProjectAttachments(
  db: DatabaseSync,
  projectId: string,
): ProjectAttachment[] {
  const rows = db
    .prepare(
      `SELECT id, project_id, file_name, mime_type, size, created_at
       FROM project_attachments WHERE project_id = ?
       ORDER BY created_at ASC, rowid ASC`,
    )
    .all(projectId) as unknown as AttachmentRow[];
  return rows.map(attachmentFromRow);
}

function readTaskAttachments(
  db: DatabaseSync,
  taskId: string,
): ProjectAttachment[] {
  const rows = db
    .prepare(
      `SELECT id, task_id, file_name, mime_type, size, created_at
       FROM project_task_attachments WHERE task_id = ?
       ORDER BY created_at ASC, rowid ASC`,
    )
    .all(taskId) as unknown as AttachmentRow[];
  return rows.map(attachmentFromRow);
}

function insertProjectAttachments(
  db: DatabaseSync,
  projectId: string,
  attachments: readonly ParsedAttachment[],
  now: string,
): void {
  const statement = db.prepare(
    `INSERT INTO project_attachments
       (id, project_id, file_name, mime_type, size, data, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const attachment of attachments) {
    statement.run(
      randomUUID(),
      projectId,
      attachment.name,
      attachment.mimeType,
      attachment.data.length,
      attachment.data,
      now,
    );
  }
}

function insertTaskAttachments(
  db: DatabaseSync,
  taskId: string,
  attachments: readonly ParsedAttachment[],
  now: string,
): void {
  const statement = db.prepare(
    `INSERT INTO project_task_attachments
       (id, task_id, file_name, mime_type, size, data, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const attachment of attachments) {
    statement.run(
      randomUUID(),
      taskId,
      attachment.name,
      attachment.mimeType,
      attachment.data.length,
      attachment.data,
      now,
    );
  }
}

function projectMetrics(
  db: DatabaseSync,
  projectId: string,
): { progress: number; taskCount: number } {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS task_count, AVG(progress) AS average_progress
       FROM project_tasks WHERE project_id = ?`,
    )
    .get(projectId) as {
    task_count: number;
    average_progress: number | null;
  };
  const taskCount = Number(row.task_count);
  const progress =
    taskCount === 0 || row.average_progress === null
      ? 0
      : Math.round(Number(row.average_progress));
  return { progress, taskCount };
}

export function derivedProjectStatus(progress: number): ProjectStatus {
  if (progress <= 0) return 'initiate';
  if (progress >= 100) return 'completed';
  return 'in_progress';
}

function recalculateProjectStatus(
  db: DatabaseSync,
  projectId: string,
): { progress: number; taskCount: number; status: ProjectStatus } {
  const metrics = projectMetrics(db, projectId);
  const status = derivedProjectStatus(metrics.progress);
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE projects SET status = ?, updated_at = ? WHERE id = ?`,
  ).run(status, now, projectId);
  return { ...metrics, status };
}

function rowToProject(
  db: DatabaseSync,
  row: ProjectRow,
): Project {
  const metrics = projectMetrics(db, row.id);
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    objectives: row.objectives ?? null,
    startDate: row.start_date,
    dueDate: row.due_date,
    status: row.status,
    archived: row.archived === 1,
    archivedAt: row.archived_at,
    progress: metrics.progress,
    taskCount: metrics.taskCount,
    stakeholders: readProjectStakeholders(db, row.id),
    attachments: readProjectAttachments(db, row.id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToTask(db: DatabaseSync, row: ProjectTaskRow): ProjectTask {
  const dependencies = db
    .prepare(
      `SELECT depends_on_task_id FROM project_task_dependencies
       WHERE task_id = ? ORDER BY rowid ASC`,
    )
    .all(row.id) as { depends_on_task_id: string }[];
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    category: row.category,
    status: row.status,
    startDate: row.start_date,
    dueDate: row.due_date,
    notes: row.notes,
    progress: row.progress,
    isMilestone: row.is_milestone === 1,
    dependsOnIds: dependencies.map((item) => item.depends_on_task_id),
    attachments: readTaskAttachments(db, row.id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToMilestone(row: ProjectMilestoneRow): ProjectMilestone {
  return {
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    date: row.date,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function rowToProjectNote(row: ProjectNoteRow): ProjectNote {
  return {
    id: row.id,
    projectId: row.project_id,
    date: row.note_date,
    text: row.text,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function getProjectRow(
  db: DatabaseSync,
  id: string,
): ProjectRow | undefined {
  return db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as
    | ProjectRow
    | undefined;
}

function getTaskRow(
  db: DatabaseSync,
  projectId: string,
  taskId: string,
): ProjectTaskRow | undefined {
  return db
    .prepare('SELECT * FROM project_tasks WHERE id = ? AND project_id = ?')
    .get(taskId, projectId) as ProjectTaskRow | undefined;
}

export function listProjects(db: DatabaseSync): Project[] {
  const rows = db
    .prepare(
      `SELECT * FROM projects
       ORDER BY due_date ASC, title COLLATE NOCASE ASC, id ASC`,
    )
    .all() as unknown as ProjectRow[];
  return rows.map((row) => rowToProject(db, row));
}

export function getProject(db: DatabaseSync, id: string): Project | null {
  const row = getProjectRow(db, id);
  return row ? rowToProject(db, row) : null;
}

export function getProjectDetail(
  db: DatabaseSync,
  id: string,
): ProjectDetail | null {
  const row = getProjectRow(db, id);
  if (!row) return null;
  const project = rowToProject(db, row);
  const taskRows = db
    .prepare(
      `SELECT * FROM project_tasks WHERE project_id = ?
       ORDER BY start_date ASC, due_date ASC, created_at ASC, rowid ASC`,
    )
    .all(id) as unknown as ProjectTaskRow[];
  const milestoneRows = db
    .prepare(
      `SELECT * FROM project_milestones WHERE project_id = ?
       ORDER BY date ASC, created_at ASC, rowid ASC`,
    )
    .all(id) as unknown as ProjectMilestoneRow[];
  const noteRows = db
    .prepare(
      `SELECT * FROM project_notes WHERE project_id = ?
       ORDER BY note_date DESC, created_at DESC, rowid DESC`,
    )
    .all(id) as unknown as ProjectNoteRow[];
  return {
    ...project,
    tasks: taskRows.map((task) => rowToTask(db, task)),
    milestones: milestoneRows.map(rowToMilestone),
    notes: noteRows.map(rowToProjectNote),
  };
}

export function createProject(db: DatabaseSync, input: unknown): Project {
  if (!isRecord(input)) {
    throw new ProjectError(400, 'Project details are required.');
  }
  const title = normalizeText(input.title, 'Project title', MAX_TITLE_LENGTH, true);
  const description = normalizeNullableText(
    input.description,
    'Description',
    MAX_DESCRIPTION_LENGTH,
  );
  const objectives = normalizeNullableText(
    input.objectives,
    'Project Objectives',
    MAX_OBJECTIVES_LENGTH,
  );
  const startDate = normalizeIsoDate(input.startDate, 'Start Date');
  const dueDate = normalizeIsoDate(input.dueDate, 'Due Date');
  if (startDate > dueDate) {
    throw new ProjectError(400, 'Start Date must be on or before Due Date.');
  }
  const onHold = normalizeOnHold(input.onHold);
  const stakeholders = normalizeStakeholders(input.stakeholders);
  const attachments = normalizeAttachments(input.attachments);
  const id = randomUUID();
  const now = new Date().toISOString();
  inTransaction(db, () => {
    db.prepare(
      `INSERT INTO projects (id, title, description, objectives, start_date, due_date, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, title, description, objectives, startDate, dueDate, onHold ? 'on_hold' : 'initiate', now, now);
    replaceProjectStakeholders(db, id, stakeholders);
    insertProjectAttachments(db, id, attachments, now);
  });
  return getProject(db, id)!;
}

export function updateProject(
  db: DatabaseSync,
  id: string,
  input: unknown,
): Project | null {
  const current = getProjectRow(db, id);
  if (!current) return null;
  if (!isRecord(input)) {
    throw new ProjectError(400, 'Project details are required.');
  }
  const title =
    'title' in input
      ? normalizeText(input.title, 'Project title', MAX_TITLE_LENGTH, true)
      : current.title;
  const description =
    'description' in input
      ? normalizeNullableText(input.description, 'Description', MAX_DESCRIPTION_LENGTH)
      : current.description;
  const objectives =
    'objectives' in input
      ? normalizeNullableText(input.objectives, 'Project Objectives', MAX_OBJECTIVES_LENGTH)
      : (current.objectives ?? null);
  const startDate =
    'startDate' in input
      ? normalizeIsoDate(input.startDate, 'Start Date')
      : current.start_date;
  const dueDate =
    'dueDate' in input
      ? normalizeIsoDate(input.dueDate, 'Due Date')
      : current.due_date;
  if (startDate > dueDate) {
    throw new ProjectError(400, 'Start Date must be on or before Due Date.');
  }
  const onHold =
    'onHold' in input ? normalizeOnHold(input.onHold) : current.status === 'on_hold';
  const stakeholders =
    'stakeholders' in input
      ? normalizeStakeholders(input.stakeholders)
      : readProjectStakeholders(db, id);
  const attachments = normalizeAttachments(input.attachments);
  const removeIds = normalizeAttachmentIds(input.removeAttachmentIds);
  const now = new Date().toISOString();

  inTransaction(db, () => {
    const existingAttachmentCount = readProjectAttachments(db, id).length;
    const remainingExisting = readProjectAttachments(db, id).filter(
      (attachment) => !removeIds.includes(attachment.id),
    );
    if (
      remainingExisting.length + attachments.length >
      MAX_PROJECT_ATTACHMENTS
    ) {
      throw new ProjectError(
        400,
        `A project can have at most ${MAX_PROJECT_ATTACHMENTS} attachments.`,
      );
    }
    void existingAttachmentCount;
    for (const attachmentId of removeIds) {
      db.prepare(
        'DELETE FROM project_attachments WHERE project_id = ? AND id = ?',
      ).run(id, attachmentId);
    }
    insertProjectAttachments(db, id, attachments, now);
    db.prepare(
      `UPDATE projects
       SET title = ?, description = ?, objectives = ?, start_date = ?, due_date = ?, updated_at = ?
       WHERE id = ?`,
    ).run(title, description, objectives, startDate, dueDate, now, id);
    replaceProjectStakeholders(db, id, stakeholders);
    if (onHold) {
      db.prepare("UPDATE projects SET status = 'on_hold' WHERE id = ?").run(id);
    } else {
      recalculateProjectStatus(db, id);
    }
  });
  return getProject(db, id);
}

export function deleteProject(db: DatabaseSync, id: string): boolean {
  const result = db.prepare('DELETE FROM projects WHERE id = ?').run(id);
  return Number(result.changes) > 0;
}

export function archiveProject(
  db: DatabaseSync,
  id: string,
  archived: boolean,
): Project | null {
  const current = getProjectRow(db, id);
  if (!current) return null;
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE projects SET archived = ?, archived_at = ?, updated_at = ? WHERE id = ?`,
  ).run(archived ? 1 : 0, archived ? now : null, now, id);
  return getProject(db, id);
}

export function getProjectAttachment(
  db: DatabaseSync,
  projectId: string,
  attachmentId: string,
): ProjectAttachmentWithData | null {
  const row = db
    .prepare(
      `SELECT id, project_id, file_name, mime_type, size, data, created_at
       FROM project_attachments WHERE project_id = ? AND id = ?`,
    )
    .get(projectId, attachmentId) as AttachmentRow | undefined;
  if (!row) return null;
  return { attachment: attachmentFromRow(row), data: Buffer.from(row.data) };
}

export function getProjectTaskAttachment(
  db: DatabaseSync,
  projectId: string,
  taskId: string,
  attachmentId: string,
): ProjectAttachmentWithData | null {
  const row = db
    .prepare(
      `SELECT a.id, a.task_id, a.file_name, a.mime_type, a.size, a.data, a.created_at
       FROM project_task_attachments a
       JOIN project_tasks t ON t.id = a.task_id
       WHERE t.project_id = ? AND a.task_id = ? AND a.id = ?`,
    )
    .get(projectId, taskId, attachmentId) as AttachmentRow | undefined;
  if (!row) return null;
  return { attachment: attachmentFromRow(row), data: Buffer.from(row.data) };
}

export function getProjectEmbeddingData(
  db: DatabaseSync,
  projectId: string,
): ProjectEmbeddingData | null {
  const project = getProjectDetail(db, projectId);
  if (!project) return null;
  const projectAttachmentRows = db
    .prepare(
      `SELECT id, file_name, mime_type, data
       FROM project_attachments WHERE project_id = ? ORDER BY created_at ASC, rowid ASC`,
    )
    .all(projectId) as unknown as {
    id: string;
    file_name: string;
    mime_type: string;
    data: Uint8Array;
  }[];
  const taskAttachmentRows = db
    .prepare(
      `SELECT a.id, a.task_id, t.title AS task_title, a.file_name, a.mime_type, a.data
       FROM project_task_attachments a
       JOIN project_tasks t ON t.id = a.task_id
       WHERE t.project_id = ?
       ORDER BY t.created_at ASC, a.created_at ASC, a.rowid ASC`,
    )
    .all(projectId) as unknown as {
    id: string;
    task_id: string;
    task_title: string;
    file_name: string;
    mime_type: string;
    data: Uint8Array;
  }[];
  return {
    project,
    projectAttachments: projectAttachmentRows.map((row) => ({
      id: row.id,
      name: row.file_name,
      mimeType: row.mime_type,
      data: Buffer.from(row.data),
    })),
    taskAttachments: taskAttachmentRows.map((row) => ({
      id: row.id,
      taskId: row.task_id,
      taskTitle: row.task_title,
      name: row.file_name,
      mimeType: row.mime_type,
      data: Buffer.from(row.data),
    })),
  };
}

export function listAllProjectIds(db: DatabaseSync): string[] {
  const rows = db
    .prepare('SELECT id FROM projects ORDER BY created_at ASC, id ASC')
    .all() as unknown as { id: string }[];
  return rows.map((row) => row.id);
}

const PROJECT_TASK_STATUSES: readonly ProjectTaskStatus[] = [
  'open',
  'ongoing',
  'on_hold',
  'pending',
  'completed',
];

function normalizeTaskStatus(value: unknown): ProjectTaskStatus {
  if (typeof value !== 'string' || !PROJECT_TASK_STATUSES.includes(value as ProjectTaskStatus)) {
    throw new ProjectError(
      400,
      'Status must be Open, On-Going, On-Hold, Pending, or Completed.',
    );
  }
  return value as ProjectTaskStatus;
}

function normalizeTaskCategory(value: unknown): string | null {
  const category = normalizeText(value, 'Category', MAX_CATEGORY_LENGTH, false);
  return category.length > 0 ? category : null;
}

function validateDependencies(
  db: DatabaseSync,
  projectId: string,
  taskId: string,
  rawDependencies: unknown,
): string[] {
  if (rawDependencies === undefined || rawDependencies === null) {
    return [];
  }
  if (!Array.isArray(rawDependencies) || rawDependencies.some((id) => typeof id !== 'string')) {
    throw new ProjectError(400, 'Dependencies must be a list of task IDs.');
  }
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawDependencies as string[]) {
    const dep = raw.trim();
    if (dep.length === 0) continue;
    if (dep === taskId) {
      throw new ProjectError(400, 'A task cannot depend on itself.');
    }
    if (!seen.has(dep)) {
      seen.add(dep);
      ids.push(dep);
    }
  }
  for (const dep of ids) {
    const row = db
      .prepare('SELECT project_id FROM project_tasks WHERE id = ?')
      .get(dep) as { project_id: string } | undefined;
    if (!row || row.project_id !== projectId) {
      throw new ProjectError(
        400,
        'Dependencies must belong to the same project.',
      );
    }
  }
  const rows = db
    .prepare(
      `SELECT d.task_id, d.depends_on_task_id
       FROM project_task_dependencies d
       JOIN project_tasks t ON t.id = d.task_id
       WHERE t.project_id = ?`,
    )
    .all(projectId) as { task_id: string; depends_on_task_id: string }[];
  const graph = new Map<string, string[]>();
  for (const row of rows) {
    const list = graph.get(row.task_id) ?? [];
    list.push(row.depends_on_task_id);
    graph.set(row.task_id, list);
  }
  if (taskId) {
    graph.set(taskId, ids);
  }
  const reaches = (from: string, target: string, visited: Set<string>): boolean => {
    if (from === target) return true;
    if (visited.has(from)) return false;
    visited.add(from);
    for (const next of graph.get(from) ?? []) {
      if (reaches(next, target, visited)) return true;
    }
    return false;
  };
  for (const dep of ids) {
    if (reaches(dep, taskId, new Set())) {
      throw new ProjectError(
        400,
        'Dependencies cannot form a cycle between tasks.',
      );
    }
  }
  return ids;
}

function replaceTaskDependencies(
  db: DatabaseSync,
  taskId: string,
  dependsOnIds: readonly string[],
): void {
  db.prepare('DELETE FROM project_task_dependencies WHERE task_id = ?').run(taskId);
  const statement = db.prepare(
    `INSERT INTO project_task_dependencies (task_id, depends_on_task_id)
     VALUES (?, ?)`,
  );
  for (const dep of dependsOnIds) {
    statement.run(taskId, dep);
  }
}

function normalizeTaskDates(
  startInput: unknown,
  dueInput: unknown,
  startFallback: string,
  dueFallback: string,
  isMilestone: boolean,
): { startDate: string; dueDate: string } {
  let startDate =
    startInput === undefined
      ? startFallback
      : normalizeIsoDate(startInput, 'Start Date');
  const dueDate =
    dueInput === undefined
      ? dueFallback
      : normalizeIsoDate(dueInput, 'Due Date');
  if (isMilestone) {
    startDate = dueDate;
  }
  if (startDate > dueDate) {
    throw new ProjectError(400, 'Start Date must be on or before Due Date.');
  }
  return { startDate, dueDate };
}

export function createProjectTask(
  db: DatabaseSync,
  projectId: string,
  input: unknown,
): ProjectTask {
  if (!getProjectRow(db, projectId)) {
    throw new ProjectError(404, 'Project not found.');
  }
  if (!isRecord(input)) {
    throw new ProjectError(400, 'Task details are required.');
  }
  const title = normalizeText(input.title, 'Task Title', MAX_TITLE_LENGTH, true);
  const category = normalizeTaskCategory(input.category);
  const status =
    input.status === undefined ? 'open' : normalizeTaskStatus(input.status);
  const isMilestone = normalizeBoolean(input.isMilestone, 'Milestone');
  const progress = normalizeProgress(input.progress ?? 0);
  const notes = normalizeNullableText(input.notes, 'Notes', MAX_NOTES_LENGTH);
  const { startDate, dueDate } = normalizeTaskDates(
    input.startDate,
    input.dueDate,
    '',
    '',
    isMilestone,
  );
  const attachments = normalizeAttachments(input.attachments);
  const id = randomUUID();
  const now = new Date().toISOString();

  inTransaction(db, () => {
    const dependsOnIds = validateDependencies(db, projectId, id, input.dependsOnIds);
    db.prepare(
      `INSERT INTO project_tasks (
         id, project_id, title, category, status, start_date, due_date, notes,
         progress, is_milestone, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      projectId,
      title,
      category,
      status,
      startDate,
      dueDate,
      notes,
      progress,
      isMilestone ? 1 : 0,
      now,
      now,
    );
    replaceTaskDependencies(db, id, dependsOnIds);
    insertTaskAttachments(db, id, attachments, now);
    recalculateProjectStatus(db, projectId);
  });

  return rowToTask(db, getTaskRow(db, projectId, id)!);
}

export function updateProjectTask(
  db: DatabaseSync,
  projectId: string,
  taskId: string,
  input: unknown,
): ProjectTask | null {
  const current = getTaskRow(db, projectId, taskId);
  if (!current) return null;
  if (!isRecord(input)) {
    throw new ProjectError(400, 'Task details are required.');
  }
  const title =
    'title' in input
      ? normalizeText(input.title, 'Task Title', MAX_TITLE_LENGTH, true)
      : current.title;
  const category =
    'category' in input
      ? normalizeTaskCategory(input.category)
      : current.category;
  const status =
    'status' in input
      ? normalizeTaskStatus(input.status)
      : current.status;
  const isMilestone =
    'isMilestone' in input
      ? normalizeBoolean(input.isMilestone, 'Milestone')
      : current.is_milestone === 1;
  const progress =
    'progress' in input
      ? normalizeProgress(input.progress)
      : current.progress;
  const notes =
    'notes' in input
      ? normalizeNullableText(input.notes, 'Notes', MAX_NOTES_LENGTH)
      : current.notes;
  const { startDate, dueDate } = normalizeTaskDates(
    'startDate' in input ? input.startDate : current.start_date,
    'dueDate' in input ? input.dueDate : current.due_date,
    current.start_date,
    current.due_date,
    isMilestone,
  );
  const attachments = normalizeAttachments(input.attachments);
  const removeIds = normalizeAttachmentIds(input.removeAttachmentIds);
  const now = new Date().toISOString();

  inTransaction(db, () => {
    const dependsOnIds =
      'dependsOnIds' in input
        ? validateDependencies(db, projectId, taskId, input.dependsOnIds)
        : rowToTask(db, current).dependsOnIds;
    const remainingAttachments = readTaskAttachments(db, taskId).filter(
      (attachment) => !removeIds.includes(attachment.id),
    );
    if (remainingAttachments.length + attachments.length > MAX_PROJECT_ATTACHMENTS) {
      throw new ProjectError(
        400,
        `A task can have at most ${MAX_PROJECT_ATTACHMENTS} attachments.`,
      );
    }
    for (const attachmentId of removeIds) {
      db.prepare(
        'DELETE FROM project_task_attachments WHERE task_id = ? AND id = ?',
      ).run(taskId, attachmentId);
    }
    insertTaskAttachments(db, taskId, attachments, now);
    db.prepare(
      `UPDATE project_tasks
       SET title = ?, category = ?, status = ?, start_date = ?, due_date = ?, notes = ?,
           progress = ?, is_milestone = ?, updated_at = ?
       WHERE id = ? AND project_id = ?`,
    ).run(
      title,
      category,
      status,
      startDate,
      dueDate,
      notes,
      progress,
      isMilestone ? 1 : 0,
      now,
      taskId,
      projectId,
    );
    replaceTaskDependencies(db, taskId, dependsOnIds);
    if (progress !== current.progress) {
      recalculateProjectStatus(db, projectId);
    } else {
      db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(
        now,
        projectId,
      );
    }
  });

  return rowToTask(db, getTaskRow(db, projectId, taskId)!);
}

export function deleteProjectTask(
  db: DatabaseSync,
  projectId: string,
  taskId: string,
): boolean {
  const row = getTaskRow(db, projectId, taskId);
  if (!row) return false;
  inTransaction(db, () => {
    db.prepare(
      `DELETE FROM project_task_dependencies
       WHERE task_id = ? OR depends_on_task_id = ?`,
    ).run(taskId, taskId);
    db.prepare('DELETE FROM project_tasks WHERE id = ?').run(taskId);
    recalculateProjectStatus(db, projectId);
  });
  return true;
}

export function createProjectMilestone(
  db: DatabaseSync,
  projectId: string,
  input: unknown,
): ProjectMilestone {
  if (!getProjectRow(db, projectId)) {
    throw new ProjectError(404, 'Project not found.');
  }
  if (!isRecord(input)) {
    throw new ProjectError(400, 'Milestone details are required.');
  }
  const title = normalizeText(input.title, 'Milestone title', MAX_TITLE_LENGTH, true);
  const date = normalizeIsoDate(input.date, 'Milestone date');
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO project_milestones (id, project_id, title, date, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(id, projectId, title, date, now, now);
  db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now, projectId);
  return rowToMilestone(
    db.prepare('SELECT * FROM project_milestones WHERE id = ?').get(id) as unknown as ProjectMilestoneRow,
  );
}

export function updateProjectMilestone(
  db: DatabaseSync,
  projectId: string,
  milestoneId: string,
  input: unknown,
): ProjectMilestone | null {
  const row = db
    .prepare('SELECT * FROM project_milestones WHERE id = ? AND project_id = ?')
    .get(milestoneId, projectId) as ProjectMilestoneRow | undefined;
  if (!row) return null;
  if (!isRecord(input)) {
    throw new ProjectError(400, 'Milestone details are required.');
  }
  const title =
    'title' in input
      ? normalizeText(input.title, 'Milestone title', MAX_TITLE_LENGTH, true)
      : row.title;
  const date =
    'date' in input
      ? normalizeIsoDate(input.date, 'Milestone date')
      : row.date;
  const now = new Date().toISOString();
  db.prepare(
    `UPDATE project_milestones SET title = ?, date = ?, updated_at = ?
     WHERE id = ? AND project_id = ?`,
  ).run(title, date, now, milestoneId, projectId);
  db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now, projectId);
  return rowToMilestone(
    db.prepare('SELECT * FROM project_milestones WHERE id = ?').get(milestoneId) as unknown as ProjectMilestoneRow,
  );
}

export function deleteProjectMilestone(
  db: DatabaseSync,
  projectId: string,
  milestoneId: string,
): boolean {
  const result = db
    .prepare('DELETE FROM project_milestones WHERE id = ? AND project_id = ?')
    .run(milestoneId, projectId);
  if (Number(result.changes) > 0) {
    db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(
      new Date().toISOString(),
      projectId,
    );
    return true;
  }
  return false;
}

export function addProjectTaskDependency(
  db: DatabaseSync,
  projectId: string,
  taskId: string,
  input: unknown,
): ProjectTask | null {
  const task = getTaskRow(db, projectId, taskId);
  if (!task) return null;
  if (!isRecord(input) || typeof input.dependsOnTaskId !== 'string') {
    throw new ProjectError(400, 'Dependency task is required.');
  }
  const current = rowToTask(db, task).dependsOnIds;
  const dependsOnIds = validateDependencies(db, projectId, taskId, [
    ...current,
    input.dependsOnTaskId,
  ]);
  const now = new Date().toISOString();
  inTransaction(db, () => {
    replaceTaskDependencies(db, taskId, dependsOnIds);
    db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now, projectId);
  });
  return rowToTask(db, getTaskRow(db, projectId, taskId)!);
}

export function deleteProjectTaskDependency(
  db: DatabaseSync,
  projectId: string,
  taskId: string,
  dependsOnTaskId: string,
): boolean {
  const task = getTaskRow(db, projectId, taskId);
  if (!task) return false;
  const result = db
    .prepare(
      `DELETE FROM project_task_dependencies
       WHERE task_id = ? AND depends_on_task_id = ?`,
    )
    .run(taskId, dependsOnTaskId);
  if (Number(result.changes) > 0) {
    const now = new Date().toISOString();
    db.prepare('UPDATE project_tasks SET updated_at = ? WHERE id = ?').run(now, taskId);
    db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now, projectId);
    return true;
  }
  return false;
}

export function createProjectNote(
  db: DatabaseSync,
  projectId: string,
  input: unknown,
): ProjectNote {
  if (!getProjectRow(db, projectId)) {
    throw new ProjectError(404, 'Project not found.');
  }
  if (!isRecord(input)) {
    throw new ProjectError(400, 'Note details are required.');
  }
  const date = normalizeNoteDate(input.date);
  const text = normalizeText(input.text, 'Note text', MAX_NOTES_LENGTH, true);
  const id = randomUUID();
  const now = new Date().toISOString();
  inTransaction(db, () => {
    db.prepare(
      `INSERT INTO project_notes (id, project_id, note_date, text, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(id, projectId, date, text, now, now);
    db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now, projectId);
  });
  return rowToProjectNote(
    db.prepare('SELECT * FROM project_notes WHERE id = ?').get(id) as unknown as ProjectNoteRow,
  );
}

export function updateProjectNote(
  db: DatabaseSync,
  projectId: string,
  noteId: string,
  input: unknown,
): ProjectNote | null {
  const row = db
    .prepare('SELECT * FROM project_notes WHERE id = ? AND project_id = ?')
    .get(noteId, projectId) as ProjectNoteRow | undefined;
  if (!row) return null;
  if (!isRecord(input)) {
    throw new ProjectError(400, 'Note details are required.');
  }
  const text =
    'text' in input
      ? normalizeText(input.text, 'Note text', MAX_NOTES_LENGTH, true)
      : row.text;
  const now = new Date().toISOString();
  inTransaction(db, () => {
    db.prepare(
      `UPDATE project_notes SET text = ?, updated_at = ?
       WHERE id = ? AND project_id = ?`,
    ).run(text, now, noteId, projectId);
    db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(now, projectId);
  });
  return rowToProjectNote(
    db.prepare('SELECT * FROM project_notes WHERE id = ?').get(noteId) as unknown as ProjectNoteRow,
  );
}

export function deleteProjectNote(
  db: DatabaseSync,
  projectId: string,
  noteId: string,
): boolean {
  const result = db
    .prepare('DELETE FROM project_notes WHERE id = ? AND project_id = ?')
    .run(noteId, projectId);
  if (Number(result.changes) > 0) {
    db.prepare('UPDATE projects SET updated_at = ? WHERE id = ?').run(
      new Date().toISOString(),
      projectId,
    );
    return true;
  }
  return false;
}

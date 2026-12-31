import type { DatabaseSync } from 'node:sqlite';
import type {
  EmsNoteExportFormat,
  EmsNoteSentiment,
  EmsNoteStatus,
  TodoPriority,
  TodoProgress,
  TodoStatus,
} from '@supertools/shared';
import { strToU8, zipSync } from 'fflate';
import {
  buildEmployeeProfile,
  buildTodoItem,
  formatExportStamp,
  formatIsoDate,
  noteSentimentLabel,
  noteStatusLabel,
  type ExportDocument,
  type ExportNoteSection,
} from './notes-export-model.ts';
import { parseMarkdownBlocks } from './notes-export-markdown.ts';
import { buildNotesDocx } from './notes-export-docx.ts';
import { buildNotesPdf } from './notes-export-pdf.ts';
import { EmsError, getEmployee } from './repository.ts';

const MAX_EXPORT_NOTES = 5000;

interface NoteExportRow {
  id: string;
  note_date: string;
  title: string | null;
  body: string;
  sentiment: EmsNoteSentiment;
  status: EmsNoteStatus;
  created_at: string;
  note_type_name: string;
}

interface AttachmentExportRow {
  note_id: string;
  file_name: string;
  data: Uint8Array;
}

interface TodoExportRow {
  ems_note_id: string;
  title: string;
  priority: TodoPriority;
  progress: TodoProgress;
  status: TodoStatus;
  due_date: string | null;
  completed_at: string | null;
}

interface PreparedAttachment {
  noteNumber: number;
  noteDate: string;
  name: string;
  data: Uint8Array;
}

export interface EmployeeNotesExportResult {
  fileName: string;
  contentType: string;
  body: Buffer;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseExportRequest(input: unknown): {
  format: EmsNoteExportFormat;
  noteIds: string[];
} {
  if (!isRecord(input)) {
    throw new EmsError(400, 'Export request must be an object.');
  }
  const rawFormat = input.format;
  if (rawFormat !== 'md' && rawFormat !== 'docx' && rawFormat !== 'pdf') {
    throw new EmsError(400, 'Choose a valid export format: MD, DOCX, or PDF.');
  }
  if (!Array.isArray(input.noteIds)) {
    throw new EmsError(400, 'Select at least one note to export.');
  }
  const noteIds: string[] = [];
  const seen = new Set<string>();
  for (const raw of input.noteIds) {
    if (typeof raw !== 'string' || raw.trim().length === 0) {
      throw new EmsError(400, 'Note IDs must be text values.');
    }
    const id = raw.trim();
    if (!seen.has(id)) {
      seen.add(id);
      noteIds.push(id);
    }
  }
  if (noteIds.length === 0) {
    throw new EmsError(400, 'Select at least one note to export.');
  }
  if (noteIds.length > MAX_EXPORT_NOTES) {
    throw new EmsError(
      400,
      `A single export can include at most ${MAX_EXPORT_NOTES} notes.`,
    );
  }
  return { format: rawFormat, noteIds };
}

function readNotes(
  db: DatabaseSync,
  employeeId: string,
  noteIds: readonly string[],
): NoteExportRow[] {
  const placeholders = noteIds.map(() => '?').join(', ');
  return db
    .prepare(
      `SELECT n.id, n.note_date, n.title, n.body, n.sentiment, n.status,
              n.created_at, t.name AS note_type_name
       FROM employee_notes n
       JOIN note_types t ON t.id = n.note_type_id
       WHERE n.employee_id = ? AND n.id IN (${placeholders})
       ORDER BY n.note_date ASC, n.created_at ASC, n.id ASC`,
    )
    .all(employeeId, ...noteIds) as unknown as NoteExportRow[];
}

function readAttachments(
  db: DatabaseSync,
  noteIds: readonly string[],
): Map<string, AttachmentExportRow[]> {
  const grouped = new Map<string, AttachmentExportRow[]>();
  if (noteIds.length === 0) {
    return grouped;
  }
  const placeholders = noteIds.map(() => '?').join(', ');
  const rows = db
    .prepare(
      `SELECT note_id, file_name, data
       FROM note_attachments
       WHERE note_id IN (${placeholders})
       ORDER BY created_at ASC, rowid ASC`,
    )
    .all(...noteIds) as unknown as AttachmentExportRow[];
  for (const row of rows) {
    const list = grouped.get(row.note_id) ?? [];
    list.push(row);
    grouped.set(row.note_id, list);
  }
  return grouped;
}

function readTodos(
  db: DatabaseSync,
  noteIds: readonly string[],
): Map<string, TodoExportRow[]> {
  const grouped = new Map<string, TodoExportRow[]>();
  if (noteIds.length === 0) {
    return grouped;
  }
  const placeholders = noteIds.map(() => '?').join(', ');
  const rows = db
    .prepare(
      `SELECT ems_note_id, title, priority, progress, status, due_date,
              completed_at
       FROM todos
       WHERE ems_note_id IN (${placeholders})
       ORDER BY position ASC, created_at ASC, rowid ASC`,
    )
    .all(...noteIds) as unknown as TodoExportRow[];
  for (const row of rows) {
    if (!row.ems_note_id) {
      continue;
    }
    const list = grouped.get(row.ems_note_id) ?? [];
    list.push(row);
    grouped.set(row.ems_note_id, list);
  }
  return grouped;
}

function buildNotesMarkdown(document: ExportDocument): string {
  const lines: string[] = [];
  lines.push(`# ${document.title}`, '');
  if (document.profile && document.profileHeading) {
    lines.push(`## ${document.profileHeading}`, '');
    for (const field of document.profile) {
      lines.push(`- **${field.label}:** ${field.value}`);
    }
  }
  if (document.notesHeading) {
    lines.push('', '---', '', `## ${document.notesHeading}`, '');
  }
  for (const note of document.notes) {
    if (note.heading) {
      lines.push(`### ${note.heading}`, '');
    }
    for (const field of note.meta) {
      lines.push(`- **${field.label}:** ${field.value}`);
    }
    lines.push('', note.body.trim(), '');
    if (note.todos !== undefined) {
      lines.push('#### Todos', '');
      if (note.todos.length === 0) {
        lines.push('_No todos linked to this note._');
      } else {
        for (const todo of note.todos) {
          lines.push(
            `- [${todo.done ? 'x' : ' '}] **${todo.title}** — ${todo.details}`,
          );
        }
      }
    }
    lines.push('');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

function sanitizeFileSegment(value: string, fallback: string): string {
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '');
  return cleaned.length > 0 ? cleaned.slice(0, 120) : fallback;
}

function sanitizeAttachmentName(value: string): string {
  const base = value.split(/[\\/]/).pop() ?? '';
  const cleaned = base
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  if (cleaned.length === 0) {
    return 'attachment';
  }
  return cleaned.slice(0, 200);
}

function uniqueName(name: string, used: Set<string>): string {
  if (!used.has(name)) {
    used.add(name);
    return name;
  }
  const dotIndex = name.lastIndexOf('.');
  const stem = dotIndex > 0 ? name.slice(0, dotIndex) : name;
  const extension = dotIndex > 0 ? name.slice(dotIndex) : '';
  let suffix = 2;
  while (used.has(`${stem}-${suffix}${extension}`)) {
    suffix += 1;
  }
  const result = `${stem}-${suffix}${extension}`;
  used.add(result);
  return result;
}

export async function exportEmployeeNotes(
  db: DatabaseSync,
  employeeId: string,
  input: unknown,
): Promise<EmployeeNotesExportResult> {
  const { format, noteIds } = parseExportRequest(input);
  const employee = getEmployee(db, employeeId);
  if (!employee) {
    throw new EmsError(404, 'Employee not found.');
  }

  const rows = readNotes(db, employeeId, noteIds);
  if (rows.length !== noteIds.length) {
    throw new EmsError(
      400,
      'One or more selected notes do not belong to this employee.',
    );
  }

  const attachmentsByNote = readAttachments(db, noteIds);
  const todosByNote = readTodos(db, noteIds);
  const preparedAttachments: PreparedAttachment[] = [];

  const notes: ExportNoteSection[] = rows.map((row, index) => {
    const noteNumber = index + 1;
    const dateLabel = formatIsoDate(row.note_date);
    const heading = `Note ${noteNumber} — ${
      row.title ?? row.note_type_name
    } (${dateLabel})`;
    const meta = [
      { label: 'Date', value: dateLabel },
      { label: 'Note Type', value: row.note_type_name },
      ...(row.title ? [{ label: 'Title', value: row.title }] : []),
      { label: 'Sentiment', value: noteSentimentLabel(row.sentiment) },
      { label: 'Status', value: noteStatusLabel(row.status) },
    ];
    const todos = (todosByNote.get(row.id) ?? []).map((todo) =>
      buildTodoItem({
        title: todo.title,
        priority: todo.priority,
        progress: todo.progress,
        status: todo.status,
        dueDate: todo.due_date,
        completedAt: todo.completed_at,
      }),
    );
    for (const attachment of attachmentsByNote.get(row.id) ?? []) {
      preparedAttachments.push({
        noteNumber,
        noteDate: row.note_date,
        name: attachment.file_name,
        data: attachment.data,
      });
    }
    return {
      index: noteNumber,
      heading,
      meta,
      body: row.body,
      blocks: parseMarkdownBlocks(row.body),
      todos,
    };
  });

  const document: ExportDocument = {
    title: `Employee Notes — ${employee.fullLegalName}`,
    profile: buildEmployeeProfile(employee),
    profileHeading: 'Employee Details',
    notesHeading: 'Notes',
    notes,
    footerText: `${employee.fullLegalName} — Employee Notes`,
    description: `Employee notes export for ${employee.fullLegalName}`,
  };

  let documentBytes: Uint8Array;
  if (format === 'md') {
    documentBytes = strToU8(buildNotesMarkdown(document));
  } else if (format === 'docx') {
    documentBytes = await buildNotesDocx(document);
  } else {
    documentBytes = await buildNotesPdf(document);
  }

  const entries: Record<string, Uint8Array> = {
    [`notes.${format}`]: documentBytes,
  };
  const usedAttachmentNames = new Set<string>();
  for (const attachment of preparedAttachments) {
    const paddedNumber = String(attachment.noteNumber).padStart(2, '0');
    const baseName = `${paddedNumber}_${attachment.noteDate}_${sanitizeAttachmentName(
      attachment.name,
    )}`;
    const unique = uniqueName(baseName, usedAttachmentNames);
    entries[`attachments/${unique}`] = attachment.data;
  }

  const zipBytes = zipSync(entries, { level: 6 });
  const employeeSegment = sanitizeFileSegment(
    employee.employeeId,
    'employee',
  );
  const fileName = `employee-notes-${employeeSegment}-${formatExportStamp()}.zip`;

  return {
    fileName,
    contentType: 'application/zip',
    body: Buffer.from(zipBytes),
  };
}

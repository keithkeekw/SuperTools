import type { DatabaseSync } from 'node:sqlite';
import type { NoteExportFormat } from '@supertools/shared';
import { strToU8 } from 'fflate';
import type { ExportDocument } from '../ems/notes-export-model.ts';
import { parseMarkdownBlocks } from '../ems/notes-export-markdown.ts';
import { buildNotesDocx } from '../ems/notes-export-docx.ts';
import { buildNotesPdf } from '../ems/notes-export-pdf.ts';
import { NoteError, getNote } from './repository.ts';

const CONTENT_TYPES: Record<NoteExportFormat, string> = {
  md: 'text/markdown; charset=utf-8',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
};

export interface NoteExportResult {
  fileName: string;
  contentType: string;
  body: Buffer;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseExportFormat(input: unknown): NoteExportFormat {
  if (!isRecord(input)) {
    throw new NoteError(400, 'Export request must be an object.');
  }
  const format = input.format;
  if (format !== 'md' && format !== 'docx' && format !== 'pdf') {
    throw new NoteError(400, 'Choose a valid export format: MD, DOCX, or PDF.');
  }
  return format;
}

function displayNoteTitle(title: string): string {
  const trimmed = title.trim();
  return trimmed.length > 0 ? trimmed : 'Untitled Note';
}

function sanitizeFileSegment(value: string, fallback: string): string {
  const cleaned = value
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, '');
  return cleaned.length > 0 ? cleaned.slice(0, 120) : fallback;
}

export function attachmentContentDisposition(fileName: string): string {
  const ascii = fileName
    .replace(/[^\x20-\x7e]/g, '_')
    .replaceAll('"', "'");
  const encoded = encodeURIComponent(fileName).replace(
    /[!'()*]/g,
    (character) =>
      `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

function buildNoteMarkdown(
  title: string,
  tags: readonly string[],
  content: string,
): string {
  const lines: string[] = [`# ${title}`, ''];
  if (tags.length > 0) {
    lines.push(`**Tags:** ${tags.join(', ')}`, '');
  }
  const body = content.trim();
  if (body.length > 0) {
    lines.push(body, '');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

export async function exportNote(
  db: DatabaseSync,
  noteId: string,
  input: unknown,
): Promise<NoteExportResult> {
  const format = parseExportFormat(input);
  const note = getNote(db, noteId);
  if (!note) {
    throw new NoteError(404, 'Note not found.');
  }

  const title = displayNoteTitle(note.title);
  const document: ExportDocument = {
    title,
    notes: [
      {
        index: 1,
        meta:
          note.tags.length > 0
            ? [{ label: 'Tags', value: note.tags.join(', ') }]
            : [],
        body: note.content,
        blocks: parseMarkdownBlocks(note.content),
      },
    ],
    footerText: `${title} — Notes`,
    description: `Exported note: ${title}`,
  };

  let body: Buffer;
  if (format === 'md') {
    body = Buffer.from(
      strToU8(buildNoteMarkdown(title, note.tags, note.content)),
    );
  } else if (format === 'docx') {
    body = await buildNotesDocx(document);
  } else {
    body = await buildNotesPdf(document);
  }

  const segment = sanitizeFileSegment(note.title, 'Untitled Note');
  return {
    fileName: `notes-${segment}.${format}`,
    contentType: CONTENT_TYPES[format],
    body,
  };
}

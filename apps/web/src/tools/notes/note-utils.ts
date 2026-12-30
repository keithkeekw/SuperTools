import type { Note } from '@supertools/shared';

export const MAX_NOTE_TAGS = 20;
export const MAX_NOTE_TAG_LENGTH = 32;
export const UNTITLED_NOTE = 'Untitled Note';

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function displayNoteTitle(title: string): string {
  const trimmed = title.trim();
  return trimmed.length > 0 ? trimmed : UNTITLED_NOTE;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatNoteDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return `${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()}`;
}

export function formatSavedTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function sortNotes(notes: readonly Note[]): Note[] {
  return [...notes].sort((a, b) => {
    if (a.pinned !== b.pinned) {
      return a.pinned ? -1 : 1;
    }
    const updated = b.updatedAt.localeCompare(a.updatedAt);
    if (updated !== 0) {
      return updated;
    }
    const created = b.createdAt.localeCompare(a.createdAt);
    if (created !== 0) {
      return created;
    }
    return a.id.localeCompare(b.id);
  });
}

export function filterNotes(
  notes: readonly Note[],
  search: string,
  activeTag: string | null,
): Note[] {
  const tag = activeTag?.toLocaleLowerCase() ?? null;
  const tagPrefixes: string[] = [];
  const textTokens: string[] = [];

  for (const token of search.trim().split(/\s+/).filter(Boolean)) {
    const lower = token.toLocaleLowerCase();
    if (lower.startsWith('#')) {
      tagPrefixes.push(lower.slice(1));
    } else if (lower.startsWith('tags:')) {
      tagPrefixes.push(lower.slice('tags:'.length));
    } else if (lower.startsWith('tag:')) {
      tagPrefixes.push(lower.slice('tag:'.length));
    } else {
      textTokens.push(token);
    }
  }

  const textQuery = textTokens.join(' ').toLocaleLowerCase();

  return notes.filter((note) => {
    if (
      tag !== null &&
      !note.tags.some((item) => item.toLocaleLowerCase() === tag)
    ) {
      return false;
    }

    const tags = note.tags.map((item) => item.toLocaleLowerCase());
    for (const prefix of tagPrefixes) {
      if (!tags.some((item) => item.startsWith(prefix))) {
        return false;
      }
    }

    if (textQuery.length === 0) {
      return true;
    }

    const haystack =
      `${note.title}\n${note.content}\n${note.tags.join('\n')}`.toLocaleLowerCase();
    return haystack.includes(textQuery);
  });
}

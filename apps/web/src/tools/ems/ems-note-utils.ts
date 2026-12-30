import type {
  EmsAttachmentExtractStatus,
  EmsEmbeddingStatus,
  EmsNoteSentiment,
  EmsNoteStatus,
} from '@supertools/shared';

export const MAX_NOTE_ATTACHMENTS = 5;
export const MAX_NOTE_ATTACHMENT_BYTES = 5 * 1024 * 1024;

export const SENTIMENT_OPTIONS: { value: EmsNoteSentiment; label: string }[] = [
  { value: 'positive', label: 'Positive' },
  { value: 'neutral', label: 'Neutral' },
  { value: 'negative', label: 'Negative' },
];

export const NOTE_STATUS_OPTIONS: { value: EmsNoteStatus; label: string }[] = [
  { value: 'backlog', label: 'Backlog' },
  { value: 'ongoing', label: 'Ongoing' },
  { value: 'pending', label: 'Pending' },
  { value: 'completed', label: 'Completed' },
];

export function noteStatusLabel(status: EmsNoteStatus): string {
  return (
    NOTE_STATUS_OPTIONS.find((option) => option.value === status)?.label ??
    status
  );
}

export function noteStatusBadgeClass(status: EmsNoteStatus): string {
  if (status === 'ongoing') {
    return 'border-cobalt-200 bg-cobalt-50 text-cobalt-700 dark:border-cobalt-800 dark:bg-cobalt-950/40 dark:text-cobalt-300';
  }
  if (status === 'pending') {
    return 'border-warning/30 bg-warning/10 text-warning';
  }
  if (status === 'completed') {
    return 'border-success/30 bg-success/10 text-success';
  }
  return 'border-border bg-muted text-muted-foreground';
}

export function sentimentLabel(sentiment: EmsNoteSentiment): string {
  return SENTIMENT_OPTIONS.find((option) => option.value === sentiment)?.label ?? sentiment;
}

export function sentimentBadgeClass(sentiment: EmsNoteSentiment): string {
  if (sentiment === 'positive') {
    return 'border-success/30 bg-success/10 text-success';
  }
  if (sentiment === 'negative') {
    return 'border-destructive/25 bg-destructive/10 text-destructive';
  }
  return 'border-border bg-muted text-muted-foreground';
}

export function embeddingStatusLabel(status: EmsEmbeddingStatus): string {
  if (status === 'embedded') {
    return 'Embedded';
  }
  if (status === 'failed') {
    return 'Failed';
  }
  return 'Pending';
}

export function embeddingBadgeClass(status: EmsEmbeddingStatus): string {
  if (status === 'embedded') {
    return 'border-success/30 bg-success/10 text-success';
  }
  if (status === 'failed') {
    return 'border-destructive/25 bg-destructive/10 text-destructive';
  }
  return 'border-warning/30 bg-warning/10 text-warning';
}

export function extractStatusLabel(status: EmsAttachmentExtractStatus): string {
  switch (status) {
    case 'pending':
      return 'Extracting text…';
    case 'extracted':
      return 'Text extracted';
    case 'empty':
      return 'No extractable text';
    case 'unsupported':
      return 'Text extraction not supported';
    case 'failed':
      return 'Text extraction failed';
  }
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function todayDdMmYyyy(): string {
  const now = new Date();
  return `${pad2(now.getDate())}/${pad2(now.getMonth() + 1)}/${now.getFullYear()}`;
}

export function formatIsoDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    return isoDate;
  }
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function normalizeNoteDateInput(raw: string): {
  iso: string | null;
  error: string | null;
} {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { iso: null, error: 'Note date is required.' };
  }
  const match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);
  if (!match) {
    return { iso: null, error: 'Note date must be a valid DD/MM/YYYY date.' };
  }
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (year < 1900 || year > 9999 || month < 1 || month > 12) {
    return { iso: null, error: 'Note date must be a valid DD/MM/YYYY date.' };
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return { iso: null, error: 'Note date must be a valid DD/MM/YYYY date.' };
  }
  return {
    iso: `${year}-${pad2(month)}-${pad2(day)}`,
    error: null,
  };
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error(`Unable to read ${file.name}.`));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}

export function attachmentFilenames(names: readonly string[]): string {
  return names.join(', ');
}

import type {
  EmsAttachmentExtractStatus,
} from '@supertools/shared';

const MAX_EXTRACTED_CHARS = 500_000;

export interface ExtractionResult {
  status: Exclude<EmsAttachmentExtractStatus, 'pending'>;
  text: string | null;
  error: string | null;
}

const TEXT_EXTENSIONS = new Set([
  'txt',
  'md',
  'markdown',
  'csv',
  'json',
  'log',
]);

function extensionOf(fileName: string): string {
  const lower = fileName.trim().toLowerCase();
  const dot = lower.lastIndexOf('.');
  if (dot < 0 || dot === lower.length - 1) {
    return '';
  }
  return lower.slice(dot + 1);
}

function cleanText(raw: string): string {
  const withoutBom = raw.replace(/^\uFEFF/, '');
  const cleaned = withoutBom.replace(/\0/g, '').trim();
  if (cleaned.length > MAX_EXTRACTED_CHARS) {
    return cleaned.slice(0, MAX_EXTRACTED_CHARS);
  }
  return cleaned;
}

function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const singleLine = message.replace(/\s+/g, ' ').trim();
  return singleLine.length > 300 ? `${singleLine.slice(0, 300)}…` : singleLine;
}

export async function extractAttachmentText(
  fileName: string,
  data: Buffer,
): Promise<ExtractionResult> {
  const ext = extensionOf(fileName);
  if (TEXT_EXTENSIONS.has(ext)) {
    try {
      const text = cleanText(data.toString('utf8'));
      return text.length === 0
        ? { status: 'empty', text: null, error: null }
        : { status: 'extracted', text, error: null };
    } catch (error) {
      return { status: 'failed', text: null, error: errorText(error) };
    }
  }

  if (ext === 'pdf') {
    try {
      const { PDFParse } = await import('pdf-parse');
      const parser = new PDFParse({ data: new Uint8Array(data) });
      try {
        const result = await parser.getText();
        const text = cleanText(result.text ?? '');
        return text.length === 0
          ? { status: 'empty', text: null, error: null }
          : { status: 'extracted', text, error: null };
      } finally {
        await parser.destroy().catch(() => undefined);
      }
    } catch (error) {
      return { status: 'failed', text: null, error: errorText(error) };
    }
  }

  if (ext === 'docx') {
    try {
      const mammothModule = await import('mammoth');
      const mammoth = mammothModule.default;
      const result = await mammoth.extractRawText({ buffer: data });
      const text = cleanText(result.value ?? '');
      return text.length === 0
        ? { status: 'empty', text: null, error: null }
        : { status: 'extracted', text, error: null };
    } catch (error) {
      return { status: 'failed', text: null, error: errorText(error) };
    }
  }

  return { status: 'unsupported', text: null, error: null };
}

export function extractionStatusLabel(
  status: EmsAttachmentExtractStatus,
): string {
  switch (status) {
    case 'pending':
      return 'Extracting…';
    case 'extracted':
      return 'Text extracted';
    case 'empty':
      return 'No text found';
    case 'unsupported':
      return 'Text extraction not supported';
    case 'failed':
      return 'Text extraction failed';
  }
}

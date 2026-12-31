import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { EmsNoteExportFormat } from '@supertools/shared';
import {
  CircleAlertIcon,
  DownloadIcon,
  FileOutputIcon,
  FileTextIcon,
  FileTypeIcon,
} from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import {
  ToggleGroup,
  ToggleGroupItem,
} from '@/components/ui/toggle-group';

interface NoteExportDialogProps {
  open: boolean;
  count: number;
  onOpenChange: (open: boolean) => void;
  onExport: (format: EmsNoteExportFormat) => Promise<string | null>;
}

export function NoteExportDialog({
  open,
  count,
  onOpenChange,
  onExport,
}: NoteExportDialogProps) {
  const [format, setFormat] = useState<EmsNoteExportFormat>('md');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setFormat('md');
      setPending(false);
      setError(null);
    }
  }, [open]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || count === 0) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      const failure = await onExport(format);
      if (failure) {
        setError(failure);
        return;
      }
      onOpenChange(false);
    } catch (exportError) {
      setError(
        exportError instanceof Error
          ? exportError.message
          : String(exportError),
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">
            Export Notes
          </DialogTitle>
          <DialogDescription>
            {count === 1
              ? 'Export 1 note from the current filtered result.'
              : `Export ${count} notes from the current filtered result.`}{' '}
            The active search, filters, and date range are applied. A ZIP
            download includes the document and an attachments/ folder for all
            exported attachments.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <FieldGroup className="gap-4">
            <Field>
              <FieldLabel>Format</FieldLabel>
              <ToggleGroup
                value={[format]}
                onValueChange={(values) => {
                  const next = values[0];
                  if (next === 'md' || next === 'docx' || next === 'pdf') {
                    setFormat(next);
                    setError(null);
                  }
                }}
                variant="outline"
                size="default"
                spacing={0}
                aria-label="Export Format"
                className="w-full"
              >
                <ToggleGroupItem
                  value="md"
                  className="flex-1 gap-1.5 px-3"
                  title="Export as Markdown"
                >
                  <FileTextIcon aria-hidden="true" />
                  MD
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="docx"
                  className="flex-1 gap-1.5 px-3"
                  title="Export as a Word document"
                >
                  <FileTypeIcon aria-hidden="true" />
                  DOCX
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="pdf"
                  className="flex-1 gap-1.5 px-3"
                  title="Export as a PDF document"
                >
                  <FileOutputIcon aria-hidden="true" />
                  PDF
                </ToggleGroupItem>
              </ToggleGroup>
              <FieldDescription>
                {format === 'md'
                  ? 'Markdown keeps each note body as written with structured headings and metadata.'
                  : format === 'docx'
                    ? 'DOCX is a Word document with styled headings, lists, tables, and linked todos.'
                    : 'PDF is a printable document with embedded fonts, clickable links, tables, and page numbers.'}
              </FieldDescription>
            </Field>
          </FieldGroup>

          {error && (
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertTitle>Unable to Export Notes</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={pending || count === 0}
              title={`Download filtered notes as ${format.toUpperCase()}`}
            >
              <DownloadIcon data-icon="inline-start" />
              {pending ? 'Exporting…' : 'Export'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

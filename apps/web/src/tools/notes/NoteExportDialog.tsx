import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { NoteExportFormat } from '@supertools/shared';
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
  noteTitle: string;
  onOpenChange: (open: boolean) => void;
  onExport: (format: NoteExportFormat) => Promise<string | null>;
}

export function NoteExportDialog({
  open,
  noteTitle,
  onOpenChange,
  onExport,
}: NoteExportDialogProps) {
  const [format, setFormat] = useState<NoteExportFormat>('md');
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
    if (pending) {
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
            Export Note
          </DialogTitle>
          <DialogDescription>
            Export “{noteTitle}” as a single file. The document includes the
            note title, tags, and body.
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
                  ? 'Markdown keeps the note body as written with the title and tags at the top.'
                  : format === 'docx'
                    ? 'DOCX is a Word document with styled headings, lists, tables, quotes, and code blocks.'
                    : 'PDF is a printable document with embedded fonts, clickable links, tables, and page numbers.'}
              </FieldDescription>
            </Field>
          </FieldGroup>

          {error && (
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertTitle>Unable to Export Note</AlertTitle>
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
              disabled={pending}
              title={`Export note as ${format.toUpperCase()}`}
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

import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { DownloadIcon, FileSpreadsheetIcon, FileTextIcon } from 'lucide-react';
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
import type { ProjectExportFormat } from './project-export';

export function ProjectExportDialog({
  open,
  title,
  description,
  count,
  onOpenChange,
  onExport,
}: {
  open: boolean;
  title: string;
  description: string;
  count: number;
  onOpenChange: (open: boolean) => void;
  onExport: (format: ProjectExportFormat) => void;
}) {
  const [format, setFormat] = useState<ProjectExportFormat>('xlsx');

  useEffect(() => {
    if (open) setFormat('xlsx');
  }, [open]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (count <= 0) return;
    onExport(format);
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <FieldGroup className="gap-4">
            <Field>
              <FieldLabel>Format</FieldLabel>
              <ToggleGroup
                value={[format]}
                onValueChange={(values) => {
                  const next = values[0];
                  if (next === 'csv' || next === 'xlsx') setFormat(next);
                }}
                variant="outline"
                size="default"
                spacing={0}
                aria-label="Export Format"
                className="w-full"
              >
                <ToggleGroupItem value="csv" className="flex-1 gap-1.5 px-3">
                  <FileTextIcon aria-hidden="true" />
                  CSV
                </ToggleGroupItem>
                <ToggleGroupItem value="xlsx" className="flex-1 gap-1.5 px-3">
                  <FileSpreadsheetIcon aria-hidden="true" />
                  XLSX
                </ToggleGroupItem>
              </ToggleGroup>
              <FieldDescription>
                {format === 'csv'
                  ? 'CSV is a plain text file with project details and task rows.'
                  : 'XLSX is an Excel workbook with Project and Tasks sheets.'}
              </FieldDescription>
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={count <= 0}>
              <DownloadIcon data-icon="inline-start" />
              Export
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

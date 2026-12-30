import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  DownloadIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
} from 'lucide-react';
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
import type { EmployeeExportFormat } from './ems-export';

interface ExportDialogProps {
  open: boolean;
  count: number;
  onOpenChange: (open: boolean) => void;
  onExport: (format: EmployeeExportFormat) => Promise<boolean | void> | boolean | void;
}

export function ExportDialog({
  open,
  count,
  onOpenChange,
  onExport,
}: ExportDialogProps) {
  const [format, setFormat] = useState<EmployeeExportFormat>('csv');
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (open) {
      setFormat('csv');
      setPending(false);
    }
  }, [open]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) {
      return;
    }
    setPending(true);
    try {
      await onExport(format);
      onOpenChange(false);
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">
            Export Employees
          </DialogTitle>
          <DialogDescription>
            {count === 1
              ? 'Export 1 employee from the current filtered result.'
              : `Export ${count} employees from the current filtered result.`}{' '}
            The active tab, search, filters, and sort order are applied. All
            employee details and their notes are included.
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
                  if (next === 'csv' || next === 'xlsx') {
                    setFormat(next);
                  }
                }}
                variant="outline"
                size="default"
                spacing={0}
                aria-label="Export Format"
                className="w-full"
              >
                <ToggleGroupItem
                  value="csv"
                  className="flex-1 gap-1.5 px-3"
                  title="Export as CSV"
                >
                  <FileTextIcon aria-hidden="true" />
                  CSV
                </ToggleGroupItem>
                <ToggleGroupItem
                  value="xlsx"
                  className="flex-1 gap-1.5 px-3"
                  title="Export as an XLSX Excel workbook"
                >
                  <FileSpreadsheetIcon aria-hidden="true" />
                  XLSX
                </ToggleGroupItem>
              </ToggleGroup>
              <FieldDescription>
                {format === 'csv'
                  ? 'CSV is a plain text file with one row per employee and a formatted Notes column.'
                  : 'XLSX is an Excel workbook with an Employees sheet and a separate Notes sheet.'}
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
            <Button
              type="submit"
              disabled={pending}
              title={`Download filtered employees as ${format.toUpperCase()}`}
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

import { useEffect, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import type { BulkImportEmployeeError } from '@supertools/shared';
import { WarningCircle, DownloadSimple, UploadSimple } from '@phosphor-icons/react'
import { ApiError } from '@/api';
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert';
import { Button, buttonVariants } from '@/components/ui/button';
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
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { errorMessage } from './ems-utils';

const SAMPLE_CSV = `Full Legal Name,Also Known As,Employee ID,Email Address,Department,Team,Birth Date,Date Joined,Status
Jane Doe,Janie,EMP-0001,jane@example.com,Engineering,Platform,15/08,01/02/2024,Hired`;

interface BulkAddDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImport: (csv: string) => Promise<{ imported: number }>;
  onImported: (count: number) => void;
}

export function BulkAddDialog({
  open,
  onOpenChange,
  onImport,
  onImported,
}: BulkAddDialogProps) {
  const [fileName, setFileName] = useState<string | null>(null);
  const [csvText, setCsvText] = useState('');
  const [fileError, setFileError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<BulkImportEmployeeError[]>([]);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    setFileName(null);
    setCsvText('');
    setFileError(null);
    setError(null);
    setRowErrors([]);
    setPending(false);
  }, [open]);

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0];
    input.value = '';
    if (!file) {
      return;
    }
    setFileError(null);
    setError(null);
    setRowErrors([]);
    try {
      const text = await file.text();
      if (text.trim().length === 0) {
        setFileName(null);
        setCsvText('');
        setFileError('The selected CSV file is empty.');
        return;
      }
      setFileName(file.name);
      setCsvText(text);
    } catch {
      setFileName(null);
      setCsvText('');
      setFileError('Unable to read the selected file.');
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (csvText.length === 0 || pending) {
      return;
    }
    setPending(true);
    setError(null);
    setRowErrors([]);
    try {
      const result = await onImport(csvText);
      onOpenChange(false);
      onImported(result.imported);
    } catch (importError) {
      if (
        importError instanceof ApiError &&
        importError.errors &&
        importError.errors.length > 0
      ) {
        setError(importError.message);
        setRowErrors(importError.errors);
      } else {
        setError(errorMessage(importError));
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!pending) {
          onOpenChange(nextOpen);
        }
      }}
    >
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">
            Bulk Add Employees
          </DialogTitle>
          <DialogDescription>
            Import multiple employees from a CSV file. Every row is validated
            before anything is imported.
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-w-0 flex-col gap-4">
          <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-background p-3 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="m-0 font-medium text-foreground">CSV Format</p>
              <a
                href="/api/tools/ems/employees/template"
                download="ems-employee-template.csv"
                title="Download a CSV template with the required headers"
                className={buttonVariants({ variant: 'outline', size: 'sm' })}
              >
                <DownloadSimple data-icon="inline-start" />
                Download Template
              </a>
            </div>
            <p className="m-0 text-xs leading-relaxed text-muted-foreground">
              Columns: Full Legal Name, Also Known As, Employee ID, Email
              Address, Department, Team, Birth Date, Date Joined, Status. Use
              DD/MM for Birth Date, DD/MM/YYYY for Date Joined, and Hired,
              Probation, PIP, or Terminated (blank defaults to Hired). Departments and teams must
              already exist in Manage Lists; the template contains headers only.
            </p>
            <pre className="m-0 max-w-full min-w-0 overflow-x-auto rounded-lg bg-muted p-3 font-mono text-xs leading-relaxed text-foreground">
              {SAMPLE_CSV}
            </pre>
          </div>

          <form onSubmit={handleSubmit} noValidate className="flex min-w-0 flex-col gap-4">
            <FieldGroup className="gap-4">
              <Field data-invalid={fileError ? true : undefined}>
                <FieldLabel htmlFor="ems-bulk-file">
                  CSV File
                  <span aria-hidden="true" className="text-destructive">
                    *
                  </span>
                  <span className="sr-only"> (Required)</span>
                </FieldLabel>
                <Input
                  id="ems-bulk-file"
                  type="file"
                  accept=".csv,text/csv"
                  title="Choose a CSV file matching the template headers"
                  className="h-auto py-1.5 file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-2.5 file:py-1 file:text-sm file:font-medium file:text-secondary-foreground hover:file:bg-secondary/80"
                  onChange={(event) => {
                    void handleFileChange(event);
                  }}
                  aria-invalid={fileError ? true : undefined}
                  aria-describedby={
                    fileError ? 'ems-bulk-file-error' : 'ems-bulk-file-help'
                  }
                />
                {fileError ? (
                  <FieldError id="ems-bulk-file-error">{fileError}</FieldError>
                ) : (
                  <FieldDescription id="ems-bulk-file-help">
                    {fileName
                      ? `Selected file: ${fileName}`
                      : 'Download the template and upload a filled CSV file.'}
                  </FieldDescription>
                )}
              </Field>

              {error && (
                <Alert variant="destructive">
                  <WarningCircle />
                  <AlertTitle>Import Failed</AlertTitle>
                  <AlertDescription>
                    <span>{error}</span>
                    {rowErrors.length > 0 && (
                      <ul className="m-0 mt-2 flex max-h-40 list-none flex-col gap-1 overflow-y-auto p-0 text-xs">
                        {rowErrors.map((rowError, index) => (
                          <li key={`${rowError.row}-${index}`}>
                            Row {rowError.row}: {rowError.message}
                          </li>
                        ))}
                      </ul>
                    )}
                  </AlertDescription>
                </Alert>
              )}
            </FieldGroup>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={pending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={csvText.length === 0 || pending}>
                <UploadSimple data-icon="inline-start" />
                {pending ? 'Importing…' : 'Import Employees'}
              </Button>
            </DialogFooter>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
}

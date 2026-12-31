import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type { UpdateVaultFileRequest, VaultFile, VaultFolder } from '@supertools/shared';
import {
  ChevronDownIcon,
  CircleAlertIcon,
  DownloadIcon,
  FileIcon,
} from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import { cn } from '@/lib/utils';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { VaultTagEditor } from './VaultTagEditor';
import {
  errorMessage,
  folderOptions,
  formatVaultDateTime,
  formatVaultFileSize,
  isPreviewableVaultFile,
  vaultCategoryLabel,
  vaultFileCategory,
  vaultFileContentUrl,
  vaultFilePreviewUrl,
} from './vault-utils';

interface VaultFileDialogProps {
  open: boolean;
  file: VaultFile | null;
  folders: VaultFolder[];
  tagSuggestions: string[];
  onOpenChange: (open: boolean) => void;
  onSubmit: (
    file: VaultFile,
    values: UpdateVaultFileRequest,
  ) => Promise<void>;
}

const UNFILED_VALUE = '__unfiled__';

const TEXT_PREVIEW_MIME_TYPES = new Set([
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/json',
]);

function TextFilePreview({ file }: { file: VaultFile }) {
  const [state, setState] = useState<
    | { status: 'loading' }
    | { status: 'ready'; text: string }
    | { status: 'error' }
  >({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    fetch(vaultFilePreviewUrl(file)).then(
      async (response) => {
        if (!response.ok) {
          throw new Error('Unable to load preview.');
        }
        return response.text();
      },
    ).then(
      (text) => {
        if (!cancelled) {
          setState({ status: 'ready', text });
        }
      },
      () => {
        if (!cancelled) {
          setState({ status: 'error' });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [file.id, file.updatedAt]);

  if (state.status === 'loading') {
    return (
      <div className="flex size-full items-center justify-center text-sm text-muted-foreground">
        Loading preview…
      </div>
    );
  }
  if (state.status === 'error') {
    return (
      <div className="flex size-full items-center justify-center text-sm text-muted-foreground">
        Preview could not be loaded.
      </div>
    );
  }
  return (
    <div className="size-full overflow-x-hidden overflow-y-auto p-3">
      <pre className="m-0 max-w-full whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-foreground">
        {state.text}
      </pre>
    </div>
  );
}

export function VaultFileDialog({
  open,
  file,
  folders,
  tagSuggestions,
  onOpenChange,
  onSubmit,
}: VaultFileDialogProps) {
  const [name, setName] = useState('');
  const [folderValue, setFolderValue] = useState(UNFILED_VALUE);
  const [tags, setTags] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [metadataExpanded, setMetadataExpanded] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !file) {
      return;
    }
    setName(file.originalName);
    setFolderValue(file.folderId ?? UNFILED_VALUE);
    setTags(file.tags);
    setNotes(file.notes ?? '');
    setMetadataExpanded(false);
    setNameError(null);
    setFormError(null);
    setSaving(false);
  }, [open, file]);

  const folderItems = useMemo(
    () => [
      { value: UNFILED_VALUE, label: 'All Files (No Folder)' },
      ...folderOptions(folders),
    ],
    [folders],
  );

  if (!file) {
    return null;
  }

  const category = vaultFileCategory(file);
  const previewable = isPreviewableVaultFile(file);
  const mime = file.mimeType.toLowerCase();
  const isImage = mime.startsWith('image/');
  const isTextPreview = TEXT_PREVIEW_MIME_TYPES.has(mime);
  const isPdf = mime === 'application/pdf';

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) {
      return;
    }
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setNameError('Enter a file name.');
      return;
    }
    if (trimmed.length > 255) {
      setNameError('File name must be 255 characters or fewer.');
      return;
    }
    setNameError(null);
    setFormError(null);
    setSaving(true);
    try {
      await onSubmit(file, {
        name: trimmed,
        folderId: folderValue === UNFILED_VALUE ? null : folderValue,
        tags,
        notes: notes.trim().length > 0 ? notes : null,
      });
      onOpenChange(false);
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!saving) {
          onOpenChange(nextOpen);
        }
      }}
    >
      <DialogContent className="max-h-[calc(100svh-2rem)] max-w-[calc(100vw-2rem)] overflow-x-hidden overflow-y-auto sm:max-w-5xl lg:flex lg:h-[min(88svh,780px)] lg:flex-col lg:overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle className="text-lg font-semibold">File Details</DialogTitle>
          <DialogDescription>
            View file metadata, preview the file, and organize it into folders
            and tags.
          </DialogDescription>
        </DialogHeader>

        <div className="grid min-h-0 gap-4 lg:flex-1 lg:grid-cols-[minmax(0,1.4fr)_minmax(320px,1fr)] lg:items-stretch lg:overflow-hidden">
          <div className="relative flex h-[min(50svh,420px)] min-w-0 max-w-full items-center justify-center overflow-hidden rounded-xl border border-border bg-muted/40 lg:h-full lg:min-h-0">
            {previewable && isImage ? (
              <img
                src={vaultFilePreviewUrl(file)}
                alt={file.originalName}
                className="absolute inset-0 size-full max-w-full object-contain"
              />
            ) : previewable && isPdf ? (
              <iframe
                src={`${vaultFilePreviewUrl(file)}#view=FitH`}
                title={`Preview of ${file.originalName}`}
                className="absolute inset-0 size-full max-w-full border-0 bg-background"
              />
            ) : previewable && isTextPreview ? (
              <TextFilePreview file={file} />
            ) : (
              <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-sm text-muted-foreground">
                <FileIcon
                  className="size-12 text-muted-foreground"
                  aria-hidden="true"
                />
                <span>Preview is not available for this file type.</span>
              </div>
            )}
          </div>

          <div className="flex min-h-0 min-w-0 flex-col gap-4 lg:overflow-y-auto lg:pr-1">
            <div className="rounded-xl border border-border bg-muted/20 text-sm">
              <button
                type="button"
                aria-expanded={metadataExpanded}
                title={
                  metadataExpanded
                    ? 'Collapse file type and metadata'
                    : 'Expand file type and metadata'
                }
                onClick={() => setMetadataExpanded((expanded) => !expanded)}
                className="flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-muted/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="min-w-0">
                  <span className="block text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Type
                  </span>
                  <span className="mt-0.5 block break-all text-foreground">
                    {vaultCategoryLabel(category)}
                    {file.extension ? ` (.${file.extension.toUpperCase()})` : ''}
                    <span className="block text-xs text-muted-foreground">
                      {file.mimeType}
                    </span>
                  </span>
                </span>
                <ChevronDownIcon
                  aria-hidden="true"
                  className={cn(
                    'size-4 shrink-0 text-muted-foreground transition-transform',
                    !metadataExpanded && '-rotate-90',
                  )}
                />
              </button>
              {metadataExpanded && (
                <div className="grid grid-cols-2 gap-3 border-t border-border p-3">
                  <div>
                    <p className="m-0 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Size
                    </p>
                    <p className="m-0 mt-0.5 text-foreground">
                      {formatVaultFileSize(file.size)}
                    </p>
                  </div>
                  <div>
                    <p className="m-0 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Created Date
                    </p>
                    <p className="m-0 mt-0.5 text-foreground">
                      {formatVaultDateTime(file.createdAt)}
                    </p>
                  </div>
                  <div className="col-span-2">
                    <p className="m-0 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Last Modified Date
                    </p>
                    <p className="m-0 mt-0.5 text-foreground">
                      {formatVaultDateTime(file.lastModifiedAt)}
                    </p>
                  </div>
                  <div className="col-span-2">
                    <p className="m-0 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Stored In
                    </p>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline">
                        {file.folderName ?? 'All Files'}
                      </Badge>
                      {file.tags.length === 0 ? (
                        <span className="text-xs text-muted-foreground">
                          No tags
                        </span>
                      ) : (
                        file.tags.map((tag) => (
                          <Badge key={tag} variant="secondary" title={tag}>
                            {tag}
                          </Badge>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <form
              onSubmit={handleSubmit}
              noValidate
              className="flex flex-col gap-4"
            >
              <FieldGroup className="gap-4">
                <Field data-invalid={nameError ? true : undefined}>
                  <FieldLabel htmlFor="vault-file-name">
                    File Name
                    <span aria-hidden="true" className="text-destructive">
                      *
                    </span>
                    <span className="sr-only"> (Required)</span>
                  </FieldLabel>
                  <Input
                    id="vault-file-name"
                    value={name}
                    onChange={(event) => {
                      setName(event.target.value);
                      setNameError(null);
                      setFormError(null);
                    }}
                    maxLength={255}
                    className="h-10"
                    autoComplete="off"
                    aria-invalid={nameError ? true : undefined}
                  />
                  {nameError && <FieldError>{nameError}</FieldError>}
                </Field>

                <Field>
                  <FieldLabel htmlFor="vault-file-folder">Folder</FieldLabel>
                  <Select
                    items={folderItems}
                    value={folderValue}
                    onValueChange={(value) => {
                      if (typeof value === 'string') {
                        setFolderValue(value);
                        setFormError(null);
                      }
                    }}
                  >
                    <SelectTrigger
                      id="vault-file-folder"
                      aria-label="Folder"
                      title="Choose the folder for this file"
                      className="h-10 w-full"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {folderItems.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>

                <Field>
                  <FieldLabel htmlFor="vault-file-tags">Tags</FieldLabel>
                  <VaultTagEditor
                    key={`${file.id}-${open}`}
                    id="vault-file-tags"
                    tags={tags}
                    onChange={(nextTags) => {
                      setTags(nextTags);
                      setFormError(null);
                    }}
                    suggestions={tagSuggestions}
                    disabled={saving}
                  />
                  <FieldDescription>
                    Assign free-form tags to make this file easier to find.
                  </FieldDescription>
                </Field>

                <Field>
                  <FieldLabel htmlFor="vault-file-notes">Notes</FieldLabel>
                  <Textarea
                    id="vault-file-notes"
                    value={notes}
                    onChange={(event) => {
                      setNotes(event.target.value);
                      setFormError(null);
                    }}
                    maxLength={10000}
                    rows={4}
                    placeholder="Add notes about this file..."
                    title="Add notes about this file"
                    className="min-h-24 max-h-64 resize-y overflow-y-auto"
                  />
                  <FieldDescription>
                    Optional notes about this file (up to 10,000 characters).
                  </FieldDescription>
                </Field>

                {formError && (
                  <Alert variant="destructive">
                    <CircleAlertIcon />
                    <AlertTitle>Unable to Save File Details</AlertTitle>
                    <AlertDescription>{formError}</AlertDescription>
                  </Alert>
                )}
              </FieldGroup>

              <DialogFooter className="mx-0 mb-0 flex flex-wrap items-center justify-between gap-2 rounded-b-xl border-t bg-muted/50 p-3 sm:flex-row sm:justify-between">
                <a
                  href={vaultFileContentUrl(file)}
                  download={file.originalName}
                  title={`Download ${file.originalName}`}
                  className={cn(buttonVariants({ variant: 'outline' }))}
                >
                  <DownloadIcon data-icon="inline-start" />
                  Download
                </a>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={saving}
                    title="Close file details"
                    onClick={() => onOpenChange(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={saving}
                    title="Save file details"
                  >
                    {saving ? 'Saving…' : 'Save Changes'}
                  </Button>
                </div>
              </DialogFooter>
            </form>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

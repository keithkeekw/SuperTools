import { useEffect, useMemo, useState } from 'react';
import type { VaultFile } from '@supertools/shared';
import { CircleAlertIcon, FileTextIcon, SearchIcon, StarIcon } from 'lucide-react';
import { getVaultFiles } from '@/api';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  formatVaultFileSize,
  vaultCategoryBadgeClass,
  vaultCategoryLabel,
  vaultFileCategory,
} from '@/tools/vault/vault-utils';

export function VaultPickerDialog({
  open,
  busy,
  onOpenChange,
  onSelect,
}: {
  open: boolean;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (file: VaultFile) => void;
}) {
  const [files, setFiles] = useState<VaultFile[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setStatus('loading');
    setError(null);
    setSearch('');
    getVaultFiles().then(
      (result) => {
        if (cancelled) return;
        setFiles(result);
        setStatus('ready');
      },
      (loadError: unknown) => {
        if (cancelled) return;
        setError(loadError instanceof Error ? loadError.message : String(loadError));
        setStatus('error');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [open]);

  const visibleFiles = useMemo(() => {
    const query = search.trim().toLowerCase();
    return [...files]
      .filter((file) => {
        if (!query) return true;
        return [file.originalName, file.folderName ?? '', ...file.tags]
          .join('\n')
          .toLowerCase()
          .includes(query);
      })
      .sort((left, right) => {
        if (left.favorite !== right.favorite) return left.favorite ? -1 : 1;
        return left.originalName.localeCompare(right.originalName, undefined, {
          sensitivity: 'base',
        });
      });
  }, [files, search]);

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">
            Attach Vault File
          </DialogTitle>
          <DialogDescription>
            Choose a Vault file to include as chat context. Its extracted text
            will be sent to the AI model and cited as a Source.
          </DialogDescription>
        </DialogHeader>

        <div className="relative">
          <SearchIcon
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search Vault files by name, folder, or tag..."
            className="h-9 pl-8"
            aria-label="Search Vault files"
            title="Search Vault files"
          />
        </div>

        {status === 'loading' ? (
          <div role="status" className="flex flex-col gap-2">
            <span className="sr-only">Loading Vault files…</span>
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : status === 'error' ? (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>Unable to Load Vault Files</AlertTitle>
            <AlertDescription>{error ?? 'Unable to load Vault files.'}</AlertDescription>
          </Alert>
        ) : visibleFiles.length === 0 ? (
          <p className="m-0 rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
            {files.length === 0
              ? 'No Vault files yet. Upload files in Vault first.'
              : 'No Vault files match your search.'}
          </p>
        ) : (
          <div className="flex max-h-80 flex-col gap-1.5 overflow-y-auto pr-1">
            {visibleFiles.map((file) => {
              const category = vaultFileCategory(file);
              return (
                <button
                  key={file.id}
                  type="button"
                  disabled={busy}
                  onClick={() => onSelect(file)}
                  title={`Attach ${file.originalName}`}
                  className="flex w-full items-center gap-2 rounded-lg border border-border bg-background px-3 py-2 text-left transition-colors hover:border-primary/30 hover:bg-muted/50 disabled:pointer-events-none disabled:opacity-50"
                >
                  {file.favorite ? (
                    <StarIcon
                      className="size-4 shrink-0 fill-current text-warning"
                      aria-hidden="true"
                    />
                  ) : (
                    <FileTextIcon
                      className="size-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">
                      {file.originalName}
                    </span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {file.folderName ?? 'All Files'} ·{' '}
                      {formatVaultFileSize(file.size)}
                    </span>
                  </span>
                  <Badge
                    variant="outline"
                    className={vaultCategoryBadgeClass(category)}
                  >
                    {vaultCategoryLabel(category)}
                  </Badge>
                </button>
              );
            })}
          </div>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            title="Close Vault file picker"
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

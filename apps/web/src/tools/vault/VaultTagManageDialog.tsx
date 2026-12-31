import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { VaultTag } from '@supertools/shared';
import { CheckIcon, PencilIcon, Trash2Icon, XIcon } from 'lucide-react';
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
import { errorMessage, MAX_VAULT_TAG_LENGTH } from './vault-utils';

interface VaultTagManageDialogProps {
  open: boolean;
  tags: VaultTag[];
  onOpenChange: (open: boolean) => void;
  onRenameTag: (id: string, name: string) => Promise<unknown>;
  onDeleteTag: (id: string) => Promise<void>;
}

function TagRow({
  tag,
  onRename,
  onDelete,
}: {
  tag: VaultTag;
  onRename: (name: string) => Promise<unknown>;
  onDelete: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(tag.name);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(tag.name);
    setError(null);
  }, [tag.name]);

  async function handleRename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) {
      return;
    }
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setError('Enter a tag name.');
      return;
    }
    if (trimmed.length > MAX_VAULT_TAG_LENGTH) {
      setError(`Tags must be ${MAX_VAULT_TAG_LENGTH} characters or fewer.`);
      return;
    }
    setPending(true);
    setError(null);
    try {
      await onRename(trimmed);
      setEditing(false);
    } catch (renameError) {
      setError(errorMessage(renameError));
    } finally {
      setPending(false);
    }
  }

  async function handleDelete() {
    if (pending) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      await onDelete();
    } catch (deleteError) {
      setError(errorMessage(deleteError));
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-background px-3 py-2">
      {editing ? (
        <form onSubmit={handleRename} className="flex items-center gap-2">
          <Input
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              setError(null);
            }}
            maxLength={MAX_VAULT_TAG_LENGTH}
            className="h-8 min-w-0 flex-1"
            autoFocus
            aria-label={`Rename tag ${tag.name}`}
          />
          <Button
            type="submit"
            variant="outline"
            size="icon-xs"
            disabled={pending}
            aria-label={`Save tag ${tag.name}`}
            title="Save tag name"
          >
            <CheckIcon />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={pending}
            aria-label={`Cancel renaming ${tag.name}`}
            title="Cancel"
            onClick={() => {
              setEditing(false);
              setName(tag.name);
              setError(null);
            }}
          >
            <XIcon />
          </Button>
        </form>
      ) : (
        <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">
            {tag.name}
          </span>
          <Badge variant="secondary" className="shrink-0">
            {tag.fileCount} {tag.fileCount === 1 ? 'file' : 'files'}
          </Badge>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={pending}
            aria-label={`Rename tag ${tag.name}`}
            title="Rename Tag"
            onClick={() => {
              setEditing(true);
              setName(tag.name);
              setError(null);
            }}
          >
            <PencilIcon />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={pending}
            aria-label={`Delete tag ${tag.name}`}
            title="Delete Tag (files are kept)"
            onClick={() => {
              void handleDelete();
            }}
            className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2Icon />
          </Button>
        </div>
      )}
      {error && (
        <p role="alert" className="m-0 text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

export function VaultTagManageDialog({
  open,
  tags,
  onOpenChange,
  onRenameTag,
  onDeleteTag,
}: VaultTagManageDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">Manage Tags</DialogTitle>
          <DialogDescription>
            Rename or delete tags. Deleting a tag removes it from files but does
            not delete any files. New tags are created when you add them to a
            file.
          </DialogDescription>
        </DialogHeader>

        {tags.length === 0 ? (
          <p className="m-0 rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
            No tags yet. Add tags in a file&apos;s details to create them.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {tags.map((tag) => (
              <TagRow
                key={tag.id}
                tag={tag}
                onRename={(name) => onRenameTag(tag.id, name)}
                onDelete={() => onDeleteTag(tag.id)}
              />
            ))}
          </div>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            title="Close Manage Tags"
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

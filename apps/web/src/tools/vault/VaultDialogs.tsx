import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { VaultFile, VaultFolder } from '@supertools/shared';
import { CircleAlertIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { VaultTagEditor } from './VaultTagEditor';
import { errorMessage, folderOptions } from './vault-utils';

interface VaultFileDeleteDialogProps {
  open: boolean;
  file: VaultFile | null;
  onOpenChange: (open: boolean) => void;
  onConfirm: (file: VaultFile) => Promise<void>;
}

export function VaultFileDeleteDialog({
  open,
  file,
  onOpenChange,
  onConfirm,
}: VaultFileDeleteDialogProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPending(false);
      setError(null);
    }
  }, [open, file]);

  async function handleConfirm() {
    if (!file) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      await onConfirm(file);
      onOpenChange(false);
    } catch (deleteError) {
      setError(errorMessage(deleteError));
    } finally {
      setPending(false);
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(nextOpen) => !pending && onOpenChange(nextOpen)}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete File?</AlertDialogTitle>
          <AlertDialogDescription>
            {file
              ? `\u201c${file.originalName}\u201d will be permanently deleted from Vault and disk. This action cannot be undone.`
              : 'This file will be permanently deleted.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>Unable to Delete File</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={pending}
            onClick={() => {
              void handleConfirm();
            }}
          >
            {pending ? 'Deleting…' : 'Delete'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

interface VaultFolderDeleteDialogProps {
  open: boolean;
  folder: VaultFolder | null;
  onOpenChange: (open: boolean) => void;
  onConfirm: (folder: VaultFolder) => Promise<void>;
}

export function VaultFolderDeleteDialog({
  open,
  folder,
  onOpenChange,
  onConfirm,
}: VaultFolderDeleteDialogProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPending(false);
      setError(null);
    }
  }, [open, folder]);

  async function handleConfirm() {
    if (!folder) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      await onConfirm(folder);
      onOpenChange(false);
    } catch (deleteError) {
      setError(errorMessage(deleteError));
    } finally {
      setPending(false);
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(nextOpen) => !pending && onOpenChange(nextOpen)}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete Folder?</AlertDialogTitle>
          <AlertDialogDescription>
            {folder
              ? `\u201c${folder.name}\u201d and any subfolders will be deleted. Files in this folder and its subfolders will stay under All Files, not be deleted.`
              : 'This folder and its subfolders will be deleted. Files inside will stay under All Files.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>Unable to Delete Folder</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={pending}
            onClick={() => {
              void handleConfirm();
            }}
          >
            {pending ? 'Deleting…' : 'Delete Folder'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

interface VaultBulkDeleteDialogProps {
  open: boolean;
  count: number;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => Promise<void>;
}

export function VaultBulkDeleteDialog({
  open,
  count,
  onOpenChange,
  onConfirm,
}: VaultBulkDeleteDialogProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPending(false);
      setError(null);
    }
  }, [open]);

  async function handleConfirm() {
    if (pending) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch (deleteError) {
      setError(errorMessage(deleteError));
    } finally {
      setPending(false);
    }
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(nextOpen) => !pending && onOpenChange(nextOpen)}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete Selected Files?</AlertDialogTitle>
          <AlertDialogDescription>
            {count} {count === 1 ? 'file' : 'files'} will be permanently deleted
            from Vault and disk. This action cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>Unable to Delete Files</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={pending}
            onClick={() => {
              void handleConfirm();
            }}
          >
            {pending ? 'Deleting…' : 'Delete Selected'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const UNFILED_VALUE = '__unfiled__';

interface VaultBulkMoveDialogProps {
  open: boolean;
  count: number;
  folders: VaultFolder[];
  onOpenChange: (open: boolean) => void;
  onConfirm: (folderId: string | null) => Promise<void>;
}

export function VaultBulkMoveDialog({
  open,
  count,
  folders,
  onOpenChange,
  onConfirm,
}: VaultBulkMoveDialogProps) {
  const [folderValue, setFolderValue] = useState(UNFILED_VALUE);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setFolderValue(UNFILED_VALUE);
      setPending(false);
      setError(null);
    }
  }, [open]);

  const folderItems = [
    { value: UNFILED_VALUE, label: 'All Files (No Folder)' },
    ...folderOptions(folders),
  ];

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      await onConfirm(folderValue === UNFILED_VALUE ? null : folderValue);
      onOpenChange(false);
    } catch (moveError) {
      setError(errorMessage(moveError));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => !pending && onOpenChange(nextOpen)}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">Move Files</DialogTitle>
          <DialogDescription>
            Move {count} selected {count === 1 ? 'file' : 'files'} to a folder.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <FieldGroup className="gap-4">
            <Field>
              <FieldLabel htmlFor="vault-bulk-folder">Destination Folder</FieldLabel>
              <Select
                items={folderItems}
                value={folderValue}
                onValueChange={(value) => {
                  if (typeof value === 'string') {
                    setFolderValue(value);
                    setError(null);
                  }
                }}
              >
                <SelectTrigger
                  id="vault-bulk-folder"
                  aria-label="Destination Folder"
                  title="Choose the destination folder"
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
              <FieldDescription>
                Choose All Files (No Folder) to remove the selected files from
                any folder.
              </FieldDescription>
            </Field>
            {error && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertTitle>Unable to Move Files</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
          </FieldGroup>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              title="Cancel moving files"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending} title="Move selected files">
              {pending ? 'Moving…' : 'Move Files'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface VaultBulkTagDialogProps {
  open: boolean;
  count: number;
  suggestions: string[];
  onOpenChange: (open: boolean) => void;
  onConfirm: (tags: string[]) => Promise<void>;
}

export function VaultBulkTagDialog({
  open,
  count,
  suggestions,
  onOpenChange,
  onConfirm,
}: VaultBulkTagDialogProps) {
  const [tags, setTags] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTags([]);
      setPending(false);
      setError(null);
    }
  }, [open]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) {
      return;
    }
    if (tags.length === 0) {
      setError('Add at least one tag.');
      return;
    }
    setPending(true);
    setError(null);
    try {
      await onConfirm(tags);
      onOpenChange(false);
    } catch (tagError) {
      setError(errorMessage(tagError));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => !pending && onOpenChange(nextOpen)}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">Add Tags</DialogTitle>
          <DialogDescription>
            Add these tags to {count} selected{' '}
            {count === 1 ? 'file' : 'files'}. Existing tags on the files are
            kept.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <FieldGroup className="gap-4">
            <Field>
              <FieldLabel htmlFor="vault-bulk-tags">Tags to Add</FieldLabel>
              <VaultTagEditor
                key={open ? 'open' : 'closed'}
                id="vault-bulk-tags"
                tags={tags}
                onChange={(nextTags) => {
                  setTags(nextTags);
                  setError(null);
                }}
                suggestions={suggestions}
                disabled={pending}
              />
            </Field>
            {error && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertTitle>Unable to Add Tags</AlertTitle>
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
          </FieldGroup>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              title="Cancel adding tags"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={pending || tags.length === 0}
              title="Add tags to selected files"
            >
              {pending ? 'Adding…' : 'Add Tags'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

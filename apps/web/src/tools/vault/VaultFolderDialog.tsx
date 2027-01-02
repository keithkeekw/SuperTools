import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type { VaultFolder } from '@supertools/shared';
import { WarningCircle } from '@phosphor-icons/react'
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
import {
  collectDescendantFolderIds,
  errorMessage,
  folderOptions,
} from './vault-utils';

export interface VaultFolderFormValues {
  name: string;
  parentId: string | null;
}

interface VaultFolderDialogProps {
  open: boolean;
  folder: VaultFolder | null;
  defaultParentId: string | null;
  folders: VaultFolder[];
  onOpenChange: (open: boolean) => void;
  onSubmit: (
    values: VaultFolderFormValues,
    folder: VaultFolder | null,
  ) => Promise<void>;
}

const ROOT_VALUE = '__root__';

export function VaultFolderDialog({
  open,
  folder,
  defaultParentId,
  folders,
  onOpenChange,
  onSubmit,
}: VaultFolderDialogProps) {
  const [name, setName] = useState('');
  const [parentValue, setParentValue] = useState(ROOT_VALUE);
  const [nameError, setNameError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    setName(folder?.name ?? '');
    const initialParent =
      folder !== null ? folder.parentId : defaultParentId;
    setParentValue(initialParent ?? ROOT_VALUE);
    setNameError(null);
    setFormError(null);
    setSaving(false);
  }, [open, folder, defaultParentId]);

  const parentItems = useMemo(() => {
    const excluded =
      folder !== null
        ? collectDescendantFolderIds(folders, folder.id)
        : new Set<string>();
    return [
      { value: ROOT_VALUE, label: 'Top Level (No Parent)' },
      ...folderOptions(folders, { excludeIds: excluded }),
    ];
  }, [folders, folder]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setNameError('Enter a folder name.');
      return;
    }
    if (trimmed.length > 100) {
      setNameError('Folder name must be 100 characters or fewer.');
      return;
    }
    setNameError(null);
    setFormError(null);
    setSaving(true);
    try {
      await onSubmit(
        {
          name: trimmed,
          parentId: parentValue === ROOT_VALUE ? null : parentValue,
        },
        folder,
      );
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
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">
            {folder ? 'Edit Folder' : 'New Folder'}
          </DialogTitle>
          <DialogDescription>
            {folder
              ? 'Rename this folder or move it to another folder.'
              : 'Create a folder to organize your Vault files. Folders can be nested.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <FieldGroup className="gap-4">
            <Field data-invalid={nameError ? true : undefined}>
              <FieldLabel htmlFor="vault-folder-name">
                Folder Name
                <span aria-hidden="true" className="text-destructive">
                  *
                </span>
                <span className="sr-only"> (Required)</span>
              </FieldLabel>
              <Input
                id="vault-folder-name"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setNameError(null);
                  setFormError(null);
                }}
                maxLength={100}
                placeholder="Enter a folder name"
                className="h-10"
                autoComplete="off"
                aria-invalid={nameError ? true : undefined}
              />
              {nameError && <FieldError>{nameError}</FieldError>}
            </Field>

            <Field>
              <FieldLabel htmlFor="vault-folder-parent">Parent Folder</FieldLabel>
              <Select
                items={parentItems}
                value={parentValue}
                onValueChange={(value) => {
                  if (typeof value === 'string') {
                    setParentValue(value);
                    setFormError(null);
                  }
                }}
              >
                <SelectTrigger
                  id="vault-folder-parent"
                  aria-label="Parent Folder"
                  title="Choose where this folder lives"
                  className="h-10 w-full"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {parentItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldDescription>
                Choose Top Level for a root folder, or select a parent folder.
              </FieldDescription>
            </Field>

            {formError && (
              <Alert variant="destructive">
                <WarningCircle />
                <AlertTitle>Unable to Save Folder</AlertTitle>
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            )}
          </FieldGroup>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={saving}
              title="Cancel and close"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={saving}
              title={folder ? 'Save folder changes' : 'Create folder'}
            >
              {saving ? 'Saving…' : folder ? 'Save Changes' : 'Create Folder'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

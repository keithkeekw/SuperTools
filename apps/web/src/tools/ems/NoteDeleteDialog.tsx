import { useEffect, useState } from 'react';
import type { EmsNote } from '@supertools/shared';
import { WarningCircle } from '@phosphor-icons/react'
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
import { formatIsoDate } from './ems-note-utils';
import { errorMessage } from './ems-utils';

interface NoteDeleteDialogProps {
  open: boolean;
  note: EmsNote | null;
  onOpenChange: (open: boolean) => void;
  onConfirm: (note: EmsNote) => Promise<void>;
}

export function NoteDeleteDialog({
  open,
  note,
  onOpenChange,
  onConfirm,
}: NoteDeleteDialogProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPending(false);
      setError(null);
    }
  }, [open, note]);

  async function handleConfirm() {
    if (!note) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      await onConfirm(note);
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
          <AlertDialogTitle>Delete Note?</AlertDialogTitle>
          <AlertDialogDescription>
            {note
              ? `The ${note.noteTypeName} note from ${formatIsoDate(note.noteDate)} will be permanently deleted along with its attachments and search embeddings. This action cannot be undone.`
              : 'This note will be permanently deleted. This action cannot be undone.'}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {error && (
          <Alert variant="destructive">
            <WarningCircle />
            <AlertTitle>Unable to Delete Note</AlertTitle>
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

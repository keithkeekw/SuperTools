import { useEffect, useState } from 'react';
import type { Bookmark } from '@supertools/shared';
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
import { errorMessage } from './bookmark-utils';

interface BookmarkDeleteDialogProps {
  open: boolean;
  bookmark: Bookmark | null;
  onOpenChange: (open: boolean) => void;
  onConfirm: (bookmark: Bookmark) => Promise<void>;
}

export function BookmarkDeleteDialog({
  open,
  bookmark,
  onOpenChange,
  onConfirm,
}: BookmarkDeleteDialogProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPending(false);
      setError(null);
    }
  }, [open, bookmark]);

  async function handleConfirm() {
    if (!bookmark) {
      return;
    }
    setPending(true);
    setError(null);
    try {
      await onConfirm(bookmark);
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
          <AlertDialogTitle>Delete Bookmark?</AlertDialogTitle>
          <AlertDialogDescription>
            {bookmark
              ? `\u201c${bookmark.title}\u201d will be permanently deleted. This action cannot be undone.`
              : 'This bookmark will be permanently deleted.'}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {error && (
          <Alert variant="destructive">
            <WarningCircle />
            <AlertTitle>Unable to Delete Bookmark</AlertTitle>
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

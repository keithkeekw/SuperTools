import { useEffect, useMemo, useState } from 'react';
import type { Note } from '@supertools/shared';
import {
  CircleAlertIcon,
  NotebookPenIcon,
  PinIcon,
  SearchIcon,
} from 'lucide-react';
import { getNotes } from '@/api';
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

export function NotesPickerDialog({
  open,
  busy,
  onOpenChange,
  onSelect,
}: {
  open: boolean;
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onSelect: (note: Note) => void;
}) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setStatus('loading');
    setError(null);
    setSearch('');
    getNotes().then(
      (result) => {
        if (cancelled) return;
        setNotes(result);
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

  const visibleNotes = useMemo(() => {
    const query = search.trim().toLowerCase();
    return [...notes]
      .filter((note) => {
        if (!query) return true;
        return [note.title, note.content, ...note.tags]
          .join('\n')
          .toLowerCase()
          .includes(query);
      })
      .sort((left, right) => {
        if (left.pinned !== right.pinned) return left.pinned ? -1 : 1;
        const updated = right.updatedAt.localeCompare(left.updatedAt);
        if (updated !== 0) return updated;
        return left.title.localeCompare(right.title, undefined, {
          sensitivity: 'base',
        });
      });
  }, [notes, search]);

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">
            Include Note from Notes
          </DialogTitle>
          <DialogDescription>
            Choose a note from the Notes tool to include as chat context. Its
            content will be sent to the AI model and cited as a Source.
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
            placeholder="Search notes by title, content, or tag..."
            className="h-9 pl-8"
            aria-label="Search Notes"
            title="Search Notes"
          />
        </div>

        {status === 'loading' ? (
          <div role="status" className="flex flex-col gap-2">
            <span className="sr-only">Loading Notes…</span>
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : status === 'error' ? (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>Unable to Load Notes</AlertTitle>
            <AlertDescription>{error ?? 'Unable to load Notes.'}</AlertDescription>
          </Alert>
        ) : visibleNotes.length === 0 ? (
          <p className="m-0 rounded-lg border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">
            {notes.length === 0
              ? 'No notes yet. Create a note in Notes first.'
              : 'No notes match your search.'}
          </p>
        ) : (
          <div className="flex max-h-80 flex-col gap-1.5 overflow-y-auto pr-1">
            {visibleNotes.map((note) => (
              <button
                key={note.id}
                type="button"
                disabled={busy}
                onClick={() => onSelect(note)}
                title={`Include note ${note.title || 'Untitled Note'}`}
                className="flex w-full items-start gap-2 rounded-lg border border-border bg-background px-3 py-2 text-left transition-colors hover:border-primary/30 hover:bg-muted/50 disabled:pointer-events-none disabled:opacity-50"
              >
                {note.pinned ? (
                  <PinIcon
                    className="mt-0.5 size-4 shrink-0 fill-current text-primary"
                    aria-hidden="true"
                  />
                ) : (
                  <NotebookPenIcon
                    className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                    aria-hidden="true"
                  />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">
                    {note.title || 'Untitled Note'}
                  </span>
                  <span className="line-clamp-2 text-xs text-muted-foreground">
                    {note.content.replace(/\s+/g, ' ').trim() || 'Empty note'}
                  </span>
                  {note.tags.length > 0 && (
                    <span className="mt-1 flex flex-wrap gap-1">
                      {note.tags.map((tag) => (
                        <Badge key={tag} variant="secondary" className="h-5">
                          {tag}
                        </Badge>
                      ))}
                    </span>
                  )}
                </span>
              </button>
            ))}
          </div>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            title="Close Notes picker"
            onClick={() => onOpenChange(false)}
          >
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

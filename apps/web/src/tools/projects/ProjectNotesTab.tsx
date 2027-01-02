import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type { ProjectNote } from '@supertools/shared';
import {
  MagnifyingGlass,
  NotePencil,
  PencilSimple,
  Plus,
  Trash,
  WarningCircle,
} from '@phosphor-icons/react';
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
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { NotesWithLinks } from '../todos/TodoNotes';
import {
  createProjectNote,
  deleteProjectNote,
  updateProjectNote,
} from '@/api';
import {
  errorMessage,
  formatProjectDate,
  todayIsoDate,
} from './project-utils';

const MAX_NOTE_LENGTH = 50_000;

export function ProjectNotesTab({
  projectId,
  notes,
  archived,
  onChanged,
}: {
  projectId: string;
  notes: ProjectNote[];
  archived: boolean;
  onChanged: () => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<ProjectNote | null>(null);
  const [date, setDate] = useState('');
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProjectNote | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (!dialogOpen) return;
    setDate(editingNote?.date ?? todayIsoDate());
    setText(editingNote?.text ?? '');
    setFormError(null);
    setSaving(false);
  }, [dialogOpen, editingNote]);

  const filteredNotes = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (query.length === 0) return notes;
    return notes.filter((note) =>
      note.text.toLocaleLowerCase().includes(query),
    );
  }, [notes, search]);

  const canSave = date.length > 0 && text.trim().length > 0 && !saving;

  function openCreate() {
    setEditingNote(null);
    setDialogOpen(true);
  }

  function openEdit(note: ProjectNote) {
    setEditingNote(note);
    setDialogOpen(true);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setFormError(null);
    try {
      if (editingNote) {
        await updateProjectNote(projectId, editingNote.id, {
          text: text.trim(),
        });
      } else {
        await createProjectNote(projectId, {
          date,
          text: text.trim(),
        });
      }
      await onChanged();
      setDialogOpen(false);
    } catch (submitError) {
      setFormError(errorMessage(submitError));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return;
    setDeletePending(true);
    setDeleteError(null);
    try {
      await deleteProjectNote(projectId, deleteTarget.id);
      setDeleteTarget(null);
      await onChanged();
    } catch (deleteFailure) {
      setDeleteError(errorMessage(deleteFailure));
    } finally {
      setDeletePending(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-sm text-muted-foreground">
          {archived
            ? 'Project notes are read-only while this project is archived.'
            : 'Simple dated project notes (plain text).'}
        </p>
        {!archived && (
          <Button type="button" size="sm" onClick={openCreate}>
            <Plus data-icon="inline-start" />
            Add Note
          </Button>
        )}
      </div>

      {notes.length > 0 && (
        <div className="relative max-w-sm">
          <MagnifyingGlass className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search notes…"
            aria-label="Search project notes"
            className="pl-8"
          />
        </div>
      )}

      {notes.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-8 text-center">
          <p className="m-0 mb-3 text-sm text-muted-foreground">
            {archived
              ? 'No notes for this project.'
              : 'No notes yet. Add a dated note to record project updates.'}
          </p>
          {!archived && (
            <Button type="button" size="sm" onClick={openCreate}>
              <Plus data-icon="inline-start" />
              Add Note
            </Button>
          )}
        </div>
      ) : filteredNotes.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-6 text-center">
          <p className="m-0 text-sm text-muted-foreground">
            No notes match your search.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          {filteredNotes.map((note) => (
            <article
              key={note.id}
              className="rounded-lg border border-border bg-card p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <NotePencil className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="text-sm font-semibold">
                    {formatProjectDate(note.date)}
                  </span>
                </div>
                {!archived && (
                  <div className="flex shrink-0 gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Edit note from ${formatProjectDate(note.date)}`}
                      title="Edit note"
                      onClick={() => openEdit(note)}
                    >
                      <PencilSimple />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Delete note from ${formatProjectDate(note.date)}`}
                      title="Delete note"
                      className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      onClick={() => {
                        setDeleteError(null);
                        setDeleteTarget(note);
                      }}
                    >
                      <Trash />
                    </Button>
                  </div>
                )}
              </div>
              <p className="m-0 mt-1.5 whitespace-pre-wrap text-sm text-muted-foreground">
                <NotesWithLinks text={note.text} />
              </p>
            </article>
          ))}
        </div>
      )}

      <Dialog
        open={dialogOpen}
        onOpenChange={(next) => !saving && setDialogOpen(next)}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold">
              {editingNote ? 'Edit Note' : 'Add Note'}
            </DialogTitle>
            <DialogDescription>
              Record a simple plain-text project note with a date.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={handleSubmit}
            noValidate
            className="flex flex-col gap-4"
          >
            <FieldGroup className="gap-4">
              <Field>
                <FieldLabel htmlFor="project-note-date">Date</FieldLabel>
                <Input
                  id="project-note-date"
                  type="date"
                  value={date}
                  max={todayIsoDate()}
                  disabled={editingNote !== null}
                  onChange={(event) => {
                    setDate(event.target.value);
                    setFormError(null);
                  }}
                />
                {editingNote && (
                  <FieldDescription>
                    The note date is locked after creation.
                  </FieldDescription>
                )}
              </Field>
              <Field>
                <FieldLabel htmlFor="project-note-text">Notes</FieldLabel>
                <Textarea
                  id="project-note-text"
                  value={text}
                  onChange={(event) => {
                    setText(event.target.value);
                    setFormError(null);
                  }}
                  rows={8}
                  className="min-h-44"
                  maxLength={MAX_NOTE_LENGTH}
                  placeholder="Write a simple note…"
                />
              </Field>
            </FieldGroup>
            {formError && (
              <Alert variant="destructive">
                <WarningCircle />
                <AlertTitle>Unable to Save Note</AlertTitle>
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={saving}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={!canSave}>
                {saving ? 'Saving…' : editingNote ? 'Save Changes' : 'Add Note'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deletePending) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Note?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget
                ? `The note from ${formatProjectDate(deleteTarget.date)} will be permanently deleted.`
                : 'This note will be permanently deleted.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteError && (
            <Alert variant="destructive">
              <WarningCircle />
              <AlertTitle>Unable to Delete Note</AlertTitle>
              <AlertDescription>{deleteError}</AlertDescription>
            </Alert>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletePending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deletePending}
              onClick={(event) => {
                event.preventDefault();
                void handleDelete();
              }}
            >
              {deletePending ? 'Deleting…' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

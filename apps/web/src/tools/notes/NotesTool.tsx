import { useMemo, useState } from 'react';
import type { Note, NoteExportFormat } from '@supertools/shared';
import {
  CircleAlertIcon,
  DownloadIcon,
  NotebookPenIcon,
  PlusIcon,
} from 'lucide-react';
import { exportNote } from '@/api';
import { cn } from '@/lib/utils';
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Skeleton } from '@/components/ui/skeleton';
import { NoteDeleteDialog } from './NoteDeleteDialog';
import { NoteEditor } from './NoteEditor';
import { NoteExportDialog } from './NoteExportDialog';
import { NoteList } from './NoteList';
import { downloadNoteFile } from './note-export';
import { displayNoteTitle, errorMessage, filterNotes } from './note-utils';
import { useNotes, type NoteViewMode } from './useNotes';

export default function NotesTool() {
  const {
    notes,
    status,
    error,
    reload,
    selectedId,
    draft,
    saveState,
    saveError,
    lastSavedAt,
    actionError,
    clearActionError,
    selectNote,
    createNewNote,
    updateDraft,
    flushSave,
    retrySave,
    removeNote,
    togglePin,
  } = useNotes();

  const [search, setSearch] = useState('');
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [mode, setMode] = useState<NoteViewMode>('edit');
  const [mobilePane, setMobilePane] = useState<'list' | 'editor'>('list');
  const [deleteTarget, setDeleteTarget] = useState<Note | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [focusTitleId, setFocusTitleId] = useState<string | null>(null);

  const selectedNote = useMemo(
    () => notes.find((note) => note.id === selectedId) ?? null,
    [notes, selectedId],
  );

  const filteredNotes = useMemo(
    () => filterNotes(notes, search, activeTag),
    [notes, search, activeTag],
  );

  const hasActiveFilters = search.trim().length > 0 || activeTag !== null;

  function clearFilters() {
    setSearch('');
    setActiveTag(null);
  }

  async function handleSelect(id: string) {
    const ok = await selectNote(id);
    if (ok) {
      setFocusTitleId(null);
      setMobilePane('editor');
    }
  }

  async function handleNewNote() {
    const id = await createNewNote();
    if (id) {
      setSearch('');
      setActiveTag(null);
      setFocusTitleId(id);
      setMode('edit');
      setMobilePane('editor');
    }
  }

  function handleTagClick(tag: string) {
    setActiveTag((current) =>
      current?.toLocaleLowerCase() === tag.toLocaleLowerCase() ? null : tag,
    );
  }

  function handleModeChange(next: NoteViewMode) {
    setMode(next);
    if (next === 'preview') {
      void flushSave();
    }
  }

  async function handleBack() {
    const ok = await flushSave();
    if (ok) {
      setMobilePane('list');
    }
  }

  async function handleExport(format: NoteExportFormat): Promise<string | null> {
    const target = selectedNote;
    if (!target) {
      return 'Select a note to export.';
    }
    const saved = await flushSave();
    if (!saved) {
      return saveError ?? 'Unable to save the note before exporting.';
    }
    try {
      const { blob, fileName } = await exportNote(target.id, { format });
      downloadNoteFile(blob, fileName);
      return null;
    } catch (exportError) {
      return errorMessage(exportError);
    }
  }

  async function handleDeleteConfirm(note: Note) {
    const wasSelected = selectedId === note.id;
    const nextId = wasSelected
      ? (filteredNotes.find((item) => item.id !== note.id)?.id ?? null)
      : null;

    await removeNote(note.id, nextId);

    if (wasSelected && nextId === null) {
      setMobilePane('list');
      setMode('edit');
      setFocusTitleId(null);
    }
  }

  return (
    <section>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="m-0 text-2xl font-bold tracking-tight md:text-3xl">
            Notes
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Write and organize notes in Markdown.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setExportOpen(true)}
            disabled={!selectedNote || !draft}
            title="Export selected note"
          >
            <DownloadIcon data-icon="inline-start" />
            Export
          </Button>
          <Button
            type="button"
            onClick={() => {
              void handleNewNote();
            }}
            disabled={status === 'loading'}
            title="Create a new note"
          >
            <PlusIcon data-icon="inline-start" />
            New Note
          </Button>
        </div>
      </header>

      {status === 'loading' ? (
        <div
          role="status"
          className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]"
        >
          <span className="sr-only">Loading Notes…</span>
          <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3">
            <Skeleton className="h-9 w-full" />
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="flex flex-col gap-1.5 rounded-xl p-2">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-20" />
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
            <Skeleton className="h-10 w-2/3" />
            <Skeleton className="h-9 w-48" />
            <Skeleton className="min-h-64 flex-1" />
          </div>
        </div>
      ) : status === 'error' ? (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>Unable to Load Notes</AlertTitle>
          <AlertDescription>{error ?? 'Unable to load notes.'}</AlertDescription>
          <AlertAction>
            <Button variant="outline" size="sm" onClick={reload}>
              Retry
            </Button>
          </AlertAction>
        </Alert>
      ) : (
        <>
          {actionError && (
            <Alert variant="destructive" className="mb-4">
              <CircleAlertIcon />
              <AlertTitle>Unable to Update Notes</AlertTitle>
              <AlertDescription>{actionError}</AlertDescription>
              <AlertAction>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={clearActionError}
                >
                  Dismiss
                </Button>
              </AlertAction>
            </Alert>
          )}

          <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
            <div
              className={cn(
                'min-w-0',
                mobilePane === 'editor' ? 'hidden lg:block' : 'block',
              )}
            >
              <NoteList
                filteredNotes={filteredNotes}
                hasAnyNotes={notes.length > 0}
                selectedId={selectedId}
                search={search}
                onSearchChange={setSearch}
                activeTag={activeTag}
                onTagClick={handleTagClick}
                onClearTag={() => setActiveTag(null)}
                onSelect={(id) => {
                  void handleSelect(id);
                }}
                onTogglePin={(id) => {
                  void togglePin(id);
                }}
                onDelete={setDeleteTarget}
                onNewNote={() => {
                  void handleNewNote();
                }}
                onClearFilters={clearFilters}
                hasActiveFilters={hasActiveFilters}
              />
            </div>

            <div
              className={cn(
                'min-w-0',
                mobilePane === 'list' ? 'hidden lg:block' : 'block',
              )}
            >
              {selectedNote && draft ? (
                <div className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-white bg-white dark:border-border dark:bg-card lg:h-[calc(100svh-13.5rem)] lg:min-h-[480px]">
                  <NoteEditor
                    key={selectedNote.id}
                    draft={draft}
                    mode={mode}
                    onModeChange={handleModeChange}
                    onDraftChange={updateDraft}
                    saveState={saveState}
                    saveError={saveError}
                    lastSavedAt={lastSavedAt}
                    onRetrySave={() => {
                      void retrySave();
                    }}
                    onFlush={() => {
                      void flushSave();
                    }}
                    pinned={selectedNote.pinned}
                    onTogglePin={() => {
                      void togglePin(selectedNote.id);
                    }}
                    onDelete={() => setDeleteTarget(selectedNote)}
                    onBack={() => {
                      void handleBack();
                    }}
                    autoFocusTitle={focusTitleId === selectedNote.id}
                  />
                </div>
              ) : (
                <div className="flex min-h-[420px] items-center justify-center rounded-2xl border border-white bg-white p-6 dark:border-border dark:bg-card lg:h-[calc(100svh-13.5rem)] lg:min-h-[480px]">
                  <Empty className="border-0">
                    <EmptyHeader>
                      <EmptyMedia variant="icon">
                        <NotebookPenIcon aria-hidden="true" />
                      </EmptyMedia>
                      <EmptyTitle>
                        {notes.length === 0 ? 'No Notes Yet' : 'No Note Selected'}
                      </EmptyTitle>
                      <EmptyDescription>
                        {notes.length === 0
                          ? 'Create your first note to get started.'
                          : 'Select a note from the list or create a new one.'}
                      </EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => {
                          void handleNewNote();
                        }}
                      >
                        <PlusIcon data-icon="inline-start" />
                        New Note
                      </Button>
                    </EmptyContent>
                  </Empty>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      <NoteExportDialog
        open={exportOpen}
        noteTitle={displayNoteTitle(draft?.title ?? selectedNote?.title ?? '')}
        onOpenChange={setExportOpen}
        onExport={handleExport}
      />

      <NoteDeleteDialog
        open={deleteTarget !== null}
        note={deleteTarget}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
          }
        }}
        onConfirm={handleDeleteConfirm}
      />
    </section>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Note } from '@supertools/shared';
import {
  createNote as createNoteRequest,
  deleteNote as deleteNoteRequest,
  getNotes,
  updateNote as updateNoteRequest,
} from '@/api';
import { errorMessage, sortNotes } from './note-utils';

export type NotesLoadStatus = 'loading' | 'ready' | 'error';
export type NoteSaveState = 'saved' | 'saving' | 'error';
export type NoteViewMode = 'edit' | 'preview';

export interface NoteDraft {
  title: string;
  content: string;
  tags: string[];
}

const AUTOSAVE_DELAY_MS = 700;

function toDraft(note: Note): NoteDraft {
  return {
    title: note.title,
    content: note.content,
    tags: [...note.tags],
  };
}

export function useNotes() {
  const [notes, setNotes] = useState<Note[]>([]);
  const [status, setStatus] = useState<NotesLoadStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<NoteDraft | null>(null);
  const [saveState, setSaveState] = useState<NoteSaveState>('saved');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const notesRef = useRef<Note[]>([]);
  const selectedIdRef = useRef<string | null>(null);
  const draftRef = useRef<NoteDraft | null>(null);
  const dirtyRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef<Promise<boolean> | null>(null);

  const replaceNotes = useCallback((next: Note[]) => {
    notesRef.current = next;
    setNotes(next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);

    getNotes().then(
      (list) => {
        if (cancelled) {
          return;
        }
        const sorted = sortNotes(list);
        replaceNotes(sorted);
        setStatus('ready');

        const first = sorted[0] ?? null;
        selectedIdRef.current = first?.id ?? null;
        setSelectedId(first?.id ?? null);
        dirtyRef.current = false;
        setSaveError(null);
        setActionError(null);

        if (first) {
          const nextDraft = toDraft(first);
          draftRef.current = nextDraft;
          setDraft(nextDraft);
          setSaveState('saved');
          setLastSavedAt(first.updatedAt);
        } else {
          draftRef.current = null;
          setDraft(null);
          setSaveState('saved');
          setLastSavedAt(null);
        }
      },
      (requestError: unknown) => {
        if (cancelled) {
          return;
        }
        setStatus('error');
        setError(errorMessage(requestError));
      },
    );

    return () => {
      cancelled = true;
    };
  }, [reloadToken, replaceNotes]);

  const saveLoop = useCallback(async (): Promise<boolean> => {
    if (inFlightRef.current) {
      return inFlightRef.current;
    }

    const run = (async (): Promise<boolean> => {
      let ok = true;

      while (dirtyRef.current && selectedIdRef.current && draftRef.current) {
        const id = selectedIdRef.current;
        const snapshot: NoteDraft = {
          title: draftRef.current.title,
          content: draftRef.current.content,
          tags: [...draftRef.current.tags],
        };
        dirtyRef.current = false;
        setSaveState('saving');
        setSaveError(null);

        try {
          const updated = await updateNoteRequest(id, snapshot);
          const current = notesRef.current.find((note) => note.id === id);
          const merged: Note = {
            ...updated,
            pinned: current?.pinned ?? updated.pinned,
          };
          replaceNotes(
            sortNotes(
              notesRef.current.map((note) => (note.id === id ? merged : note)),
            ),
          );

          if (selectedIdRef.current === id) {
            setLastSavedAt(updated.updatedAt);
            if (!dirtyRef.current) {
              setSaveState('saved');
            }
          }
        } catch (saveFailure) {
          if (selectedIdRef.current === id) {
            dirtyRef.current = true;
            setSaveState('error');
            setSaveError(errorMessage(saveFailure));
          }
          ok = false;
          break;
        }
      }

      return ok;
    })();

    const tracked = run.then(
      (result) => {
        inFlightRef.current = null;
        return result;
      },
      (failure: unknown) => {
        inFlightRef.current = null;
        throw failure;
      },
    );
    inFlightRef.current = tracked;
    return tracked;
  }, [replaceNotes]);

  const flushSave = useCallback(async (): Promise<boolean> => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    return saveLoop();
  }, [saveLoop]);

  const retrySave = useCallback(async (): Promise<boolean> => {
    return flushSave();
  }, [flushSave]);

  const updateDraft = useCallback(
    (partial: Partial<NoteDraft>) => {
      const current = draftRef.current;
      if (!current || !selectedIdRef.current) {
        return;
      }
      const next: NoteDraft = { ...current, ...partial };
      draftRef.current = next;
      setDraft(next);
      dirtyRef.current = true;
      setSaveState('saving');
      setSaveError(null);

      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        void saveLoop();
      }, AUTOSAVE_DELAY_MS);
    },
    [saveLoop],
  );

  const selectNote = useCallback(
    async (id: string): Promise<boolean> => {
      if (selectedIdRef.current === id) {
        return true;
      }
      const saved = await flushSave();
      if (!saved) {
        return false;
      }
      const note = notesRef.current.find((item) => item.id === id);
      if (!note) {
        return false;
      }

      selectedIdRef.current = id;
      setSelectedId(id);
      const nextDraft = toDraft(note);
      draftRef.current = nextDraft;
      setDraft(nextDraft);
      dirtyRef.current = false;
      setSaveState('saved');
      setSaveError(null);
      setLastSavedAt(note.updatedAt);
      return true;
    },
    [flushSave],
  );

  const createNewNote = useCallback(async (): Promise<string | null> => {
    const saved = await flushSave();
    if (!saved) {
      return null;
    }

    try {
      const created = await createNoteRequest({});
      replaceNotes(sortNotes([...notesRef.current, created]));
      selectedIdRef.current = created.id;
      setSelectedId(created.id);
      const nextDraft = toDraft(created);
      draftRef.current = nextDraft;
      setDraft(nextDraft);
      dirtyRef.current = false;
      setSaveState('saved');
      setSaveError(null);
      setLastSavedAt(created.updatedAt);
      setActionError(null);
      return created.id;
    } catch (createError) {
      setActionError(errorMessage(createError));
      return null;
    }
  }, [flushSave, replaceNotes]);

  const removeNote = useCallback(
    async (id: string, nextId: string | null): Promise<void> => {
      const isActive = selectedIdRef.current === id;

      if (isActive) {
        if (timerRef.current) {
          clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        dirtyRef.current = false;
        if (inFlightRef.current) {
          try {
            await inFlightRef.current;
          } catch {
            // Ignore a failed in-flight save; the note is being deleted.
          }
        }
      }

      await deleteNoteRequest(id);
      replaceNotes(notesRef.current.filter((note) => note.id !== id));

      if (isActive) {
        const next = nextId
          ? notesRef.current.find((note) => note.id === nextId) ?? null
          : null;
        selectedIdRef.current = next?.id ?? null;
        setSelectedId(next?.id ?? null);
        setSaveError(null);

        if (next) {
          const nextDraft = toDraft(next);
          draftRef.current = nextDraft;
          setDraft(nextDraft);
          setSaveState('saved');
          setLastSavedAt(next.updatedAt);
        } else {
          draftRef.current = null;
          setDraft(null);
          setSaveState('saved');
          setLastSavedAt(null);
        }
      }
    },
    [replaceNotes],
  );

  const togglePin = useCallback(
    async (id: string) => {
      const note = notesRef.current.find((item) => item.id === id);
      if (!note) {
        return;
      }
      const previousPinned = note.pinned;
      const nextPinned = !previousPinned;
      setActionError(null);
      replaceNotes(
        sortNotes(
          notesRef.current.map((item) =>
            item.id === id ? { ...item, pinned: nextPinned } : item,
          ),
        ),
      );

      try {
        const updated = await updateNoteRequest(id, { pinned: nextPinned });
        replaceNotes(
          sortNotes(
            notesRef.current.map((item) =>
              item.id === id ? { ...item, pinned: updated.pinned } : item,
            ),
          ),
        );
      } catch (pinError) {
        replaceNotes(
          sortNotes(
            notesRef.current.map((item) =>
              item.id === id ? { ...item, pinned: previousPinned } : item,
            ),
          ),
        );
        setActionError(errorMessage(pinError));
      }
    },
    [replaceNotes],
  );

  const reload = useCallback(() => {
    setReloadToken((value) => value + 1);
  }, []);

  const clearActionError = useCallback(() => {
    setActionError(null);
  }, []);

  useEffect(() => {
    const flush = () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (dirtyRef.current) {
        void saveLoop();
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flush();
      }
    };

    window.addEventListener('blur', flush);
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('blur', flush);
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', handleVisibility);
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (dirtyRef.current) {
        void saveLoop();
      }
    };
  }, [saveLoop]);

  return {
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
  };
}

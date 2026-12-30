import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  CreateEmsNoteRequest,
  EmsNote,
  EmsNoteType,
  UpdateEmsNoteRequest,
} from '@supertools/shared';
import {
  createEmsEmployeeNote,
  deleteEmsNote,
  getEmsEmployeeNotes,
  getEmsNoteTypes,
  retryEmsNote,
  updateEmsNote,
} from '@/api';
import { errorMessage } from './ems-utils';

export type EmployeeNotesStatus = 'loading' | 'ready' | 'error';

export function useEmployeeNotes(employeeId: string) {
  const [notes, setNotes] = useState<EmsNote[]>([]);
  const [noteTypes, setNoteTypes] = useState<EmsNoteType[]>([]);
  const [status, setStatus] = useState<EmployeeNotesStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    Promise.all([getEmsEmployeeNotes(employeeId), getEmsNoteTypes()]).then(
      ([noteList, noteTypeList]) => {
        if (cancelled) {
          return;
        }
        setNotes(noteList);
        setNoteTypes(noteTypeList);
        setStatus('ready');
      },
      (loadError: unknown) => {
        if (cancelled) {
          return;
        }
        setStatus('error');
        setError(errorMessage(loadError));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [employeeId, reloadToken]);

  const reload = useCallback(() => {
    setReloadToken((value) => value + 1);
  }, []);

  const refreshNotes = useCallback(async () => {
    const noteList = await getEmsEmployeeNotes(employeeId);
    setNotes(noteList);
  }, [employeeId]);

  const hasPending = useMemo(
    () =>
      notes.some(
        (note) =>
          note.embeddingStatus === 'pending' ||
          note.attachments.some(
            (attachment) =>
              attachment.extractStatus === 'pending' ||
              attachment.embeddingStatus === 'pending',
          ),
      ),
    [notes],
  );

  useEffect(() => {
    if (!hasPending) {
      return;
    }
    let cancelled = false;
    const timer = window.setInterval(() => {
      getEmsEmployeeNotes(employeeId).then(
        (noteList) => {
          if (!cancelled) {
            setNotes(noteList);
          }
        },
        () => undefined,
      );
    }, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [employeeId, hasPending]);

  const createNote = useCallback(
    async (input: CreateEmsNoteRequest) => {
      const created = await createEmsEmployeeNote(employeeId, input);
      await refreshNotes();
      return created;
    },
    [employeeId, refreshNotes],
  );

  const editNote = useCallback(
    async (noteId: string, input: UpdateEmsNoteRequest) => {
      const updated = await updateEmsNote(noteId, input);
      await refreshNotes();
      return updated;
    },
    [refreshNotes],
  );

  const removeNote = useCallback(
    async (noteId: string) => {
      await deleteEmsNote(noteId);
      await refreshNotes();
    },
    [refreshNotes],
  );

  const retryNote = useCallback(
    async (noteId: string) => {
      const updated = await retryEmsNote(noteId);
      setNotes((current) =>
        current.map((note) => (note.id === noteId ? updated : note)),
      );
      return updated;
    },
    [],
  );

  return {
    notes,
    noteTypes,
    status,
    error,
    reload,
    refreshNotes,
    createNote,
    editNote,
    removeNote,
    retryNote,
  };
}

import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type {
  CreateEmsNoteRequest,
  EmsDepartment,
  EmsNote,
  EmsNoteExportFormat,
  EmsNoteSentiment,
  EmsNoteStatus,
  Employee,
  SemanticSearchResult,
  UpdateEmsNoteRequest,
} from '@supertools/shared';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  ArrowLeftIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  DownloadIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  SparklesIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react';
import {
  ApiError,
  archiveEmsEmployee,
  deleteEmsEmployee,
  exportEmsEmployeeNotes,
  getEmsDepartments,
  getEmsEmployee,
  restoreEmsEmployee,
  searchEmsNotes,
  updateEmsEmployee,
} from '@/api';
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  ToggleGroup,
  ToggleGroupItem,
} from '@/components/ui/toggle-group';
import { useRegisterScreenCommands } from '@/commands/command-context';
import { cn } from '@/lib/utils';
import { EmployeeAskDrawer } from './EmployeeAskDrawer';
import { EmployeeDeleteDialog } from './EmployeeDeleteDialog';
import { EmployeeDialog, toEmployeeRequest } from './EmployeeDialog';
import type { EmployeeFormValues } from './EmployeeDialog';
import { NoteCard } from './NoteCard';
import { NoteDeleteDialog } from './NoteDeleteDialog';
import { NoteExportDialog } from './NoteExportDialog';
import { NoteFormDialog } from './NoteFormDialog';
import { downloadEmsNotesArchive } from './ems-note-export';
import {
  NOTE_STATUS_OPTIONS,
  SENTIMENT_OPTIONS,
  noteStatusLabel,
  sentimentLabel,
} from './ems-note-utils';
import {
  employeeStatusBadgeClass,
  errorMessage,
  formatBirthDate,
  formatJoinedDate,
  statusLabel,
} from './ems-utils';
import { useEmployeeNotes } from './useEmployeeNotes';

type LoadStatus = 'loading' | 'ready' | 'not-found' | 'error';
type SearchMode = 'keyword' | 'semantic';
type AttachmentFilter = 'all' | 'with' | 'without';

function formatArchivedTimestamp(value: string | null): string {
  if (!value) {
    return '—';
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${day}/${month}/${date.getFullYear()}`;
}

function DetailField({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="m-0 break-words text-sm font-medium text-foreground">
        {value}
      </dd>
    </div>
  );
}

export default function EmployeeDetailPage() {
  const { employeeId = '' } = useParams<{ employeeId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const rawFromSearch = (location.state as { fromSearch?: unknown } | null)
    ?.fromSearch;
  const storedSearch =
    typeof window !== 'undefined'
      ? window.sessionStorage.getItem('ems:lastListSearch') ?? ''
      : '';
  const candidateSearch =
    typeof rawFromSearch === 'string' && rawFromSearch.startsWith('?')
      ? rawFromSearch
      : storedSearch;
  const fromSearch = candidateSearch.startsWith('?') ? candidateSearch : '';
  const listUrl = `/tools/ems${fromSearch}`;

  const [employee, setEmployee] = useState<Employee | null>(null);
  const [departments, setDepartments] = useState<EmsDepartment[]>([]);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>('loading');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);

  const {
    notes,
    noteTypes,
    status: notesStatus,
    error: notesError,
    reload: reloadNotes,
    createNote,
    editNote,
    removeNote,
    retryNote,
  } = useEmployeeNotes(employeeId);

  const [noteFormOpen, setNoteFormOpen] = useState(false);
  const [editingNote, setEditingNote] = useState<EmsNote | null>(null);
  const [deleteNoteTarget, setDeleteNoteTarget] = useState<EmsNote | null>(null);
  const [exportNotesOpen, setExportNotesOpen] = useState(false);
  const [noteActionError, setNoteActionError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchMode, setSearchMode] = useState<SearchMode>('keyword');
  const [filterType, setFilterType] = useState('all');
  const [filterSentiment, setFilterSentiment] = useState<'all' | EmsNoteSentiment>('all');
  const [filterStatus, setFilterStatus] = useState<'all' | EmsNoteStatus>('all');
  const [filterAttachments, setFilterAttachments] = useState<AttachmentFilter>('all');
  const [filterDateFrom, setFilterDateFrom] = useState('');
  const [filterDateTo, setFilterDateTo] = useState('');
  const [submittedSemanticQuery, setSubmittedSemanticQuery] = useState('');
  const [semanticResults, setSemanticResults] = useState<SemanticSearchResult[]>([]);
  const [semanticLoading, setSemanticLoading] = useState(false);
  const [semanticError, setSemanticError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoadStatus('loading');
    setLoadError(null);
    Promise.all([getEmsEmployee(employeeId), getEmsDepartments()]).then(
      ([employeeRecord, departmentList]) => {
        if (cancelled) {
          return;
        }
        setEmployee(employeeRecord);
        setDepartments(departmentList);
        setLoadStatus('ready');
      },
      (loadFailure: unknown) => {
        if (cancelled) {
          return;
        }
        if (loadFailure instanceof ApiError && loadFailure.status === 404) {
          setLoadStatus('not-found');
          return;
        }
        setLoadStatus('error');
        setLoadError(errorMessage(loadFailure));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [employeeId, reloadToken]);

  useEffect(() => {
    if (filterType !== 'all' && !noteTypes.some((type) => type.id === filterType)) {
      setFilterType('all');
    }
  }, [noteTypes, filterType]);

  const baseFilteredNotes = useMemo(() => {
    const query = searchMode === 'keyword' ? searchQuery.trim().toLowerCase() : '';
    return notes.filter((note) => {
      if (filterType !== 'all' && note.noteTypeId !== filterType) {
        return false;
      }
      if (filterSentiment !== 'all' && note.sentiment !== filterSentiment) {
        return false;
      }
      if (filterStatus !== 'all' && note.status !== filterStatus) {
        return false;
      }
      if (filterAttachments === 'with' && note.attachments.length === 0) {
        return false;
      }
      if (filterAttachments === 'without' && note.attachments.length > 0) {
        return false;
      }
      if (filterDateFrom.length > 0 && note.noteDate < filterDateFrom) {
        return false;
      }
      if (filterDateTo.length > 0 && note.noteDate > filterDateTo) {
        return false;
      }
      if (query.length > 0) {
        const haystack = [
          note.title ?? '',
          note.body,
          note.noteTypeName,
          sentimentLabel(note.sentiment),
          noteStatusLabel(note.status),
          note.noteDate,
          ...note.attachments.map((attachment) => attachment.name),
        ]
          .join('\n')
          .toLowerCase();
        if (!haystack.includes(query)) {
          return false;
        }
      }
      return true;
    });
  }, [
    notes,
    filterType,
    filterSentiment,
    filterStatus,
    filterAttachments,
    filterDateFrom,
    filterDateTo,
    searchMode,
    searchQuery,
  ]);

  useEffect(() => {
    const query = submittedSemanticQuery.trim();
    if (searchMode !== 'semantic' || query.length === 0) {
      setSemanticResults([]);
      setSemanticError(null);
      setSemanticLoading(false);
      return;
    }
    let cancelled = false;
    setSemanticLoading(true);
    setSemanticError(null);
    searchEmsNotes(employeeId, {
      query,
      noteTypeId: filterType === 'all' ? null : filterType,
      sentiment: filterSentiment === 'all' ? null : filterSentiment,
      status: filterStatus === 'all' ? null : filterStatus,
      hasAttachments:
        filterAttachments === 'all' ? null : filterAttachments === 'with',
      dateFrom: filterDateFrom.length > 0 ? filterDateFrom : null,
      dateTo: filterDateTo.length > 0 ? filterDateTo : null,
    }).then(
      (response) => {
        if (cancelled) {
          return;
        }
        setSemanticResults(response.results);
        setSemanticLoading(false);
      },
      (failure: unknown) => {
        if (cancelled) {
          return;
        }
        setSemanticResults([]);
        setSemanticError(errorMessage(failure));
        setSemanticLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [
    employeeId,
    searchMode,
    submittedSemanticQuery,
    filterType,
    filterSentiment,
    filterStatus,
    filterAttachments,
    filterDateFrom,
    filterDateTo,
  ]);

  const noteById = useMemo(
    () => new Map(notes.map((note) => [note.id, note])),
    [notes],
  );

  const semanticActive =
    searchMode === 'semantic' && submittedSemanticQuery.trim().length > 0;

  const displayedNotes = useMemo(() => {
    if (semanticActive) {
      return semanticResults
        .map((result) => {
          const note = noteById.get(result.noteId);
          return note ? { note, score: result.score } : null;
        })
        .filter((item): item is { note: EmsNote; score: number } => item !== null);
    }
    return baseFilteredNotes.map((note) => ({ note, score: undefined }));
  }, [semanticActive, semanticResults, noteById, baseFilteredNotes]);

  const filtersActive =
    searchQuery.trim().length > 0 ||
    filterType !== 'all' ||
    filterSentiment !== 'all' ||
    filterStatus !== 'all' ||
    filterAttachments !== 'all' ||
    filterDateFrom.length > 0 ||
    filterDateTo.length > 0 ||
    submittedSemanticQuery.trim().length > 0;

  function goBack() {
    navigate(listUrl);
  }

  function clearNotesFilters() {
    setSearchQuery('');
    setSubmittedSemanticQuery('');
    setFilterType('all');
    setFilterSentiment('all');
    setFilterStatus('all');
    setFilterAttachments('all');
    setFilterDateFrom('');
    setFilterDateTo('');
    setSemanticError(null);
    setSemanticResults([]);
  }

  async function handleEditEmployee(
    values: EmployeeFormValues,
    target: Employee | null,
  ) {
    if (!target) {
      return;
    }
    const updated = await updateEmsEmployee(
      target.id,
      toEmployeeRequest(values),
    );
    setEmployee(updated);
    setNotice('Employee details updated.');
  }

  async function handleArchive() {
    if (!employee) {
      return;
    }
    setActionError(null);
    setNotice(null);
    try {
      const updated = await archiveEmsEmployee(employee.id);
      setEmployee(updated);
      setNotice('Employee archived. Existing notes are kept.');
    } catch (archiveError) {
      setActionError(errorMessage(archiveError));
    }
  }

  async function handleRestore() {
    if (!employee) {
      return;
    }
    setActionError(null);
    setNotice(null);
    try {
      const updated = await restoreEmsEmployee(employee.id);
      setEmployee(updated);
      setNotice('Employee restored.');
    } catch (restoreError) {
      setActionError(errorMessage(restoreError));
    }
  }

  async function handleNoteSubmit(
    input: CreateEmsNoteRequest | UpdateEmsNoteRequest,
    target: EmsNote | null,
  ) {
    setNoteActionError(null);
    const saved = target
      ? await editNote(target.id, input as UpdateEmsNoteRequest)
      : await createNote(input as CreateEmsNoteRequest);
    setSubmittedSemanticQuery('');
    return saved;
  }

  async function handleRetryNote(note: EmsNote) {
    setNoteActionError(null);
    try {
      await retryNote(note.id);
    } catch (retryError) {
      setNoteActionError(errorMessage(retryError));
    }
  }

  async function handleExportNotes(
    format: EmsNoteExportFormat,
  ): Promise<string | null> {
    try {
      const { blob, fileName } = await exportEmsEmployeeNotes(employeeId, {
        format,
        noteIds: displayedNotes.map(({ note }) => note.id),
      });
      downloadEmsNotesArchive(blob, fileName);
      return null;
    } catch (exportError) {
      return errorMessage(exportError);
    }
  }

  function handleSearchSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (searchMode === 'semantic') {
      setSubmittedSemanticQuery(searchQuery);
    }
  }

  function handleSearchModeChange(next: SearchMode) {
    setSearchMode(next);
    if (next === 'semantic') {
      setSubmittedSemanticQuery(searchQuery.trim());
    } else {
      setSubmittedSemanticQuery('');
      setSemanticError(null);
      setSemanticResults([]);
    }
  }

  useRegisterScreenCommands(
    'ems-employee-detail',
    employee
      ? [
          {
            id: 'ems-employee-edit',
            group: 'EMS',
            label: 'Edit Employee',
            description: `Edit ${employee.fullLegalName}`,
            icon: PencilIcon,
            keywords: [
              'edit',
              'profile',
              employee.fullLegalName,
              employee.employeeId,
            ],
            run: () => setEditOpen(true),
          },
          {
            id: 'ems-employee-archive-toggle',
            group: 'EMS',
            label: employee.archived ? 'Restore Employee' : 'Archive Employee',
            description: employee.archived
              ? 'Restore this employee to active'
              : 'Archive this employee',
            icon: employee.archived ? ArchiveRestoreIcon : ArchiveIcon,
            keywords: [
              'archive',
              'restore',
              employee.fullLegalName,
              employee.employeeId,
            ],
            run: () =>
              employee.archived ? handleRestore() : handleArchive(),
          },
          {
            id: 'ems-employee-add-note',
            group: 'EMS',
            label: 'Add Note',
            description: 'Add a note for this employee',
            icon: PlusIcon,
            keywords: ['note', 'new', employee.fullLegalName],
            disabled: notesStatus !== 'ready' || noteTypes.length === 0,
            run: () => {
              setEditingNote(null);
              setNoteFormOpen(true);
            },
          },
          {
            id: 'ems-employee-export-notes',
            group: 'EMS',
            label: 'Export Notes',
            description: 'Export the filtered notes as a ZIP archive',
            icon: DownloadIcon,
            keywords: [
              'download',
              'pdf',
              'docx',
              'markdown',
              'notes',
              employee.fullLegalName,
            ],
            disabled: notesStatus !== 'ready' || displayedNotes.length === 0,
            run: () => setExportNotesOpen(true),
          },
          {
            id: 'ems-employee-ask',
            group: 'EMS',
            label: 'Ask',
            description: 'Ask AI about this employee’s details and notes',
            icon: SparklesIcon,
            keywords: ['ai', 'chat', 'notes', employee.fullLegalName],
            run: () => setAskOpen(true),
          },
          {
            id: 'ems-employee-back',
            group: 'EMS',
            label: 'Back to EMS',
            description: 'Return to the employee list',
            icon: ArrowLeftIcon,
            keywords: ['list', 'back', 'employees'],
            run: goBack,
          },
        ]
      : [],
  );

  if (loadStatus === 'loading') {
    return (
      <section className="flex flex-col gap-5" aria-busy="true">
        <div className="flex items-center gap-3">
          <Skeleton className="h-9 w-24" />
          <Skeleton className="h-7 w-56" />
        </div>
        <div className="rounded-2xl border border-border bg-card p-5">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((item) => (
              <div key={item} className="flex flex-col gap-1.5">
                <Skeleton className="h-3 w-20" />
                <Skeleton className="h-4 w-36" />
              </div>
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-3">
          <Skeleton className="h-6 w-32" />
          <Skeleton className="h-24 w-full rounded-2xl" />
          <Skeleton className="h-28 w-full rounded-2xl" />
        </div>
      </section>
    );
  }

  if (loadStatus === 'not-found') {
    return (
      <section className="flex flex-col gap-4">
        <div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={goBack}
            title="Back to EMS"
          >
            <ArrowLeftIcon data-icon="inline-start" />
            Back
          </Button>
        </div>
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border bg-card px-6 py-14 text-center">
          <h1 className="m-0 text-xl font-semibold text-foreground">
            Employee Not Found
          </h1>
          <p className="m-0 max-w-md text-sm text-muted-foreground">
            This employee record does not exist or may have been removed.
          </p>
          <Button
            type="button"
            className="mt-2"
            onClick={goBack}
            title="Back to EMS"
          >
            Back to Employees
          </Button>
        </div>
      </section>
    );
  }

  if (loadStatus === 'error' || !employee) {
    return (
      <section className="flex flex-col gap-4">
        <div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={goBack}
            title="Back to EMS"
          >
            <ArrowLeftIcon data-icon="inline-start" />
            Back
          </Button>
        </div>
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>Unable to Load Employee</AlertTitle>
          <AlertDescription>
            {loadError ?? 'Unable to load employee.'}
          </AlertDescription>
          <AlertAction>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setReloadToken((value) => value + 1)}
            >
              Retry
            </Button>
          </AlertAction>
        </Alert>
      </section>
    );
  }

  const typeFilterItems = [
    { value: 'all', label: 'All Types' },
    ...noteTypes.map((type) => ({ value: type.id, label: type.name })),
  ];
  const sentimentFilterItems = [
    { value: 'all', label: 'All Sentiments' },
    ...SENTIMENT_OPTIONS.map((option) => ({
      value: option.value,
      label: option.label,
    })),
  ];
  const statusFilterItems = [
    { value: 'all', label: 'All Statuses' },
    ...NOTE_STATUS_OPTIONS.map((option) => ({
      value: option.value,
      label: option.label,
    })),
  ];
  const attachmentFilterItems = [
    { value: 'all', label: 'All Attachments' },
    { value: 'with', label: 'With Attachments' },
    { value: 'without', label: 'Without Attachments' },
  ];

  return (
    <section className="flex flex-col gap-5">
      <div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={goBack}
          title="Back to EMS"
        >
          <ArrowLeftIcon data-icon="inline-start" />
          Back
        </Button>
      </div>

      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="m-0 text-2xl font-bold tracking-tight break-words md:text-3xl">
              {employee.fullLegalName}
            </h1>
            <Badge
              variant="outline"
              className={cn(employeeStatusBadgeClass(employee.status))}
            >
              {statusLabel(employee.status)}
            </Badge>
            {employee.archived && (
              <span className="inline-flex items-center gap-1.5">
                <ArchiveIcon
                  aria-hidden="true"
                  className="size-4 text-muted-foreground"
                />
                <Badge variant="secondary">Archived</Badge>
              </span>
            )}
          </div>
          <p className="m-0 mt-1 text-sm text-muted-foreground">
            {employee.employeeId} · {employee.email}
            {employee.alsoKnownAs ? ` · AKA ${employee.alsoKnownAs}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setEditOpen(true)}
            title="Edit employee details"
          >
            <PencilIcon data-icon="inline-start" />
            Edit
          </Button>
          {employee.archived ? (
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleRestore()}
              title="Restore employee to Active"
            >
              <ArchiveRestoreIcon data-icon="inline-start" />
              Restore
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              onClick={() => void handleArchive()}
              title="Archive employee"
            >
              <ArchiveIcon data-icon="inline-start" />
              Archive
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={() => setDeleteOpen(true)}
            title="Permanently remove this employee"
            className="text-destructive hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2Icon data-icon="inline-start" />
            Remove
          </Button>
        </div>
      </header>

      {notice && (
        <Alert>
          <CircleCheckIcon />
          <AlertTitle>Employee Updated</AlertTitle>
          <AlertDescription>{notice}</AlertDescription>
          <AlertAction>
            <Button variant="outline" size="sm" onClick={() => setNotice(null)}>
              Dismiss
            </Button>
          </AlertAction>
        </Alert>
      )}

      {actionError && (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>Unable to Update Employee</AlertTitle>
          <AlertDescription>{actionError}</AlertDescription>
          <AlertAction>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setActionError(null)}
            >
              Dismiss
            </Button>
          </AlertAction>
        </Alert>
      )}

      <div className="rounded-2xl border border-border bg-card p-5">
        <dl className="m-0 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <DetailField label="Full Legal Name" value={employee.fullLegalName} />
          <DetailField label="Also Known As" value={employee.alsoKnownAs ?? '—'} />
          <DetailField label="Employee ID" value={employee.employeeId} />
          <DetailField label="Email Address" value={employee.email} />
          <DetailField label="Department" value={employee.departmentName} />
          <DetailField label="Team" value={employee.teamName ?? '—'} />
          <DetailField label="Birth Date" value={formatBirthDate(employee.birthDate)} />
          <DetailField
            label="Date Joined"
            value={formatJoinedDate(employee.dateJoined)}
          />
          <DetailField label="Status" value={statusLabel(employee.status)} />
          {employee.archived && (
            <DetailField
              label="Archived At"
              value={formatArchivedTimestamp(employee.archivedAt)}
            />
          )}
        </dl>
      </div>

      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="m-0 text-xl font-semibold tracking-tight">Notes</h2>
            <p className="m-0 mt-0.5 text-sm text-muted-foreground">
              Employee notes, attachments, and search.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              onClick={() => {
                setEditingNote(null);
                setNoteFormOpen(true);
              }}
              disabled={notesStatus !== 'ready' || noteTypes.length === 0}
              title={
                noteTypes.length === 0
                  ? 'Add a note type in Manage Lists on the EMS page first'
                  : 'Add a new note for this employee'
              }
            >
              <PlusIcon data-icon="inline-start" />
              Add Note
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setAskOpen(true)}
              title="Ask AI about this employee's details and notes"
            >
              <SparklesIcon data-icon="inline-start" />
              Ask
            </Button>
          </div>
        </div>

        {noteTypes.length === 0 && notesStatus === 'ready' && (
          <Alert>
            <CircleAlertIcon />
            <AlertTitle>No Note Types Available</AlertTitle>
            <AlertDescription>
              Add a note type in Manage Lists on the EMS page before adding
              employee notes.
            </AlertDescription>
          </Alert>
        )}

        <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <ToggleGroup
              value={[searchMode]}
              onValueChange={(values) => {
                const next = values[0];
                if (next === 'keyword' || next === 'semantic') {
                  handleSearchModeChange(next);
                }
              }}
              variant="outline"
              size="sm"
              spacing={0}
              aria-label="Note Search Mode"
            >
              <ToggleGroupItem
                value="keyword"
                className="gap-1.5 px-2.5"
                title="Search notes by keyword"
              >
                <SearchIcon aria-hidden="true" />
                Keyword
              </ToggleGroupItem>
              <ToggleGroupItem
                value="semantic"
                className="gap-1.5 px-2.5"
                title="Search notes by meaning using AI embeddings"
              >
                <SparklesIcon aria-hidden="true" />
                Semantic
              </ToggleGroupItem>
            </ToggleGroup>

            <form
              onSubmit={handleSearchSubmit}
              className="flex min-w-52 flex-1 items-center gap-2"
            >
              <div className="relative min-w-0 flex-1">
                <SearchIcon
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder={
                    searchMode === 'semantic'
                      ? 'Describe what you are looking for'
                      : 'Search notes'
                  }
                  aria-label="Search Notes"
                  title={
                    searchMode === 'semantic'
                      ? 'Describe what you want to find; notes are searched semantically'
                      : 'Search notes by title or content'
                  }
                  className="h-9 pr-8 pl-8"
                />
                {searchQuery.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear Search"
                    title="Clear Search"
                    className="absolute top-1/2 right-2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <XIcon aria-hidden="true" className="size-3.5" />
                  </button>
                )}
              </div>
              {searchMode === 'semantic' && (
                <Button
                  type="submit"
                  variant="outline"
                  size="sm"
                  className="h-9 shrink-0"
                  disabled={searchQuery.trim().length === 0 || semanticLoading}
                  title="Find notes matching the meaning of your query"
                >
                  {semanticLoading ? 'Searching…' : 'Semantic Search'}
                </Button>
              )}
            </form>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Select
              items={typeFilterItems}
              value={filterType}
              onValueChange={(value) => {
                if (typeof value === 'string') {
                  setFilterType(value);
                }
              }}
            >
              <SelectTrigger
                aria-label="Filter Notes by Type"
                title="Filter notes by type"
                className="h-9 w-44"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {typeFilterItems.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              items={sentimentFilterItems}
              value={filterSentiment}
              onValueChange={(value) => {
                if (
                  value === 'all' ||
                  value === 'positive' ||
                  value === 'neutral' ||
                  value === 'negative'
                ) {
                  setFilterSentiment(value);
                }
              }}
            >
              <SelectTrigger
                aria-label="Filter Notes by Sentiment"
                title="Filter notes by sentiment"
                className="h-9 w-44"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {sentimentFilterItems.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              items={statusFilterItems}
              value={filterStatus}
              onValueChange={(value) => {
                if (
                  value === 'all' ||
                  value === 'backlog' ||
                  value === 'ongoing' ||
                  value === 'pending' ||
                  value === 'completed'
                ) {
                  setFilterStatus(value);
                }
              }}
            >
              <SelectTrigger
                aria-label="Filter Notes by Status"
                title="Filter notes by status"
                className="h-9 w-40"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {statusFilterItems.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              items={attachmentFilterItems}
              value={filterAttachments}
              onValueChange={(value) => {
                if (value === 'all' || value === 'with' || value === 'without') {
                  setFilterAttachments(value);
                }
              }}
            >
              <SelectTrigger
                aria-label="Filter Notes by Attachments"
                title="Filter notes by whether they have attachments"
                className="h-9 w-48"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {attachmentFilterItems.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">
                Date Range
              </span>
              <Input
                type="date"
                aria-label="Filter Notes From Date"
                title="From date"
                className="h-9 w-36"
                value={filterDateFrom}
                max={filterDateTo.length > 0 ? filterDateTo : undefined}
                onChange={(event) => setFilterDateFrom(event.target.value)}
              />
              <span className="text-xs text-muted-foreground">to</span>
              <Input
                type="date"
                aria-label="Filter Notes To Date"
                title="To date"
                className="h-9 w-36"
                value={filterDateTo}
                min={filterDateFrom.length > 0 ? filterDateFrom : undefined}
                onChange={(event) => setFilterDateTo(event.target.value)}
              />
            </div>

            {filtersActive && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={clearNotesFilters}
                title="Clear note search and all note filters"
              >
                Clear Filters
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9"
              disabled={
                notesStatus !== 'ready' ||
                semanticLoading ||
                displayedNotes.length === 0
              }
              onClick={() => setExportNotesOpen(true)}
              title={
                displayedNotes.length === 0
                  ? 'No notes match the current search and filters'
                  : 'Export the displayed notes as MD, DOCX, or PDF'
              }
            >
              <DownloadIcon data-icon="inline-start" />
              Export Notes
            </Button>
          </div>
        </div>

        {noteActionError && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>Unable to Update Note</AlertTitle>
            <AlertDescription>{noteActionError}</AlertDescription>
            <AlertAction>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setNoteActionError(null)}
              >
                Dismiss
              </Button>
            </AlertAction>
          </Alert>
        )}

        {notesStatus === 'loading' ? (
          <div className="flex flex-col gap-3" role="status">
            <span className="sr-only">Loading Notes…</span>
            <Skeleton className="h-28 w-full rounded-2xl" />
            <Skeleton className="h-28 w-full rounded-2xl" />
          </div>
        ) : notesStatus === 'error' ? (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>Unable to Load Notes</AlertTitle>
            <AlertDescription>
              {notesError ?? 'Unable to load notes.'}
            </AlertDescription>
            <AlertAction>
              <Button variant="outline" size="sm" onClick={reloadNotes}>
                Retry
              </Button>
            </AlertAction>
          </Alert>
        ) : semanticActive && semanticError ? (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>Semantic Search Unavailable</AlertTitle>
            <AlertDescription>{semanticError}</AlertDescription>
            <AlertAction>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setSemanticError(null)}
              >
                Dismiss
              </Button>
            </AlertAction>
          </Alert>
        ) : semanticActive && semanticLoading ? (
          <div className="flex flex-col gap-3" role="status">
            <span className="sr-only">Searching Notes…</span>
            <Skeleton className="h-28 w-full rounded-2xl" />
            <Skeleton className="h-28 w-full rounded-2xl" />
          </div>
        ) : notes.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border bg-card px-6 py-12 text-center">
            <h3 className="m-0 text-base font-semibold text-foreground">
              No Notes Yet
            </h3>
            <p className="m-0 max-w-md text-sm text-muted-foreground">
              Add the first note for this employee to track milestones, ticket
              reviews, feedback, and performance.
            </p>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setEditingNote(null);
                  setNoteFormOpen(true);
                }}
                disabled={noteTypes.length === 0}
                title="Add a new note for this employee"
              >
                <PlusIcon data-icon="inline-start" />
                Add Note
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setAskOpen(true)}
                title="Ask AI about this employee's details and notes"
              >
                <SparklesIcon data-icon="inline-start" />
                Ask
              </Button>
            </div>
          </div>
        ) : displayedNotes.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border bg-card px-6 py-12 text-center">
            <h3 className="m-0 text-base font-semibold text-foreground">
              No Notes Found
            </h3>
            <p className="m-0 text-sm text-muted-foreground">
              Try adjusting your search or filters.
            </p>
            {filtersActive && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-1"
                onClick={clearNotesFilters}
                title="Clear note search and all note filters"
              >
                Clear Filters
              </Button>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {displayedNotes.map(({ note, score }) => (
              <NoteCard
                key={note.id}
                note={note}
                similarityScore={score}
                onEdit={(target) => {
                  setEditingNote(target);
                  setNoteFormOpen(true);
                }}
                onDelete={setDeleteNoteTarget}
                onRetry={(target) => {
                  void handleRetryNote(target);
                }}
              />
            ))}
          </div>
        )}
      </section>

      <EmployeeDialog
        open={editOpen}
        employee={employee}
        employees={[employee]}
        departments={departments}
        onOpenChange={setEditOpen}
        onManageLists={() => navigate('/tools/ems')}
        onSubmit={handleEditEmployee}
      />

      <EmployeeDeleteDialog
        open={deleteOpen}
        employee={employee}
        onOpenChange={setDeleteOpen}
        onConfirm={async (target) => {
          await deleteEmsEmployee(target.id);
          navigate(listUrl, { replace: true });
        }}
      />

      <EmployeeAskDrawer
        open={askOpen}
        onOpenChange={setAskOpen}
        employee={employee}
        hasNotes={notes.length > 0}
      />

      <NoteExportDialog
        open={exportNotesOpen}
        count={displayedNotes.length}
        onOpenChange={setExportNotesOpen}
        onExport={handleExportNotes}
      />

      <NoteFormDialog
        open={noteFormOpen}
        note={editingNote}
        noteTypes={noteTypes}
        onOpenChange={(open) => {
          setNoteFormOpen(open);
          if (!open) {
            setEditingNote(null);
          }
        }}
        onSubmit={handleNoteSubmit}
      />

      <NoteDeleteDialog
        open={deleteNoteTarget !== null}
        note={deleteNoteTarget}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteNoteTarget(null);
          }
        }}
        onConfirm={async (target) => {
          setNoteActionError(null);
          await removeNote(target.id);
          if (submittedSemanticQuery.trim().length > 0) {
            setSubmittedSemanticQuery('');
          }
        }}
      />
    </section>
  );
}

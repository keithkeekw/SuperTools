import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type {
  CreateEmsNoteRequest,
  EmsNote,
  EmsNoteSentiment,
  EmsNoteStatus,
  EmsNoteType,
  Todo,
  TodoPriority,
  UpdateEmsNoteRequest,
} from '@supertools/shared';
import {
  CircleAlertIcon,
  EyeIcon,
  ListTodoIcon,
  PaperclipIcon,
  PencilIcon,
  PlusIcon,
  XIcon,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { createTodo, getTodos } from '@/api';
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
import { Textarea } from '@/components/ui/textarea';
import {
  ToggleGroup,
  ToggleGroupItem,
} from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import {
  PRIORITY_OPTIONS,
  priorityBadgeClass,
  progressBadgeClass,
  progressLabel,
} from '../todos/todo-utils';
import { NoteMarkdown } from './NoteMarkdown';
import {
  MAX_NOTE_ATTACHMENTS,
  MAX_NOTE_ATTACHMENT_BYTES,
  NOTE_STATUS_OPTIONS,
  SENTIMENT_OPTIONS,
  fileToBase64,
  formatFileSize,
  formatIsoDate,
  normalizeNoteDateInput,
  todayDdMmYyyy,
} from './ems-note-utils';
import { errorMessage } from './ems-utils';

type ViewMode = 'edit' | 'preview';

interface PendingTask {
  key: string;
  title: string;
  priority: TodoPriority;
}

function priorityLabel(priority: TodoPriority): string {
  return PRIORITY_OPTIONS.find((option) => option.value === priority)?.label ?? priority;
}

interface NoteFormDialogProps {
  open: boolean;
  note: EmsNote | null;
  noteTypes: EmsNoteType[];
  onOpenChange: (open: boolean) => void;
  onSubmit: (
    input: CreateEmsNoteRequest | UpdateEmsNoteRequest,
    note: EmsNote | null,
  ) => Promise<EmsNote>;
}

export function NoteFormDialog({
  open,
  note,
  noteTypes,
  onOpenChange,
  onSubmit,
}: NoteFormDialogProps) {
  const [dateInput, setDateInput] = useState('');
  const [noteTypeId, setNoteTypeId] = useState('');
  const [sentiment, setSentiment] = useState('');
  const [status, setStatus] = useState<EmsNoteStatus>('backlog');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('edit');
  const [existingAttachmentIds, setExistingAttachmentIds] = useState<string[]>([]);
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const [dateError, setDateError] = useState<string | null>(null);
  const [typeError, setTypeError] = useState<string | null>(null);
  const [sentimentError, setSentimentError] = useState<string | null>(null);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [bodyError, setBodyError] = useState<string | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedNote, setSavedNote] = useState<EmsNote | null>(null);
  const [linkedTasks, setLinkedTasks] = useState<Todo[]>([]);
  const [linkedTasksStatus, setLinkedTasksStatus] = useState<
    'idle' | 'loading' | 'ready' | 'error'
  >('idle');
  const [linkedTasksError, setLinkedTasksError] = useState<string | null>(null);
  const [pendingTasks, setPendingTasks] = useState<PendingTask[]>([]);
  const [taskTitle, setTaskTitle] = useState('');
  const [taskPriority, setTaskPriority] = useState<TodoPriority>('medium');
  const [taskFormError, setTaskFormError] = useState<string | null>(null);
  const [attachmentsDragging, setAttachmentsDragging] = useState(false);
  const attachmentsInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setDateInput(note ? formatIsoDate(note.noteDate) : todayDdMmYyyy());
    setNoteTypeId(note?.noteTypeId ?? noteTypes[0]?.id ?? '');
    setSentiment(note?.sentiment ?? '');
    setStatus(note?.status ?? 'backlog');
    setTitle(note?.title ?? '');
    setBody(note?.body ?? '');
    setViewMode('edit');
    setExistingAttachmentIds(
      note ? note.attachments.map((attachment) => attachment.id) : [],
    );
    setNewFiles([]);
    setDateError(null);
    setTypeError(null);
    setSentimentError(null);
    setTitleError(null);
    setBodyError(null);
    setAttachmentError(null);
    setFormError(null);
    setSaving(false);
    setSavedNote(null);
    setLinkedTasks([]);
    setLinkedTasksStatus('idle');
    setLinkedTasksError(null);
    setPendingTasks([]);
    setTaskTitle('');
    setTaskPriority('medium');
    setTaskFormError(null);
    setAttachmentsDragging(false);
  }, [open, note, noteTypes]);

  useEffect(() => {
    if (!open || !note) {
      return;
    }
    let cancelled = false;
    setLinkedTasksStatus('loading');
    setLinkedTasksError(null);
    getTodos(note.id).then(
      (tasks) => {
        if (cancelled) {
          return;
        }
        setLinkedTasks(tasks);
        setLinkedTasksStatus('ready');
      },
      (tasksError: unknown) => {
        if (cancelled) {
          return;
        }
        setLinkedTasksStatus('error');
        setLinkedTasksError(errorMessage(tasksError));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [open, note]);

  const existingAttachments = note
    ? note.attachments.filter((attachment) =>
        existingAttachmentIds.includes(attachment.id),
      )
    : [];
  const totalAttachments = existingAttachments.length + newFiles.length;

  function handleFilesChange(list: FileList | null) {
    const selected = list ? Array.from(list) : [];
    if (selected.length === 0) {
      return;
    }
    if (selected.some((file) => file.size > MAX_NOTE_ATTACHMENT_BYTES)) {
      setAttachmentError('Attachments must be 5 MB or smaller.');
      return;
    }
    if (totalAttachments + selected.length > MAX_NOTE_ATTACHMENTS) {
      setAttachmentError('A note can have at most 5 attachments.');
      return;
    }
    setNewFiles((current) => [...current, ...selected]);
    setAttachmentError(null);
  }

  function removeExistingAttachment(attachmentId: string) {
    setExistingAttachmentIds((current) =>
      current.filter((id) => id !== attachmentId),
    );
    setAttachmentError(null);
  }

  function removeNewFile(index: number) {
    setNewFiles((current) => current.filter((_, itemIndex) => itemIndex !== index));
    setAttachmentError(null);
  }

  function handleAddTask() {
    const trimmed = taskTitle.trim();
    if (trimmed.length === 0) {
      setTaskFormError('Task title is required.');
      return;
    }
    if (trimmed.length > 200) {
      setTaskFormError('Task title must be 200 characters or fewer.');
      return;
    }
    setPendingTasks((current) => [
      ...current,
      {
        key: `${Date.now()}-${current.length}-${Math.random().toString(36).slice(2)}`,
        title: trimmed,
        priority: taskPriority,
      },
    ]);
    setTaskTitle('');
    setTaskFormError(null);
  }

  function removePendingTask(key: string) {
    setPendingTasks((current) => current.filter((task) => task.key !== key));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) {
      return;
    }

    const dateResult = normalizeNoteDateInput(dateInput);
    const nextTypeError =
      noteTypeId.length === 0 ||
      !noteTypes.some((noteType) => noteType.id === noteTypeId)
        ? 'Select a valid note type.'
        : null;
    const nextSentimentError =
      sentiment !== 'positive' && sentiment !== 'neutral' && sentiment !== 'negative'
        ? 'Sentiment is required.'
        : null;
    const trimmedTitle = title.trim();
    const nextTitleError =
      trimmedTitle.length > 200 ? 'Title must be 200 characters or fewer.' : null;
    const trimmedBody = body.trim();
    const nextBodyError =
      trimmedBody.length === 0
        ? 'Note body is required.'
        : trimmedBody.length > 100_000
          ? 'Note body must be 100,000 characters or fewer.'
          : null;
    let nextAttachmentError: string | null = null;
    if (newFiles.some((file) => file.size > MAX_NOTE_ATTACHMENT_BYTES)) {
      nextAttachmentError = 'Attachments must be 5 MB or smaller.';
    } else if (totalAttachments > MAX_NOTE_ATTACHMENTS) {
      nextAttachmentError = 'A note can have at most 5 attachments.';
    }

    setDateError(dateResult.error);
    setTypeError(nextTypeError);
    setSentimentError(nextSentimentError);
    setTitleError(nextTitleError);
    setBodyError(nextBodyError);
    setAttachmentError(nextAttachmentError);
    setFormError(null);

    if (
      dateResult.error ||
      nextTypeError ||
      nextSentimentError ||
      nextTitleError ||
      nextBodyError ||
      nextAttachmentError
    ) {
      return;
    }

    setSaving(true);
    try {
      const attachments = await Promise.all(
        newFiles.map(async (file) => ({
          name: file.name,
          mimeType: file.type || 'application/octet-stream',
          dataBase64: await fileToBase64(file),
        })),
      );
      const noteSentiment = sentiment as EmsNoteSentiment;
      const existingNote = note ?? savedNote;
      let saved: EmsNote;
      if (existingNote) {
        const removedIds = existingNote.attachments
          .filter((attachment) => !existingAttachmentIds.includes(attachment.id))
          .map((attachment) => attachment.id);
        saved = await onSubmit(
          {
            noteTypeId,
            noteDate: dateInput,
            title: trimmedTitle.length > 0 ? trimmedTitle : null,
            body: trimmedBody,
            sentiment: noteSentiment,
            status,
            attachments,
            removeAttachmentIds: removedIds,
          },
          existingNote,
        );
      } else {
        saved = await onSubmit(
          {
            noteTypeId,
            noteDate: dateInput,
            title: trimmedTitle.length > 0 ? trimmedTitle : null,
            body: trimmedBody,
            sentiment: noteSentiment,
            status,
            attachments,
          },
          null,
        );
      }
      setSavedNote(saved);
      setExistingAttachmentIds(
        saved.attachments.map((attachment) => attachment.id),
      );
      setNewFiles([]);
      for (const task of pendingTasks) {
        try {
          const created = await createTodo({
            title: task.title,
            priority: task.priority,
            emsNoteId: saved.id,
          });
          setPendingTasks((current) =>
            current.filter((item) => item.key !== task.key),
          );
          setLinkedTasks((current) => [...current, created]);
        } catch (taskError) {
          setFormError(
            `Note saved, but task "${task.title}" could not be added: ${errorMessage(taskError)}`,
          );
          return;
        }
      }
      onOpenChange(false);
    } catch (submitError) {
      setFormError(errorMessage(submitError));
    } finally {
      setSaving(false);
    }
  }

  const typeItems = noteTypes.map((noteType) => ({
    value: noteType.id,
    label: noteType.name,
  }));
  const sentimentItems = SENTIMENT_OPTIONS.map((option) => ({
    value: option.value,
    label: option.label,
  }));
  const statusItems = NOTE_STATUS_OPTIONS.map((option) => ({
    value: option.value,
    label: option.label,
  }));
  const priorityItems = PRIORITY_OPTIONS.map((option) => ({
    value: option.value,
    label: option.label,
  }));

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!saving) {
          onOpenChange(nextOpen);
        }
      }}
    >
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">
            {note ? 'Edit Note' : 'Add Note'}
          </DialogTitle>
          <DialogDescription>
            {note
              ? 'Update this employee note.'
              : 'Record a dated, categorized note for this employee.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <FieldGroup className="gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={dateError ? true : undefined}>
                <FieldLabel htmlFor="ems-note-date">
                  Date
                  <span aria-hidden="true" className="text-destructive">
                    *
                  </span>
                  <span className="sr-only"> (Required)</span>
                </FieldLabel>
                <Input
                  id="ems-note-date"
                  name="noteDate"
                  type="text"
                  className="h-10"
                  placeholder="DD/MM/YYYY"
                  maxLength={10}
                  value={dateInput}
                  onChange={(event) => {
                    setDateInput(event.target.value);
                    setDateError(null);
                  }}
                  aria-invalid={dateError ? true : undefined}
                  aria-describedby={dateError ? 'ems-note-date-error' : undefined}
                />
                {dateError && (
                  <FieldError id="ems-note-date-error">{dateError}</FieldError>
                )}
              </Field>

              <Field data-invalid={typeError ? true : undefined}>
                <FieldLabel htmlFor="ems-note-type">
                  Note Type
                  <span aria-hidden="true" className="text-destructive">
                    *
                  </span>
                  <span className="sr-only"> (Required)</span>
                </FieldLabel>
                <Select
                  items={typeItems}
                  value={noteTypeId.length > 0 ? noteTypeId : null}
                  onValueChange={(value) => {
                    if (typeof value === 'string') {
                      setNoteTypeId(value);
                      setTypeError(null);
                    }
                  }}
                >
                  <SelectTrigger
                    id="ems-note-type"
                    className="h-10 w-full"
                    aria-invalid={typeError ? true : undefined}
                    aria-describedby={typeError ? 'ems-note-type-error' : undefined}
                  >
                    <SelectValue placeholder="Select a note type" />
                  </SelectTrigger>
                  <SelectContent>
                    {noteTypes.map((noteType) => (
                      <SelectItem key={noteType.id} value={noteType.id}>
                        {noteType.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {typeError && (
                  <FieldError id="ems-note-type-error">{typeError}</FieldError>
                )}
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={sentimentError ? true : undefined}>
                <FieldLabel htmlFor="ems-note-sentiment">
                  Sentiment
                  <span aria-hidden="true" className="text-destructive">
                    *
                  </span>
                  <span className="sr-only"> (Required)</span>
                </FieldLabel>
                <Select
                  items={sentimentItems}
                  value={sentiment.length > 0 ? sentiment : null}
                  onValueChange={(value) => {
                    if (typeof value === 'string') {
                      setSentiment(value);
                      setSentimentError(null);
                    }
                  }}
                >
                  <SelectTrigger
                    id="ems-note-sentiment"
                    className="h-10 w-full"
                    aria-invalid={sentimentError ? true : undefined}
                    aria-describedby={
                      sentimentError ? 'ems-note-sentiment-error' : undefined
                    }
                  >
                    <SelectValue placeholder="Select sentiment" />
                  </SelectTrigger>
                  <SelectContent>
                    {SENTIMENT_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {sentimentError && (
                  <FieldError id="ems-note-sentiment-error">
                    {sentimentError}
                  </FieldError>
                )}
              </Field>

              <Field>
                <FieldLabel htmlFor="ems-note-status">Status</FieldLabel>
                <Select
                  items={statusItems}
                  value={status}
                  onValueChange={(value) => {
                    if (
                      value === 'backlog' ||
                      value === 'ongoing' ||
                      value === 'pending' ||
                      value === 'completed'
                    ) {
                      setStatus(value);
                    }
                  }}
                >
                  <SelectTrigger id="ems-note-status" className="h-10 w-full">
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    {NOTE_STATUS_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <Field data-invalid={titleError ? true : undefined}>
              <FieldLabel htmlFor="ems-note-title">Title</FieldLabel>
              <Input
                id="ems-note-title"
                name="title"
                type="text"
                className="h-10"
                placeholder="Optional note title"
                maxLength={200}
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value);
                  setTitleError(null);
                }}
                aria-invalid={titleError ? true : undefined}
                aria-describedby={titleError ? 'ems-note-title-error' : undefined}
              />
              {titleError && (
                <FieldError id="ems-note-title-error">{titleError}</FieldError>
              )}
            </Field>

            <Field data-invalid={bodyError ? true : undefined} className="gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <FieldLabel htmlFor="ems-note-body">
                  Body
                  <span aria-hidden="true" className="text-destructive">
                    *
                  </span>
                  <span className="sr-only"> (Required)</span>
                </FieldLabel>
                <ToggleGroup
                  value={[viewMode]}
                  onValueChange={(values) => {
                    const next = values[0];
                    if (next === 'edit' || next === 'preview') {
                      setViewMode(next);
                    }
                  }}
                  variant="outline"
                  size="sm"
                  spacing={0}
                  aria-label="Note Body View"
                >
                  <ToggleGroupItem
                    value="edit"
                    className="gap-1.5 px-2.5"
                    title="Edit note body as Markdown"
                  >
                    <PencilIcon aria-hidden="true" />
                    Edit
                  </ToggleGroupItem>
                  <ToggleGroupItem
                    value="preview"
                    className="gap-1.5 px-2.5"
                    title="Preview rendered Markdown"
                  >
                    <EyeIcon aria-hidden="true" />
                    Preview
                  </ToggleGroupItem>
                </ToggleGroup>
              </div>
              {viewMode === 'edit' ? (
                <Textarea
                  id="ems-note-body"
                  name="body"
                  className="min-h-48 font-mono text-sm"
                  placeholder="Write the note in Markdown…"
                  value={body}
                  onChange={(event) => {
                    setBody(event.target.value);
                    setBodyError(null);
                  }}
                  aria-invalid={bodyError ? true : undefined}
                  aria-describedby={bodyError ? 'ems-note-body-error' : undefined}
                />
              ) : (
                <div className="min-h-48 max-h-72 overflow-y-auto rounded-lg border border-border bg-background p-3">
                  {body.trim().length > 0 ? (
                    <NoteMarkdown content={body} />
                  ) : (
                    <p className="m-0 text-sm text-muted-foreground">
                      Nothing to preview yet.
                    </p>
                  )}
                </div>
              )}
              {bodyError && (
                <FieldError id="ems-note-body-error">{bodyError}</FieldError>
              )}
            </Field>

            <Field data-invalid={attachmentError ? true : undefined}>
              <FieldLabel htmlFor="ems-note-attachments">Attachments</FieldLabel>
              <input
                ref={attachmentsInputRef}
                id="ems-note-attachments"
                name="attachments"
                type="file"
                multiple
                className="sr-only"
                onChange={(event) => {
                  handleFilesChange(event.target.files);
                  event.target.value = '';
                }}
                aria-describedby={
                  attachmentError ? 'ems-note-attachments-error' : 'ems-note-attachments-help'
                }
              />
              <div
                className={cn(
                  'flex items-center justify-between gap-3 rounded-lg border border-dashed border-border bg-muted/30 px-3 py-2.5 transition-colors',
                  attachmentsDragging && 'border-primary bg-primary/5',
                )}
                onDragOver={(event) => {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'copy';
                  setAttachmentsDragging(true);
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                    setAttachmentsDragging(false);
                  }
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  setAttachmentsDragging(false);
                  handleFilesChange(event.dataTransfer.files);
                }}
              >
                <p className="m-0 text-xs text-muted-foreground">
                  Choose files from your computer or drag and drop them here.
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 shrink-0"
                  title="Choose up to 5 attachments (5 MB each)"
                  onClick={() => attachmentsInputRef.current?.click()}
                >
                  <PaperclipIcon data-icon="inline-start" />
                  Choose Files
                </Button>
              </div>
              {attachmentError ? (
                <FieldError id="ems-note-attachments-error">
                  {attachmentError}
                </FieldError>
              ) : (
                <FieldDescription id="ems-note-attachments-help">
                  Up to 5 files, 5 MB each. Text is extracted from TXT, MD, CSV,
                  JSON, LOG, PDF, and DOCX files. Other files can still be
                  attached and downloaded.
                </FieldDescription>
              )}

              {existingAttachments.length > 0 || newFiles.length > 0 ? (
                <div className="flex flex-col gap-1.5">
                  {existingAttachments.map((attachment) => (
                    <div
                      key={attachment.id}
                      className="flex items-center gap-2 rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
                    >
                      <PaperclipIcon
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-muted-foreground"
                      />
                      <span
                        className="min-w-0 flex-1 truncate"
                        title={attachment.name}
                      >
                        {attachment.name}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {formatFileSize(attachment.size)}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Remove ${attachment.name}`}
                        title="Remove Attachment"
                        onClick={() => removeExistingAttachment(attachment.id)}
                        className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <XIcon />
                      </Button>
                    </div>
                  ))}
                  {newFiles.map((file, index) => (
                    <div
                      key={`${file.name}-${index}`}
                      className="flex items-center gap-2 rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
                    >
                      <PaperclipIcon
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-muted-foreground"
                      />
                      <span
                        className="min-w-0 flex-1 truncate"
                        title={file.name}
                      >
                        {file.name}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {formatFileSize(file.size)}
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Remove ${file.name}`}
                        title="Remove Attachment"
                        onClick={() => removeNewFile(index)}
                        className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <XIcon />
                      </Button>
                    </div>
                  ))}
                </div>
              ) : null}
            </Field>

            <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-3">
              <div className="flex items-center gap-2">
                <ListTodoIcon
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground"
                />
                <h3 className="m-0 text-sm font-medium text-foreground">
                  To-Do
                </h3>
              </div>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="ems-note-task-title"
                  name="taskTitle"
                  type="text"
                  className="h-9 flex-1"
                  placeholder="Task title"
                  maxLength={200}
                  value={taskTitle}
                  onChange={(event) => {
                    setTaskTitle(event.target.value);
                    setTaskFormError(null);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      handleAddTask();
                    }
                  }}
                  aria-label="New task title"
                  title="Enter a task title to add to this note"
                  aria-invalid={taskFormError ? true : undefined}
                />
                <Select
                  items={priorityItems}
                  value={taskPriority}
                  onValueChange={(value) => {
                    if (value === 'high' || value === 'medium' || value === 'low') {
                      setTaskPriority(value);
                    }
                  }}
                >
                  <SelectTrigger
                    aria-label="New task priority"
                    title="Choose priority for the new task"
                    className="h-9 w-full sm:w-32"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PRIORITY_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleAddTask}
                  className="h-9"
                  title="Add this task to the note's To-Do list"
                >
                  <PlusIcon data-icon="inline-start" />
                  Add Task
                </Button>
              </div>
              {taskFormError && (
                <p role="alert" className="m-0 text-xs text-destructive">
                  {taskFormError}
                </p>
              )}
              {linkedTasksStatus === 'loading' && (
                <p className="m-0 text-xs text-muted-foreground">
                  Loading tasks…
                </p>
              )}
              {linkedTasksStatus === 'error' && (
                <p className="m-0 text-xs text-destructive">
                  {linkedTasksError ?? 'Unable to load tasks.'}
                </p>
              )}
              {linkedTasksStatus !== 'loading' &&
                linkedTasks.length === 0 &&
                pendingTasks.length === 0 && (
                  <p className="m-0 text-xs text-muted-foreground">
                    No tasks linked to this note yet.
                  </p>
                )}
              {(linkedTasks.length > 0 || pendingTasks.length > 0) && (
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                  {linkedTasks.map((task) => (
                    <li key={task.id}>
                      <Link
                        to={`/tools/todos?edit=${encodeURIComponent(task.id)}`}
                        title={`Edit task: ${task.title}`}
                        className="flex items-center gap-2 rounded-md border border-border bg-background px-2.5 py-1.5 text-sm transition-colors hover:border-primary/50 hover:bg-muted/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span
                          className="min-w-0 flex-1 truncate font-medium"
                          title={task.title}
                        >
                          {task.title}
                        </span>
                        <Badge
                          variant="outline"
                          className={cn(priorityBadgeClass(task.priority))}
                        >
                          {priorityLabel(task.priority)}
                        </Badge>
                        <Badge
                          variant="outline"
                          className={cn(
                            task.status === 'done'
                              ? 'border-success/30 bg-success/10 text-success'
                              : progressBadgeClass(task.progress),
                          )}
                        >
                          {task.status === 'done'
                            ? 'Done'
                            : progressLabel(task.progress)}
                        </Badge>
                      </Link>
                    </li>
                  ))}
                  {pendingTasks.map((task) => (
                    <li
                      key={task.key}
                      className="flex items-center gap-2 rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
                    >
                      <span className="min-w-0 flex-1 truncate font-medium" title={task.title}>
                        {task.title}
                      </span>
                      <Badge
                        variant="outline"
                        className={cn(priorityBadgeClass(task.priority))}
                      >
                        {priorityLabel(task.priority)}
                      </Badge>
                      <Badge variant="secondary">Unsaved</Badge>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Remove task ${task.title}`}
                        title="Remove Task"
                        onClick={() => removePendingTask(task.key)}
                        className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <XIcon />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              <p className="m-0 text-xs text-muted-foreground">
                Added tasks appear in the Tasks app when you save this note.
              </p>
            </div>

            {formError && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertTitle>Unable to Save Note</AlertTitle>
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            )}
          </FieldGroup>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Save Note'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

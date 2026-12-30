import { useEffect, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import type { Todo, TodoPriority, TodoProgress } from '@supertools/shared';
import { CircleAlertIcon, ExternalLinkIcon, PaperclipIcon, XIcon } from 'lucide-react';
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
import { extractLinks } from './TodoNotes';
import {
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BYTES,
  PRIORITY_OPTIONS,
  PROGRESS_OPTIONS,
  attachmentUrl,
  errorMessage,
  formatFileSize,
} from './todo-utils';

export interface TodoFormValues {
  title: string;
  notes: string;
  todoDate: string;
  dueDate: string;
  priority: TodoPriority;
  progress: TodoProgress;
  tags: string[];
  files: File[];
  removedAttachmentIds: string[];
}

interface TodoDialogProps {
  open: boolean;
  todo: Todo | null;
  onOpenChange: (open: boolean) => void;
  onSubmit: (values: TodoFormValues, todo: Todo | null) => Promise<void>;
}

function isPriority(value: unknown): value is TodoPriority {
  return value === 'high' || value === 'medium' || value === 'low';
}

function isProgress(value: unknown): value is TodoProgress {
  return (
    value === 'open' ||
    value === 'in_progress' ||
    value === 'pending' ||
    value === 'on_hold'
  );
}

export function TodoDialog({ open, todo, onOpenChange, onSubmit }: TodoDialogProps) {
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [todoDate, setTodoDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [priority, setPriority] = useState<TodoPriority>('medium');
  const [progress, setProgress] = useState<TodoProgress>('open');
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [removedAttachmentIds, setRemovedAttachmentIds] = useState<string[]>([]);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [tagError, setTagError] = useState<string | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    setTitle(todo?.title ?? '');
    setNotes(todo?.notes ?? '');
    setTodoDate(todo?.todoDate ?? '');
    setDueDate(todo?.dueDate ?? '');
    setPriority(todo?.priority ?? 'medium');
    setProgress(todo?.progress ?? 'open');
    setTags(todo?.tags ?? []);
    setTagInput('');
    setFiles([]);
    setRemovedAttachmentIds([]);
    setTitleError(null);
    setTagError(null);
    setAttachmentError(null);
    setFormError(null);
    setSaving(false);
  }, [open, todo]);

  const existingAttachments = (todo?.attachments ?? []).filter(
    (attachment) => !removedAttachmentIds.includes(attachment.id),
  );
  const totalAttachments = existingAttachments.length + files.length;
  const noteLinks = extractLinks(notes);
  const titleFilled = title.trim().length > 0 && title.trim().length <= 200;
  const dateError =
    todoDate.length > 0 && dueDate.length > 0 && todoDate > dueDate
      ? 'Todo date cannot be later than due date.'
      : null;

  function handleFilesChange(list: FileList | null) {
    const selected = list ? Array.from(list) : [];
    if (selected.length === 0) {
      return;
    }
    if (selected.some((file) => file.size > MAX_ATTACHMENT_BYTES)) {
      setAttachmentError('Attachments must be 5 MB or smaller.');
      return;
    }
    if (totalAttachments + selected.length > MAX_ATTACHMENTS) {
      setAttachmentError('A task can have at most 5 attachments.');
      return;
    }
    setFiles((current) => [...current, ...selected]);
    setAttachmentError(null);
    setFormError(null);
  }

  function removePendingFile(index: number) {
    setFiles((current) => current.filter((_, fileIndex) => fileIndex !== index));
    setAttachmentError(null);
  }

  function restoreExistingAttachment(attachmentId: string) {
    setRemovedAttachmentIds((current) =>
      current.filter((id) => id !== attachmentId),
    );
    setAttachmentError(null);
  }

  function addTag(raw: string): string[] | null {
    const value = raw.trim();
    if (value.length === 0) {
      setTagInput('');
      return tags;
    }
    if (value.length > 32) {
      setTagError('Tags must be 32 characters or fewer.');
      return null;
    }
    if (tags.some((tag) => tag.toLocaleLowerCase() === value.toLocaleLowerCase())) {
      setTagInput('');
      setTagError(null);
      return tags;
    }
    if (tags.length >= 20) {
      setTagError('A task can have at most 20 tags.');
      return null;
    }
    const next = [...tags, value];
    setTags(next);
    setTagInput('');
    setTagError(null);
    return next;
  }

  function removeTag(tag: string) {
    setTags((current) => current.filter((item) => item !== tag));
    setTagError(null);
  }

  function handleTagKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      addTag(tagInput);
      return;
    }
    if (event.key === 'Backspace' && tagInput.length === 0 && tags.length > 0) {
      setTags((current) => current.slice(0, -1));
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedTitle = title.trim();
    let nextTitleError: string | null = null;
    if (trimmedTitle.length === 0) {
      nextTitleError = 'Enter a task title.';
    } else if (trimmedTitle.length > 200) {
      nextTitleError = 'Task title must be 200 characters or fewer.';
    }
    setTitleError(nextTitleError);
    setFormError(null);

    let finalTags = tags;
    if (tagInput.trim().length > 0) {
      const pendingTag = tagInput.trim();
      if (pendingTag.length > 32) {
        setTagError('Tags must be 32 characters or fewer.');
        return;
      }
      if (!tags.some((tag) => tag.toLocaleLowerCase() === pendingTag.toLocaleLowerCase())) {
        if (tags.length >= 20) {
          setTagError('A task can have at most 20 tags.');
          return;
        }
        finalTags = [...tags, pendingTag];
        setTags(finalTags);
        setTagInput('');
      } else {
        finalTags = tags;
        setTagInput('');
      }
    }

    if (nextTitleError || dateError) {
      return;
    }
    if (files.some((file) => file.size > MAX_ATTACHMENT_BYTES)) {
      setAttachmentError('Attachments must be 5 MB or smaller.');
      return;
    }
    if (totalAttachments > MAX_ATTACHMENTS) {
      setAttachmentError('A task can have at most 5 attachments.');
      return;
    }

    setSaving(true);
    try {
      await onSubmit(
        {
          title: trimmedTitle,
          notes: notes.trim(),
          todoDate,
          dueDate,
          priority,
          progress,
          tags: finalTags,
          files,
          removedAttachmentIds,
        },
        todo,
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
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">
            {todo ? 'Edit Task' : 'New Task'}
          </DialogTitle>
          <DialogDescription>
            {todo
              ? 'Update the details for this task.'
              : 'Add a task to your list.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <FieldGroup className="gap-4">
            <Field data-invalid={titleError ? true : undefined}>
              <FieldLabel htmlFor="todo-title">
                Task Title
                <span aria-hidden="true" className="text-destructive">
                  *
                </span>
                <span className="sr-only"> (Required)</span>
              </FieldLabel>
              <Input
                id="todo-title"
                name="title"
                type="text"
                className="h-10"
                placeholder="Enter a task title"
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value);
                  setTitleError(null);
                  setFormError(null);
                }}
                maxLength={200}
                required
                aria-invalid={titleError ? true : undefined}
                aria-describedby={titleError ? 'todo-title-error' : undefined}
              />
              {titleError && (
                <FieldError id="todo-title-error">{titleError}</FieldError>
              )}
            </Field>

            <Field>
              <FieldLabel htmlFor="todo-notes">Notes</FieldLabel>
              <Textarea
                id="todo-notes"
                name="notes"
                className="min-h-24"
                placeholder="Add optional notes"
                value={notes}
                onChange={(event) => {
                  setNotes(event.target.value);
                  setFormError(null);
                }}
                maxLength={5000}
              />
              {noteLinks.length > 0 && (
                <div className="flex flex-col gap-1">
                  <span className="text-xs font-medium text-muted-foreground">Links</span>
                  <div className="flex flex-col gap-0.5">
                    {noteLinks.map((link) => (
                      <a
                        key={link}
                        href={link}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-start gap-1 break-all text-xs font-medium text-primary underline underline-offset-2 hover:text-primary/80 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <ExternalLinkIcon className="mt-0.5 size-3 shrink-0" />
                        {link}
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={dateError ? true : undefined}>
                <FieldLabel htmlFor="todo-date">Todo Date</FieldLabel>
                <Input
                  id="todo-date"
                  name="todoDate"
                  type="date"
                  className="h-10"
                  value={todoDate}
                  onChange={(event) => {
                    setTodoDate(event.target.value);
                    setFormError(null);
                  }}
                  aria-invalid={dateError ? true : undefined}
                  aria-describedby={dateError ? 'todo-date-error' : undefined}
                />
                {dateError && (
                  <FieldError id="todo-date-error">{dateError}</FieldError>
                )}
              </Field>
              <Field>
                <FieldLabel htmlFor="due-date">Due Date</FieldLabel>
                <Input
                  id="due-date"
                  name="dueDate"
                  type="date"
                  className="h-10"
                  value={dueDate}
                  onChange={(event) => {
                    setDueDate(event.target.value);
                    setFormError(null);
                  }}
                />
              </Field>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="todo-priority">
                  Priority
                  <span aria-hidden="true" className="text-destructive">
                    *
                  </span>
                  <span className="sr-only"> (Required)</span>
                </FieldLabel>
                <Select
                  items={PRIORITY_OPTIONS}
                  value={priority}
                  onValueChange={(value) => {
                    if (isPriority(value)) {
                      setPriority(value);
                    }
                  }}
                >
                  <SelectTrigger id="todo-priority" className="h-10 w-full">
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
              </Field>

              <Field>
                <FieldLabel htmlFor="todo-progress">Progress</FieldLabel>
                <Select
                  items={PROGRESS_OPTIONS}
                  value={progress}
                  onValueChange={(value) => {
                    if (isProgress(value)) {
                      setProgress(value);
                    }
                  }}
                >
                  <SelectTrigger id="todo-progress" className="h-10 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PROGRESS_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>

            <Field data-invalid={tagError ? true : undefined}>
              <FieldLabel htmlFor="todo-tags">Tags</FieldLabel>
              <div className="flex min-h-10 flex-wrap items-center gap-1.5 rounded-lg border border-input bg-transparent px-2 py-1.5 transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30">
                {tags.map((tag) => (
                  <Badge key={tag} variant="secondary" className="h-6 gap-1 pr-1">
                    {tag}
                    <button
                      type="button"
                      onClick={() => removeTag(tag)}
                      aria-label={`Remove ${tag}`}
                      title={`Remove tag ${tag}`}
                      className="rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <XIcon className="size-3" />
                    </button>
                  </Badge>
                ))}
                <input
                  id="todo-tags"
                  name="tags"
                  type="text"
                  value={tagInput}
                  onChange={(event) => {
                    setTagInput(event.target.value);
                    setTagError(null);
                  }}
                  onKeyDown={handleTagKeyDown}
                  onBlur={() => {
                    if (tagInput.trim().length > 0) {
                      addTag(tagInput);
                    }
                  }}
                  placeholder={tags.length === 0 ? 'Add a tag and press Enter' : 'Add another tag'}
                  className="min-w-28 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
                  aria-invalid={tagError ? true : undefined}
                  aria-describedby={tagError ? 'todo-tags-error' : 'todo-tags-help'}
                />
              </div>
              {tagError ? (
                <FieldError id="todo-tags-error">{tagError}</FieldError>
              ) : (
                <FieldDescription id="todo-tags-help">
                  Press Enter or comma to add a tag.
                </FieldDescription>
              )}
            </Field>

            <Field data-invalid={attachmentError ? true : undefined}>
              <FieldLabel htmlFor="todo-attachments">Attachments</FieldLabel>
              <Input
                id="todo-attachments"
                name="attachments"
                type="file"
                multiple
                title="Attach up to 5 files (5 MB each)"
                className="h-auto py-1.5 file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-2.5 file:py-1 file:text-sm file:font-medium file:text-secondary-foreground hover:file:bg-secondary/80"
                onChange={(event) => {
                  handleFilesChange(event.target.files);
                  event.target.value = '';
                }}
                aria-invalid={attachmentError ? true : undefined}
                aria-describedby={
                  attachmentError ? 'todo-attachments-error' : 'todo-attachments-help'
                }
              />
              {attachmentError ? (
                <FieldError id="todo-attachments-error">{attachmentError}</FieldError>
              ) : (
                <FieldDescription id="todo-attachments-help">
                  Attach up to 5 files, 5 MB each.
                </FieldDescription>
              )}

              {(existingAttachments.length > 0 || files.length > 0) && (
                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                  {existingAttachments.map((attachment) => (
                    <li
                      key={attachment.id}
                      className="flex items-center gap-2 rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm"
                    >
                      <PaperclipIcon className="size-3.5 shrink-0 text-muted-foreground" />
                      {todo ? (
                        <a
                          href={attachmentUrl(todo.id, attachment.id)}
                          download={attachment.name}
                          className="min-w-0 flex-1 truncate text-primary hover:underline"
                          title={`Download ${attachment.name}`}
                        >
                          {attachment.name}
                        </a>
                      ) : (
                        <span className="min-w-0 flex-1 truncate">{attachment.name}</span>
                      )}
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {formatFileSize(attachment.size)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setRemovedAttachmentIds((current) => [
                            ...current,
                            attachment.id,
                          ])
                        }
                        aria-label={`Remove attachment ${attachment.name}`}
                        title={`Remove attachment ${attachment.name}`}
                        className="inline-flex size-5 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <XIcon className="size-3.5" />
                      </button>
                    </li>
                  ))}

                  {removedAttachmentIds.map((attachmentId) => {
                    const attachment = todo?.attachments.find(
                      (item) => item.id === attachmentId,
                    );
                    if (!attachment) {
                      return null;
                    }
                    return (
                      <li
                        key={attachment.id}
                        className="flex items-center gap-2 rounded-lg border border-dashed border-border px-2.5 py-1.5 text-sm text-muted-foreground"
                      >
                        <PaperclipIcon className="size-3.5 shrink-0" />
                        <span className="min-w-0 flex-1 truncate line-through">
                          {attachment.name}
                        </span>
                        <span className="shrink-0 text-xs">Will be removed</span>
                        <button
                          type="button"
                          onClick={() => restoreExistingAttachment(attachment.id)}
                          title="Keep this attachment"
                          className="text-xs font-medium text-primary hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          Undo
                        </button>
                      </li>
                    );
                  })}

                  {files.map((file, index) => (
                    <li
                      key={`${file.name}-${file.size}-${index}`}
                      className="flex items-center gap-2 rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm"
                    >
                      <PaperclipIcon className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{file.name}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {formatFileSize(file.size)}
                      </span>
                      <button
                        type="button"
                        onClick={() => removePendingFile(index)}
                        aria-label={`Remove attachment ${file.name}`}
                        title={`Remove attachment ${file.name}`}
                        className="inline-flex size-5 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <XIcon className="size-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Field>

            {formError && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertTitle>Unable to Save Task</AlertTitle>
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
            <Button
              type="submit"
              disabled={saving || !titleFilled || dateError !== null}
            >
              {saving ? 'Saving…' : todo ? 'Save Changes' : 'Create Task'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

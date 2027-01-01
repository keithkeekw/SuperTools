import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { ProjectTask, ProjectTaskStatus } from '@supertools/shared';
import { CircleAlertIcon, PaperclipIcon, XIcon } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
import { projectTaskAttachmentUrl } from '@/api';
import { cn } from '@/lib/utils';
import {
  MAX_PROJECT_ATTACHMENTS,
  MAX_PROJECT_ATTACHMENT_BYTES,
  PROJECT_TASK_STATUS_OPTIONS,
  errorMessage,
  formatFileSize,
} from './project-utils';

export interface ProjectTaskFormValues {
  title: string;
  category: string;
  status: ProjectTaskStatus;
  startDate: string;
  dueDate: string;
  notes: string;
  progress: number;
  isMilestone: boolean;
  dependsOnIds: string[];
  files: File[];
  removedAttachmentIds: string[];
}

interface ProjectTaskDialogProps {
  open: boolean;
  projectId: string;
  task: ProjectTask | null;
  tasks: ProjectTask[];
  onOpenChange: (open: boolean) => void;
  onSubmit: (
    values: ProjectTaskFormValues,
    task: ProjectTask | null,
  ) => Promise<void>;
}

export function ProjectTaskDialog({
  open,
  projectId,
  task,
  tasks,
  onOpenChange,
  onSubmit,
}: ProjectTaskDialogProps) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [categoryOpen, setCategoryOpen] = useState(false);
  const [status, setStatus] = useState<ProjectTaskStatus>('open');
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [progress, setProgress] = useState(0);
  const [isMilestone, setIsMilestone] = useState(false);
  const [dependsOnIds, setDependsOnIds] = useState<string[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [removedAttachmentIds, setRemovedAttachmentIds] = useState<string[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(task?.title ?? '');
    setCategory(task?.category ?? '');
    setCategoryOpen(false);
    setStatus(task?.status ?? 'open');
    setStartDate(task?.startDate ?? '');
    setDueDate(task?.dueDate ?? '');
    setNotes(task?.notes ?? '');
    setProgress(task?.progress ?? 0);
    setIsMilestone(task?.isMilestone ?? false);
    setDependsOnIds(task?.dependsOnIds ?? []);
    setFiles([]);
    setRemovedAttachmentIds([]);
    setAttachmentError(null);
    setFormError(null);
    setSaving(false);
  }, [open, task]);

  const otherTasks = tasks.filter((item) => item.id !== task?.id);
  const categorySuggestions = [
    ...new Set(
      tasks
        .map((item) => item.category?.trim())
        .filter((value): value is string => Boolean(value)),
    ),
  ];
  const categoryQuery = category.trim().toLocaleLowerCase();
  const matchingCategories = categorySuggestions.filter(
    (value) =>
      categoryQuery.length === 0 ||
      value.toLocaleLowerCase().includes(categoryQuery),
  );
  const existingAttachments = (task?.attachments ?? []).filter(
    (attachment) => !removedAttachmentIds.includes(attachment.id),
  );
  const totalAttachments = existingAttachments.length + files.length;

  function handleFilesChange(list: FileList | null) {
    const selected = list ? Array.from(list) : [];
    if (selected.length === 0) return;
    if (selected.some((file) => file.size > MAX_PROJECT_ATTACHMENT_BYTES)) {
      setAttachmentError('Attachments must be 5 MB or smaller.');
      return;
    }
    if (totalAttachments + selected.length > MAX_PROJECT_ATTACHMENTS) {
      setAttachmentError(
        `A task can have at most ${MAX_PROJECT_ATTACHMENTS} attachments.`,
      );
      return;
    }
    setFiles((current) => [...current, ...selected]);
    setAttachmentError(null);
  }

  function handleMilestoneChange(checked: boolean) {
    setIsMilestone(checked);
    if (checked && dueDate.length > 0) {
      setStartDate(dueDate);
    }
  }

  const titleFilled = title.trim().length > 0 && title.trim().length <= 200;
  const dateError =
    !isMilestone && startDate.length > 0 && dueDate.length > 0 && startDate > dueDate
      ? 'Start Date must be on or before Due Date.'
      : null;
  const canSave =
    titleFilled &&
    startDate.length > 0 &&
    dueDate.length > 0 &&
    !dateError &&
    !saving;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setFormError(null);
    try {
      await onSubmit(
        {
          title: title.trim(),
          category: category.trim(),
          status,
          startDate: isMilestone ? dueDate : startDate,
          dueDate,
          notes: notes.trim(),
          progress: Math.min(100, Math.max(0, Math.round(progress))),
          isMilestone,
          dependsOnIds,
          files,
          removedAttachmentIds,
        },
        task,
      );
      onOpenChange(false);
    } catch (submitError) {
      setFormError(errorMessage(submitError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">
            {task ? 'Edit Task' : 'Add Task'}
          </DialogTitle>
          <DialogDescription>
            {task
              ? 'Update task details, progress, dates, and dependencies.'
              : 'Add a task to this project.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <FieldGroup className="gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="project-task-title">
                  Task Title
                  <span aria-hidden="true" className="text-destructive">
                    {' '}*
                  </span>
                </FieldLabel>
                <Input
                  id="project-task-title"
                  value={title}
                  onChange={(event) => {
                    setTitle(event.target.value);
                    setFormError(null);
                  }}
                  maxLength={200}
                  autoComplete="off"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="project-task-category">Category</FieldLabel>
                <div className="relative">
                  <Input
                    id="project-task-category"
                    value={category}
                    onChange={(event) => {
                      setCategory(event.target.value);
                      setCategoryOpen(true);
                    }}
                    onFocus={() => setCategoryOpen(true)}
                    onBlur={() => setCategoryOpen(false)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') {
                        setCategoryOpen(false);
                      }
                    }}
                    placeholder="Select or type a category"
                    maxLength={80}
                    autoComplete="off"
                    role="combobox"
                    aria-expanded={categoryOpen}
                    aria-controls="project-task-category-list"
                    aria-autocomplete="list"
                  />
                  {categoryOpen && matchingCategories.length > 0 && (
                    <div
                      id="project-task-category-list"
                      role="listbox"
                      className="absolute z-50 mt-1 max-h-48 w-full overflow-auto rounded-lg border border-border bg-popover p-1 shadow-md"
                    >
                      {matchingCategories.map((value) => {
                        const selected = category.trim() === value;
                        return (
                          <button
                            key={value}
                            type="button"
                            role="option"
                            aria-selected={selected}
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => {
                              setCategory(value);
                              setCategoryOpen(false);
                            }}
                            className={cn(
                              'flex w-full items-center rounded-md px-2 py-1.5 text-left text-sm transition-colors',
                              selected
                                ? 'bg-primary/10 font-medium text-primary'
                                : 'text-foreground hover:bg-muted',
                            )}
                          >
                            {value}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
                {categorySuggestions.length === 0 && (
                  <FieldDescription>
                    No categories in this project yet. Type a name to create one.
                  </FieldDescription>
                )}
              </Field>
            </div>

            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={isMilestone}
                onChange={(event) => handleMilestoneChange(event.target.checked)}
                className="size-4 accent-primary"
              />
              Milestone task
              <span className="text-xs text-muted-foreground">
                (uses Due Date as a single milestone date)
              </span>
            </label>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={dateError ? true : undefined}>
                <FieldLabel htmlFor="project-task-start">Start Date</FieldLabel>
                <Input
                  id="project-task-start"
                  type="date"
                  value={isMilestone ? dueDate : startDate}
                  disabled={isMilestone}
                  onChange={(event) => {
                    setStartDate(event.target.value);
                    setFormError(null);
                  }}
                />
                {dateError && <FieldError>{dateError}</FieldError>}
              </Field>
              <Field>
                <FieldLabel htmlFor="project-task-due">Due Date</FieldLabel>
                <Input
                  id="project-task-due"
                  type="date"
                  value={dueDate}
                  onChange={(event) => {
                    setDueDate(event.target.value);
                    if (isMilestone) setStartDate(event.target.value);
                    setFormError(null);
                  }}
                />
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor="project-task-status">Status</FieldLabel>
              <Select
                items={PROJECT_TASK_STATUS_OPTIONS}
                value={status}
                onValueChange={(value) => {
                  if (
                    typeof value === 'string' &&
                    PROJECT_TASK_STATUS_OPTIONS.some(
                      (option) => option.value === value,
                    )
                  ) {
                    setStatus(value as ProjectTaskStatus);
                    setFormError(null);
                  }
                }}
              >
                <SelectTrigger id="project-task-status" className="h-10 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PROJECT_TASK_STATUS_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field>
              <FieldLabel htmlFor="project-task-progress">
                Progress: {progress}%
              </FieldLabel>
              <div className="flex items-center gap-3">
                <input
                  id="project-task-progress"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={progress}
                  onChange={(event) => setProgress(Number(event.target.value))}
                  className="h-2 flex-1 accent-primary"
                />
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={progress}
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    if (Number.isFinite(value)) {
                      setProgress(Math.min(100, Math.max(0, value)));
                    }
                  }}
                  className="h-9 w-20"
                  aria-label="Task progress percentage"
                />
              </div>
            </Field>

            <Field>
              <FieldLabel htmlFor="project-task-notes">Notes</FieldLabel>
              <Textarea
                id="project-task-notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                rows={3}
                placeholder="Task notes"
              />
            </Field>

            <Field>
              <FieldLabel>Dependencies</FieldLabel>
              {otherTasks.length === 0 ? (
                <FieldDescription>
                  Add other tasks first to choose dependencies.
                </FieldDescription>
              ) : (
                <div className="max-h-36 overflow-auto rounded-lg border border-border p-2">
                  <div className="flex flex-col gap-1.5">
                    {otherTasks.map((item) => (
                      <label
                        key={item.id}
                        className="flex items-center gap-2 text-sm text-foreground"
                      >
                        <input
                          type="checkbox"
                          checked={dependsOnIds.includes(item.id)}
                          onChange={(event) =>
                            setDependsOnIds((current) =>
                              event.target.checked
                                ? [...current, item.id]
                                : current.filter((id) => id !== item.id),
                            )
                          }
                          className="size-4 accent-primary"
                        />
                        <span className="truncate">{item.title}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
              <FieldDescription>
                This task waits on the selected tasks (finish-to-start).
              </FieldDescription>
            </Field>

            <Field data-invalid={attachmentError ? true : undefined}>
              <FieldLabel htmlFor="project-task-attachments">
                Attachments
              </FieldLabel>
              <Input
                id="project-task-attachments"
                type="file"
                multiple
                className="h-auto py-1.5 file:mr-3 file:rounded-md file:border-0 file:bg-secondary file:px-2.5 file:py-1 file:text-sm file:font-medium file:text-secondary-foreground hover:file:bg-secondary/80"
                onChange={(event) => {
                  handleFilesChange(event.target.files);
                  event.target.value = '';
                }}
              />
              {attachmentError ? (
                <FieldError>{attachmentError}</FieldError>
              ) : (
                <FieldDescription>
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
                      {task ? (
                        <a
                          href={projectTaskAttachmentUrl(
                            projectId,
                            task.id,
                            attachment.id,
                          )}
                          download={attachment.name}
                          className="min-w-0 flex-1 truncate text-primary hover:underline"
                        >
                          {attachment.name}
                        </a>
                      ) : (
                        <span className="min-w-0 flex-1 truncate">
                          {attachment.name}
                        </span>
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
                        className="inline-flex size-5 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <XIcon className="size-3.5" />
                      </button>
                    </li>
                  ))}
                  {files.map((file, index) => (
                    <li
                      key={`${file.name}-${index}`}
                      className="flex items-center gap-2 rounded-lg border border-border bg-muted/20 px-2.5 py-1.5 text-sm"
                    >
                      <PaperclipIcon className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{file.name}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {formatFileSize(file.size)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setFiles((current) =>
                            current.filter((_, itemIndex) => itemIndex !== index),
                          )
                        }
                        aria-label={`Remove file ${file.name}`}
                        className="inline-flex size-5 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <XIcon className="size-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Field>
          </FieldGroup>

          {formError && (
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertTitle>Unable to Save Task</AlertTitle>
              <AlertDescription>{formError}</AlertDescription>
            </Alert>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={!canSave}>
              {saving ? 'Saving…' : task ? 'Save Changes' : 'Create Task'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

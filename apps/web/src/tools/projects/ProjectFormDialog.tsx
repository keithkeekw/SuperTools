import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { Project } from '@supertools/shared';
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
import { Textarea } from '@/components/ui/textarea';
import { projectAttachmentUrl } from '@/api';
import {
  MAX_PROJECT_ATTACHMENTS,
  MAX_PROJECT_ATTACHMENT_BYTES,
  errorMessage,
  formatFileSize,
} from './project-utils';

export interface ProjectFormValues {
  title: string;
  description: string;
  dueDate: string;
  onHold: boolean;
  files: File[];
  removedAttachmentIds: string[];
}

interface ProjectFormDialogProps {
  open: boolean;
  project: Project | null;
  onOpenChange: (open: boolean) => void;
  onSubmit: (values: ProjectFormValues, project: Project | null) => Promise<void>;
}

export function ProjectFormDialog({
  open,
  project,
  onOpenChange,
  onSubmit,
}: ProjectFormDialogProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [onHold, setOnHold] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [removedAttachmentIds, setRemovedAttachmentIds] = useState<string[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(project?.title ?? '');
    setDescription(project?.description ?? '');
    setDueDate(project?.dueDate ?? '');
    setOnHold(project?.status === 'on_hold');
    setFiles([]);
    setRemovedAttachmentIds([]);
    setAttachmentError(null);
    setFormError(null);
    setSaving(false);
  }, [open, project]);

  const existingAttachments = (project?.attachments ?? []).filter(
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
        `A project can have at most ${MAX_PROJECT_ATTACHMENTS} attachments.`,
      );
      return;
    }
    setFiles((current) => [...current, ...selected]);
    setAttachmentError(null);
  }

  const titleFilled = title.trim().length > 0 && title.trim().length <= 200;
  const canSave = titleFilled && dueDate.length > 0 && !saving;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setFormError(null);
    try {
      await onSubmit(
        {
          title: title.trim(),
          description: description.trim(),
          dueDate,
          onHold,
          files,
          removedAttachmentIds,
        },
        project,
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
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">
            {project ? 'Edit Project' : 'Add Project'}
          </DialogTitle>
          <DialogDescription>
            {project
              ? 'Update project details. Status follows task progress unless set On-Hold.'
              : 'Create a project to organize tasks, milestones, and a Gantt timeline.'}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <FieldGroup className="gap-4">
            <Field data-invalid={!titleFilled && title.length > 0 ? true : undefined}>
              <FieldLabel htmlFor="project-title">
                Title
                <span aria-hidden="true" className="text-destructive">
                  {' '}*
                </span>
              </FieldLabel>
              <Input
                id="project-title"
                value={title}
                onChange={(event) => {
                  setTitle(event.target.value);
                  setFormError(null);
                }}
                placeholder="Project title"
                maxLength={200}
                autoComplete="off"
              />
              {!titleFilled && title.length > 0 && (
                <FieldError>Project title is required.</FieldError>
              )}
            </Field>

            <Field>
              <FieldLabel htmlFor="project-due-date">Due Date</FieldLabel>
              <Input
                id="project-due-date"
                type="date"
                value={dueDate}
                onChange={(event) => {
                  setDueDate(event.target.value);
                  setFormError(null);
                }}
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="project-description">Description</FieldLabel>
              <Textarea
                id="project-description"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Project notes or description"
                rows={3}
              />
            </Field>

            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={onHold}
                onChange={(event) => setOnHold(event.target.checked)}
                className="size-4 accent-primary"
              />
              Set project On-Hold
              <span className="text-xs text-muted-foreground">
                (recalculates when tasks change)
              </span>
            </label>

            <Field data-invalid={attachmentError ? true : undefined}>
              <FieldLabel htmlFor="project-attachments">Attachments</FieldLabel>
              <Input
                id="project-attachments"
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
                      {project ? (
                        <a
                          href={projectAttachmentUrl(project.id, attachment.id)}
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
              <AlertTitle>Unable to Save Project</AlertTitle>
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
              {saving
                ? 'Saving…'
                : project
                  ? 'Save Changes'
                  : 'Create Project'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

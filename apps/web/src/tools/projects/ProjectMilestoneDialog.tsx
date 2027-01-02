import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { ProjectMilestone } from '@supertools/shared';
import { WarningCircle } from '@phosphor-icons/react'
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
  FieldGroup,
  FieldLabel,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { errorMessage } from './project-utils';

export interface MilestoneFormValues {
  title: string;
  date: string;
}

export function ProjectMilestoneDialog({
  open,
  milestone,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  milestone: ProjectMilestone | null;
  onOpenChange: (open: boolean) => void;
  onSubmit: (
    values: MilestoneFormValues,
    milestone: ProjectMilestone | null,
  ) => Promise<void>;
}) {
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(milestone?.title ?? '');
    setDate(milestone?.date ?? '');
    setError(null);
    setSaving(false);
  }, [open, milestone]);

  const canSave = title.trim().length > 0 && date.length > 0 && !saving;

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      await onSubmit({ title: title.trim(), date }, milestone);
      onOpenChange(false);
    } catch (submitError) {
      setError(errorMessage(submitError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">
            {milestone ? 'Edit Milestone' : 'Add Milestone'}
          </DialogTitle>
          <DialogDescription>
            Project milestones appear as diamonds on the Gantt chart.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <FieldGroup className="gap-4">
            <Field>
              <FieldLabel htmlFor="project-milestone-title">
                Milestone Title
              </FieldLabel>
              <Input
                id="project-milestone-title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={200}
                autoComplete="off"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="project-milestone-date">Date</FieldLabel>
              <Input
                id="project-milestone-date"
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
              />
            </Field>
          </FieldGroup>
          {error && (
            <Alert variant="destructive">
              <WarningCircle />
              <AlertTitle>Unable to Save Milestone</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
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
              {saving ? 'Saving…' : milestone ? 'Save Changes' : 'Add Milestone'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

import { useState } from 'react';
import type { ProjectTask } from '@supertools/shared';
import { CalendarBlank, CaretDown, Paperclip, PencilSimple, Trash } from '@phosphor-icons/react'
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { cn } from '@/lib/utils';
import { projectTaskAttachmentUrl } from '@/api';
import { ProjectProgress } from './ProjectProgress';
import {
  formatFileSize,
  formatProjectDate,
  projectTaskStatusBadgeClass,
  projectTaskStatusLabel,
} from './project-utils';

export function ProjectTaskGroup({
  projectId,
  category,
  tasks,
  taskById,
  onEditTask,
  onDeleteTask,
}: {
  projectId: string;
  category: string;
  tasks: ProjectTask[];
  taskById: Map<string, ProjectTask>;
  onEditTask: (task: ProjectTask) => void;
  onDeleteTask: (task: ProjectTask) => void;
}) {
  const [open, setOpen] = useState(true);

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="rounded-2xl border border-border bg-card"
    >
      <div className="flex items-center gap-2 px-3 py-2">
        <CollapsibleTrigger
          type="button"
          title={open ? 'Collapse category' : 'Expand category'}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-md text-left transition-colors hover:text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          <CaretDown
            aria-hidden="true"
            className={cn(
              'size-4 shrink-0 text-muted-foreground transition-transform',
              !open && '-rotate-90',
            )}
          />
          <h2 className="m-0 truncate font-heading text-sm font-semibold">
            {category}
          </h2>
          <Badge variant="secondary">{tasks.length}</Badge>
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent>
        <div className="flex flex-col gap-2 px-3 pb-3">
          {tasks.map((task) => (
            <div
              key={task.id}
              className="rounded-lg border border-border bg-background p-2.5"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-medium text-foreground">
                      {task.title}
                    </span>
                    <Badge
                      variant="outline"
                      className={projectTaskStatusBadgeClass(task.status)}
                    >
                      {projectTaskStatusLabel(task.status)}
                    </Badge>
                    {task.isMilestone && (
                      <Badge variant="outline">Milestone</Badge>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <CalendarBlank className="size-3.5" />
                      {formatProjectDate(task.startDate)} →{' '}
                      {formatProjectDate(task.dueDate)}
                    </span>
                    {task.dependsOnIds.length > 0 && (
                      <span>
                        Depends on:{' '}
                        {task.dependsOnIds
                          .map((id) => taskById.get(id)?.title ?? id)
                          .join(', ')}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Edit ${task.title}`}
                    title={`Edit ${task.title}`}
                    onClick={() => onEditTask(task)}
                  >
                    <PencilSimple />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Delete ${task.title}`}
                    title={`Delete ${task.title}`}
                    className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => onDeleteTask(task)}
                  >
                    <Trash />
                  </Button>
                </div>
              </div>
              <ProjectProgress value={task.progress} className="mt-2 w-full" />
              {task.notes && (
                <p className="m-0 mt-1.5 whitespace-pre-wrap text-sm text-muted-foreground">
                  {task.notes}
                </p>
              )}
              {task.attachments.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {task.attachments.map((attachment) => (
                    <a
                      key={attachment.id}
                      href={projectTaskAttachmentUrl(
                        projectId,
                        task.id,
                        attachment.id,
                      )}
                      download={attachment.name}
                      className="inline-flex max-w-64 items-center gap-1.5 rounded-full border border-border bg-muted/30 px-2.5 py-1 text-xs text-primary hover:bg-muted"
                      title={`Download ${attachment.name}`}
                    >
                      <Paperclip className="size-3 shrink-0" />
                      <span className="truncate">{attachment.name}</span>
                      <span className="text-muted-foreground">
                        {formatFileSize(attachment.size)}
                      </span>
                    </a>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

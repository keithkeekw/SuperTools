import { useState } from 'react';
import type { ReactNode } from 'react';
import type {
  ProjectDetail,
  ProjectTask,
  ProjectTaskStatus,
} from '@supertools/shared';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import {
  CalendarRangeIcon,
  GripVerticalIcon,
  PaperclipIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { ProjectProgress } from './ProjectProgress';
import {
  UNCATEGORIZED_LABEL,
  formatProjectDate,
} from './project-utils';

interface KanbanColumnDefinition {
  id: ProjectTaskStatus;
  title: string;
  emptyLabel: string;
  dotClass: string;
  matches: (task: ProjectTask) => boolean;
}

const KANBAN_COLUMNS: KanbanColumnDefinition[] = [
  {
    id: 'open',
    title: 'Open',
    emptyLabel: 'No open tasks',
    dotClass: 'bg-muted-foreground',
    matches: (task) => task.status === 'open',
  },
  {
    id: 'ongoing',
    title: 'On-Going',
    emptyLabel: 'No on-going tasks',
    dotClass: 'bg-primary',
    matches: (task) => task.status === 'ongoing',
  },
  {
    id: 'on_hold',
    title: 'On-Hold',
    emptyLabel: 'No on-hold tasks',
    dotClass: 'bg-warning',
    matches: (task) => task.status === 'on_hold',
  },
  {
    id: 'pending',
    title: 'Pending',
    emptyLabel: 'No pending tasks',
    dotClass: 'bg-slate-400',
    matches: (task) => task.status === 'pending',
  },
  {
    id: 'completed',
    title: 'Completed',
    emptyLabel: 'No completed tasks',
    dotClass: 'bg-success',
    matches: (task) => task.status === 'completed',
  },
];

function KanbanCardFace({
  task,
  dragHandle,
  onEdit,
  onDelete,
  overlay = false,
}: {
  task: ProjectTask;
  dragHandle?: ReactNode;
  onEdit?: (task: ProjectTask) => void;
  onDelete?: (task: ProjectTask) => void;
  overlay?: boolean;
}) {
  return (
    <Card
      size="sm"
      className={cn('gap-2 py-3', overlay && 'shadow-lg ring-primary/30')}
    >
      <CardContent className="flex flex-col gap-2 px-3">
        <div className="flex items-start gap-1.5">
          {dragHandle}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              {!overlay && onEdit ? (
                <button
                  type="button"
                  onClick={() => onEdit(task)}
                  className="rounded-sm text-left text-sm font-medium text-foreground transition-colors hover:text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {task.title}
                </button>
              ) : (
                <span className="text-sm font-medium text-foreground">
                  {task.title}
                </span>
              )}
              {task.isMilestone && (
                <Badge variant="outline" className="h-5">
                  Milestone
                </Badge>
              )}
              {task.attachments.length > 0 && (
                <span
                  className="inline-flex items-center gap-0.5 text-xs text-muted-foreground"
                  title={`${task.attachments.length} attachment${task.attachments.length === 1 ? '' : 's'}`}
                >
                  <PaperclipIcon className="size-3" />
                  {task.attachments.length}
                </span>
              )}
            </div>
            {task.notes && (
              <p className="m-0 mt-1 line-clamp-2 text-xs text-muted-foreground">
                {task.notes}
              </p>
            )}
          </div>
          {!overlay && onEdit && onDelete && (
            <div className="flex shrink-0 items-center">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Edit ${task.title}`}
                title={`Edit ${task.title}`}
                onClick={() => onEdit(task)}
              >
                <PencilIcon />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Delete ${task.title}`}
                title={`Delete ${task.title}`}
                className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                onClick={() => onDelete(task)}
              >
                <Trash2Icon />
              </Button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pl-6">
          <Badge variant="secondary" className="h-5">
            {task.category ?? UNCATEGORIZED_LABEL}
          </Badge>
          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <CalendarRangeIcon className="size-3.5" />
            {formatProjectDate(task.dueDate)}
          </span>
        </div>
        <div className="pl-6">
          <ProjectProgress value={task.progress} />
        </div>
      </CardContent>
    </Card>
  );
}

function DraggableKanbanCard({
  task,
  onEdit,
  onDelete,
}: {
  task: ProjectTask;
  onEdit: (task: ProjectTask) => void;
  onDelete: (task: ProjectTask) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    isDragging,
  } = useDraggable({ id: `task:${task.id}` });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Translate.toString(transform),
        opacity: isDragging ? 0.35 : undefined,
      }}
    >
      <KanbanCardFace
        task={task}
        onEdit={onEdit}
        onDelete={onDelete}
        dragHandle={
          <button
            type="button"
            {...attributes}
            {...listeners}
            aria-label={`Move ${task.title}`}
            title="Drag to change progress column"
            className="-ml-1 inline-flex size-6 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing"
          >
            <GripVerticalIcon className="size-4" />
          </button>
        }
      />
    </div>
  );
}

function KanbanColumn({
  column,
  tasks,
  onEdit,
  onDelete,
}: {
  column: KanbanColumnDefinition;
  tasks: ProjectTask[];
  onEdit: (task: ProjectTask) => void;
  onDelete: (task: ProjectTask) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: column.id });

  return (
    <div
      ref={setNodeRef}
      data-kanban-column={column.id}
      className="min-w-0"
    >
      <Card
        className={cn(
          'gap-3 py-3 ring-1 transition-colors',
          isOver ? 'bg-accent/30 ring-primary' : 'ring-foreground/10',
        )}
      >
        <CardHeader className="flex flex-row items-center justify-between gap-2 px-3">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={cn('size-2 rounded-full', column.dotClass)}
            />
            <CardTitle className="text-base font-semibold">
              {column.title}
            </CardTitle>
            <Badge variant="secondary">{tasks.length}</Badge>
          </div>
        </CardHeader>
        <CardContent className="min-h-24 px-3">
          <div className="flex flex-col gap-2">
            {tasks.length === 0 ? (
              <div className="flex min-h-24 items-center justify-center rounded-xl border border-dashed border-border px-3 text-center text-sm text-muted-foreground">
                {column.emptyLabel}
              </div>
            ) : (
              tasks.map((task) => (
                <DraggableKanbanCard
                  key={task.id}
                  task={task}
                  onEdit={onEdit}
                  onDelete={onDelete}
                />
              ))
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export function ProjectKanban({
  project,
  onUpdateTaskStatus,
  onEditTask,
  onDeleteTask,
  onAddTask,
}: {
  project: ProjectDetail;
  onUpdateTaskStatus: (taskId: string, status: ProjectTaskStatus) => Promise<void>;
  onEditTask: (task: ProjectTask) => void;
  onDeleteTask: (task: ProjectTask) => void;
  onAddTask: () => void;
}) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const activeTask = activeId
    ? (project.tasks.find((task) => `task:${task.id}` === activeId) ?? null)
    : null;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 150, tolerance: 6 },
    }),
  );

  function handleDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id));
  }

  function handleDragEnd(event: DragEndEvent) {
    const activeCardId = String(event.active.id);
    const overId = event.over ? String(event.over.id) : null;
    setActiveId(null);
    if (!overId) return;
    const task = project.tasks.find((item) => `task:${item.id}` === activeCardId);
    const column = KANBAN_COLUMNS.find((item) => item.id === overId);
    if (!task || !column || task.status === column.id) return;
    void onUpdateTaskStatus(task.id, column.id);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="m-0 text-sm text-muted-foreground">
          Drag task cards between columns to update task status.
        </p>
        <Button type="button" size="sm" onClick={onAddTask}>
          <PlusIcon data-icon="inline-start" />
          Add Task
        </Button>
      </div>

      {project.tasks.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-8 text-center">
          <p className="m-0 mb-3 text-sm text-muted-foreground">
            No tasks yet. Add a task to start tracking progress.
          </p>
          <Button type="button" size="sm" onClick={onAddTask}>
            <PlusIcon data-icon="inline-start" />
            Add Task
          </Button>
        </div>
      ) : (
        <DndContext
          sensors={sensors}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragCancel={() => setActiveId(null)}
        >
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
            {KANBAN_COLUMNS.map((column) => (
              <KanbanColumn
                key={column.id}
                column={column}
                tasks={project.tasks.filter(column.matches)}
                onEdit={onEditTask}
                onDelete={onDeleteTask}
              />
            ))}
          </div>
          <DragOverlay>
            {activeTask ? (
              <KanbanCardFace task={activeTask} overlay />
            ) : null}
          </DragOverlay>
        </DndContext>
      )}
    </div>
  );
}

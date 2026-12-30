import { useState } from 'react';
import type { ReactNode } from 'react';
import type { Todo, TodoProgress } from '@supertools/shared';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  CalendarDaysIcon,
  GripVerticalIcon,
  ListTodoIcon,
  PencilIcon,
  PlusIcon,
  SearchXIcon,
  Trash2Icon,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { TodoAttachmentCount } from './TodoAttachmentCount';
import { NotesWithLinks } from './TodoNotes';
import {
  PRIORITY_OPTIONS,
  PROGRESS_OPTIONS,
  formatDisplayDate,
  isOverdue,
  priorityBadgeClass,
  progressDotClass,
  progressLabel,
  replaceVisibleSlots,
  type TodoSort,
} from './todo-utils';

interface TodoBoardProps {
  todos: Todo[];
  allTodos: Todo[];
  sort: TodoSort;
  onToggleStatus: (todo: Todo) => void;
  onEdit: (todo: Todo) => void;
  onDelete: (todo: Todo) => void;
  onReorder: (ids: string[]) => void;
  onMoveProgress: (
    taskId: string,
    targetProgress: TodoProgress,
    orderedIds: string[],
  ) => void;
  hasAnyTodos: boolean;
  hasCompletedTodos?: boolean;
  hasActiveFilters: boolean;
  onNewTask: () => void;
  onClearFilters: () => void;
}

function CardFace({
  todo,
  dragHandle,
  onToggleStatus,
  onEdit,
  onDelete,
  overlay = false,
}: {
  todo: Todo;
  dragHandle?: ReactNode;
  onToggleStatus?: (todo: Todo) => void;
  onEdit?: (todo: Todo) => void;
  onDelete?: (todo: Todo) => void;
  overlay?: boolean;
}) {
  const done = todo.status === 'done';
  const overdue = isOverdue(todo);
  const priorityLabel =
    PRIORITY_OPTIONS.find((option) => option.value === todo.priority)?.label ??
    todo.priority;

  return (
    <Card size="sm" className={done ? 'bg-muted/40' : 'bg-background'}>
      <CardContent className="flex flex-col gap-2 px-3">
        <div className="flex items-start gap-1.5">
          {dragHandle}
          {!overlay && onToggleStatus && (
            <Checkbox
              checked={done}
              onCheckedChange={() => onToggleStatus(todo)}
              aria-label={done ? `Mark ${todo.title} as active` : `Mark ${todo.title} as done`}
              title={done ? 'Mark task as active' : 'Mark task as done'}
              className="mt-0.5 shrink-0"
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1">
              {!overlay && onEdit ? (
                <button
                  type="button"
                  onClick={() => onEdit(todo)}
                  title={`Edit task: ${todo.title}`}
                  className={`rounded-sm text-left transition-colors hover:text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring ${
                    done
                      ? 'text-sm font-medium text-muted-foreground line-through decoration-muted-foreground/50'
                      : 'text-sm font-medium text-foreground'
                  }`}
                >
                  {todo.title}
                </button>
              ) : (
                <p
                  className={
                    done
                      ? 'm-0 text-sm font-medium text-muted-foreground line-through decoration-muted-foreground/50'
                      : 'm-0 text-sm font-medium text-foreground'
                  }
                >
                  {todo.title}
                </p>
              )}
              <TodoAttachmentCount count={todo.attachments.length} />
            </div>
            {todo.notes && (
              <p className="m-0 mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                <NotesWithLinks text={todo.notes} />
              </p>
            )}
          </div>
          {!overlay && onEdit && onDelete && (
            <div className="flex shrink-0 items-center">
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Edit ${todo.title}`}
                title="Edit Task"
                onClick={() => onEdit(todo)}
              >
                <PencilIcon />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Delete ${todo.title}`}
                title="Delete Task"
                onClick={() => onDelete(todo)}
                className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2Icon />
              </Button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pl-7">
          <Badge
            variant="outline"
            className={priorityBadgeClass(todo.priority)}
            title={`Priority: ${priorityLabel}`}
          >
            {priorityLabel}
          </Badge>
          {todo.dueDate && (
              <span
                className={`inline-flex items-center gap-1 text-xs ${
                  overdue ? 'font-medium text-destructive' : 'text-muted-foreground'
                }`}
              >
                <CalendarDaysIcon className="size-3.5" />
                {formatDisplayDate(todo.dueDate)}
                {overdue && ' (Overdue)'}
              </span>
            )}
          {todo.tags.map((tag) => (
            <Badge key={tag} variant="secondary" title={tag}>
              {tag}
            </Badge>
          ))}
        </div>

      </CardContent>
    </Card>
  );
}

function SortableTodoCard({
  todo,
  draggable,
  onToggleStatus,
  onEdit,
  onDelete,
}: {
  todo: Todo;
  draggable: boolean;
  onToggleStatus: (todo: Todo) => void;
  onEdit: (todo: Todo) => void;
  onDelete: (todo: Todo) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: todo.id, disabled: !draggable });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.35 : undefined,
      }}
    >
      <CardFace
        todo={todo}
        onToggleStatus={onToggleStatus}
        onEdit={onEdit}
        onDelete={onDelete}
        dragHandle={
          <button
            type="button"
            {...(draggable ? attributes : {})}
            {...(draggable ? listeners : {})}
            disabled={!draggable}
            aria-label={`Reorder ${todo.title}`}
            title={draggable ? 'Drag to reorder' : 'Switch to Manual sort to reorder'}
            className="-ml-1 inline-flex size-6 shrink-0 touch-none items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-35 aria-disabled:cursor-not-allowed aria-disabled:opacity-35 cursor-grab active:cursor-grabbing"
          >
            <GripVerticalIcon className="size-4" />
          </button>
        }
      />
    </div>
  );
}

function BoardColumn({
  progress,
  todos,
  draggable,
  onToggleStatus,
  onEdit,
  onDelete,
}: {
  progress: TodoProgress;
  todos: Todo[];
  draggable: boolean;
  onToggleStatus: (todo: Todo) => void;
  onEdit: (todo: Todo) => void;
  onDelete: (todo: Todo) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `progress:${progress}` });

  return (
    <div ref={setNodeRef}>
      <Card
        className={`gap-3 py-3 ring-1 transition-colors ${
          draggable && isOver ? 'bg-accent/30 ring-primary' : 'ring-foreground/10'
        }`}
      >
        <CardHeader className="flex flex-row items-center justify-between gap-2 px-3">
          <div className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={`size-2 rounded-full ${progressDotClass(progress)}`}
            />
            <CardTitle className="text-base font-semibold">
              {progressLabel(progress)}
            </CardTitle>
            <Badge variant="secondary">{todos.length}</Badge>
          </div>
        </CardHeader>

        <CardContent className="min-h-24 px-3">
          <SortableContext
            items={todos.map((todo) => todo.id)}
            strategy={verticalListSortingStrategy}
          >
            <div className="flex flex-col gap-2">
              {todos.length === 0 ? (
                <div className="flex min-h-24 items-center justify-center rounded-xl border border-dashed border-border px-3 text-center text-sm text-muted-foreground">
                  No {progressLabel(progress)} Tasks
                </div>
              ) : (
                todos.map((todo) => (
                  <SortableTodoCard
                    key={todo.id}
                    todo={todo}
                    draggable={draggable}
                    onToggleStatus={onToggleStatus}
                    onEdit={onEdit}
                    onDelete={onDelete}
                  />
                ))
              )}
            </div>
          </SortableContext>
        </CardContent>
      </Card>
    </div>
  );
}

export function TodoBoard({
  todos,
  allTodos,
  sort,
  onToggleStatus,
  onEdit,
  onDelete,
  onReorder,
  onMoveProgress,
  hasAnyTodos,
  hasCompletedTodos = false,
  hasActiveFilters,
  onNewTask,
  onClearFilters,
}: TodoBoardProps) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const draggable = sort.key === 'manual';
  const activeTodo = activeId
    ? allTodos.find((todo) => todo.id === activeId) ?? null
    : null;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function handleDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id));
  }

  function handleDragEnd(event: DragEndEvent) {
    const activeCardId = String(event.active.id);
    const overId = event.over ? String(event.over.id) : null;
    setActiveId(null);

    if (!draggable || !overId || activeCardId === overId) {
      return;
    }

    const task = allTodos.find((todo) => todo.id === activeCardId);
    if (!task) {
      return;
    }

    const allIds = allTodos.map((todo) => todo.id);
    const visibleColumnIds = (progress: TodoProgress) =>
      todos.filter((todo) => todo.progress === progress).map((todo) => todo.id);

    if (overId.startsWith('progress:')) {
      const targetProgress = overId.slice('progress:'.length) as TodoProgress;
      if (targetProgress === task.progress) {
        const columnIds = visibleColumnIds(task.progress);
        const oldIndex = columnIds.indexOf(task.id);
        if (oldIndex < 0 || oldIndex === columnIds.length - 1) {
          return;
        }
        const nextColumnIds = arrayMove(columnIds, oldIndex, columnIds.length - 1);
        onReorder(replaceVisibleSlots(allIds, columnIds, nextColumnIds));
      } else {
        const withoutTask = allIds.filter((id) => id !== task.id);
        onMoveProgress(task.id, targetProgress, [...withoutTask, task.id]);
      }
      return;
    }

    const overTodo = allTodos.find((todo) => todo.id === overId);
    if (!overTodo) {
      return;
    }

    if (overTodo.progress === task.progress) {
      if (overTodo.id === task.id) {
        return;
      }
      const columnIds = visibleColumnIds(task.progress);
      const oldIndex = columnIds.indexOf(task.id);
      const newIndex = columnIds.indexOf(overTodo.id);
      if (oldIndex < 0 || newIndex < 0) {
        return;
      }
      const nextColumnIds = arrayMove(columnIds, oldIndex, newIndex);
      onReorder(replaceVisibleSlots(allIds, columnIds, nextColumnIds));
    } else {
      const withoutTask = allIds.filter((id) => id !== task.id);
      const overIndex = withoutTask.indexOf(overTodo.id);
      const insertionIndex = overIndex < 0 ? withoutTask.length : overIndex;
      const nextAllIds = [
        ...withoutTask.slice(0, insertionIndex),
        task.id,
        ...withoutTask.slice(insertionIndex),
      ];
      onMoveProgress(task.id, overTodo.progress, nextAllIds);
    }
  }

  if (todos.length === 0) {
    return (
      <div className="rounded-2xl border border-border bg-card">
        <div className="mx-auto flex max-w-sm flex-col items-center gap-2 px-4 py-16 text-center">
          {hasAnyTodos ? (
            <>
              <SearchXIcon className="size-9 text-muted-foreground" strokeWidth={1.5} />
              <p className="m-0 text-base font-semibold text-foreground">No Tasks Found</p>
              <p className="m-0 text-sm text-muted-foreground">
                Try adjusting your search or filters.
              </p>
              {hasActiveFilters && (
                <Button type="button" variant="outline" size="sm" className="mt-2" onClick={onClearFilters}>
                  Clear Filters
                </Button>
              )}
            </>
          ) : hasCompletedTodos ? (
            <>
              <ListTodoIcon className="size-9 text-muted-foreground" strokeWidth={1.5} />
              <p className="m-0 text-base font-semibold text-foreground">No Active Tasks</p>
              <p className="m-0 text-sm text-muted-foreground">
                Completed tasks are in the Logbook.
              </p>
            </>
          ) : (
            <>
              <ListTodoIcon className="size-9 text-muted-foreground" strokeWidth={1.5} />
              <p className="m-0 text-base font-semibold text-foreground">No Tasks Yet</p>
              <p className="m-0 text-sm text-muted-foreground">
                Create your first task to get started.
              </p>
              <Button type="button" size="sm" className="mt-2" onClick={onNewTask}>
                <PlusIcon />
                New Task
              </Button>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={() => setActiveId(null)}
    >
      <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-4">
        {PROGRESS_OPTIONS.map((option) => (
          <BoardColumn
            key={option.value}
            progress={option.value}
            todos={todos.filter((todo) => todo.progress === option.value)}
            draggable={draggable}
            onToggleStatus={onToggleStatus}
            onEdit={onEdit}
            onDelete={onDelete}
          />
        ))}
      </div>

      <DragOverlay>
        {activeTodo ? (
          <div className="w-72 rotate-1">
            <CardFace todo={activeTodo} overlay />
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

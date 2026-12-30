import type { CSSProperties } from 'react';
import type { Todo } from '@supertools/shared';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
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
  ArrowDownIcon,
  ArrowUpIcon,
  BookCheckIcon,
  ChevronsUpDownIcon,
  GripVerticalIcon,
  ListTodoIcon,
  PencilIcon,
  PlusIcon,
  SearchXIcon,
  Trash2Icon,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { TodoAttachmentCount } from './TodoAttachmentCount';
import {
  PRIORITY_OPTIONS,
  formatDisplayDate,
  isOverdue,
  priorityBadgeClass,
  progressBadgeClass,
  progressLabel,
  replaceVisibleSlots,
  type TodoSort,
  type TodoSortKey,
} from './todo-utils';

type SortableColumn = Exclude<TodoSortKey, 'manual'>;

interface TodoTableProps {
  todos: Todo[];
  allTodos: Todo[];
  mode?: 'tasks' | 'logbook';
  sort: TodoSort;
  onSort: (column: SortableColumn) => void;
  onToggleStatus: (todo: Todo) => void;
  onEdit: (todo: Todo) => void;
  onDelete: (todo: Todo) => void;
  onReorder: (ids: string[]) => void;
  hasAnyTodos: boolean;
  hasCompletedTodos?: boolean;
  hasActiveFilters: boolean;
  onNewTask: () => void;
  onClearFilters: () => void;
}

function SortHeader({
  label,
  column,
  sort,
  onSort,
  className,
}: {
  label: string;
  column: SortableColumn;
  sort: TodoSort;
  onSort: (column: SortableColumn) => void;
  className?: string;
}) {
  const active = sort.key === column;
  const ariaSort = active ? (sort.direction === 'asc' ? 'ascending' : 'descending') : 'none';

  return (
    <TableHead aria-sort={ariaSort} className={className}>
      <button
        type="button"
        onClick={() => onSort(column)}
        title={`Sort by ${label}${
          active
            ? sort.direction === 'asc'
              ? ' descending'
              : ' ascending'
            : ' ascending'
        }`}
        className="inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
      >
        {label}
        {active ? (
          sort.direction === 'asc' ? (
            <ArrowUpIcon className="size-3.5" />
          ) : (
            <ArrowDownIcon className="size-3.5" />
          )
        ) : (
          <ChevronsUpDownIcon className="size-3.5 text-muted-foreground" />
        )}
      </button>
    </TableHead>
  );
}

function PriorityBadge({ todo }: { todo: Todo }) {
  const label =
    PRIORITY_OPTIONS.find((option) => option.value === todo.priority)?.label ??
    todo.priority;

  return (
    <Badge
      variant="outline"
      className={priorityBadgeClass(todo.priority)}
      title={`Priority: ${label}`}
    >
      {label}
    </Badge>
  );
}

function SortableTodoRow({
  todo,
  draggable,
  showDragHandle,
  showCompletedDate,
  onToggleStatus,
  onEdit,
  onDelete,
}: {
  todo: Todo;
  draggable: boolean;
  showDragHandle: boolean;
  showCompletedDate: boolean;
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

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.55 : undefined,
    position: 'relative',
    zIndex: isDragging ? 10 : undefined,
  };

  const done = todo.status === 'done';
  const overdue = isOverdue(todo);

  return (
    <TableRow
      ref={setNodeRef}
      style={style}
      className={done ? 'bg-muted/30 text-muted-foreground' : undefined}
      data-state={isDragging ? 'selected' : undefined}
    >
      {showDragHandle && (
        <TableCell className="w-9 pr-0">
          <button
            type="button"
            {...(draggable ? attributes : {})}
            {...(draggable ? listeners : {})}
            disabled={!draggable}
            aria-label={`Reorder ${todo.title}`}
            title={draggable ? 'Drag to reorder' : 'Switch to Manual sort to reorder'}
            className="inline-flex size-7 touch-none items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-35 aria-disabled:cursor-not-allowed aria-disabled:opacity-35 cursor-grab active:cursor-grabbing"
          >
            <GripVerticalIcon className="size-4" />
          </button>
        </TableCell>
      )}

      <TableCell className="w-10">
        <Checkbox
          checked={done}
          onCheckedChange={() => onToggleStatus(todo)}
          aria-label={done ? `Mark ${todo.title} as active` : `Mark ${todo.title} as done`}
          title={done ? 'Mark task as active' : 'Mark task as done'}
        />
      </TableCell>

      <TableCell className="min-w-64 whitespace-normal">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onEdit(todo)}
            title={`Edit task: ${todo.title}`}
            className={`rounded-sm text-left transition-colors hover:text-primary focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring ${
              done
                ? 'text-sm line-through decoration-muted-foreground/50'
                : 'text-sm font-medium text-foreground'
            }`}
          >
            {todo.title}
          </button>
          <TodoAttachmentCount count={todo.attachments.length} />
        </div>
      </TableCell>

      <TableCell className="text-sm text-muted-foreground">
        {formatDisplayDate(todo.todoDate)}
      </TableCell>

      <TableCell className={overdue ? 'text-sm font-medium text-destructive' : 'text-sm text-muted-foreground'}>
        {formatDisplayDate(todo.dueDate)}
        {overdue && <span className="ml-1.5 text-xs">(Overdue)</span>}
      </TableCell>

      <TableCell>
        <PriorityBadge todo={todo} />
      </TableCell>

      <TableCell>
        <Badge
          variant="outline"
          className={progressBadgeClass(todo.progress)}
          title={`Progress: ${progressLabel(todo.progress)}`}
        >
          {progressLabel(todo.progress)}
        </Badge>
      </TableCell>

      <TableCell className="w-24 max-w-28 whitespace-normal">
        {todo.tags.length === 0 ? (
          <span className="text-muted-foreground/60">—</span>
        ) : (
          <div className="flex flex-wrap gap-1">
            {todo.tags.map((tag) => (
              <Badge
                key={tag}
                variant="secondary"
                className="max-w-full truncate"
                title={tag}
              >
                {tag}
              </Badge>
            ))}
          </div>
        )}
      </TableCell>

      {showCompletedDate && (
        <TableCell className="text-sm text-muted-foreground">
          {todo.completedAt ? formatDisplayDate(todo.completedAt.slice(0, 10)) : '—'}
        </TableCell>
      )}

      <TableCell>
        <div className="flex items-center justify-end gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Edit ${todo.title}`}
            title="Edit Task"
            onClick={() => onEdit(todo)}
          >
            <PencilIcon />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Delete ${todo.title}`}
            title="Delete Task"
            onClick={() => onDelete(todo)}
            className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2Icon />
          </Button>
        </div>
      </TableCell>
    </TableRow>
  );
}

export function TodoTable({
  todos,
  allTodos,
  mode = 'tasks',
  sort,
  onSort,
  onToggleStatus,
  onEdit,
  onDelete,
  onReorder,
  hasAnyTodos,
  hasCompletedTodos = false,
  hasActiveFilters,
  onNewTask,
  onClearFilters,
}: TodoTableProps) {
  const isLogbook = mode === 'logbook';
  const draggable = sort.key === 'manual' && !isLogbook;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function handleDragEnd(event: DragEndEvent) {
    const { active, over } = event;
    if (!draggable || !over || active.id === over.id) {
      return;
    }

    const visibleIds = todos.map((todo) => todo.id);
    const oldIndex = visibleIds.indexOf(String(active.id));
    const newIndex = visibleIds.indexOf(String(over.id));
    if (oldIndex < 0 || newIndex < 0) {
      return;
    }

    const reorderedVisible = arrayMove(visibleIds, oldIndex, newIndex);
    const allIds = allTodos.map((todo) => todo.id);
    const nextAllIds = replaceVisibleSlots(allIds, visibleIds, reorderedVisible);
    onReorder(nextAllIds);
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={handleDragEnd}
    >
      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              {!isLogbook && (
                <TableHead className="w-9 pr-0">
                  <span className="sr-only">Reorder</span>
                </TableHead>
              )}
              <TableHead className="w-10">
                <span className="sr-only">Done</span>
              </TableHead>
              <SortHeader
                label="Task Title"
                column="title"
                sort={sort}
                onSort={onSort}
                className="w-1/3 min-w-64"
              />
              <SortHeader label="Todo Date" column="todoDate" sort={sort} onSort={onSort} />
              <SortHeader label="Due Date" column="dueDate" sort={sort} onSort={onSort} />
              <SortHeader label="Priority" column="priority" sort={sort} onSort={onSort} />
              <TableHead>
                <span className="text-sm font-semibold text-foreground">Progress</span>
              </TableHead>
              <TableHead className="w-24">
                <span className="text-sm font-semibold text-foreground">Tags</span>
              </TableHead>
              {isLogbook && (
                <TableHead>
                  <span className="text-sm font-semibold text-foreground">
                    Completed Date
                  </span>
                </TableHead>
              )}
              <TableHead className="text-right">
                <span className="text-sm font-semibold text-foreground">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>

          <SortableContext
            items={todos.map((todo) => todo.id)}
            strategy={verticalListSortingStrategy}
          >
            <TableBody>
              {todos.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={9} className="py-14 text-center whitespace-normal">
                    {hasAnyTodos ? (
                      <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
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
                      </div>
                    ) : isLogbook ? (
                      <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
                        <BookCheckIcon className="size-9 text-muted-foreground" strokeWidth={1.5} />
                        <p className="m-0 text-base font-semibold text-foreground">
                          No Completed Tasks Yet
                        </p>
                        <p className="m-0 text-sm text-muted-foreground">
                          Tasks you mark as done will appear in the Logbook.
                        </p>
                      </div>
                    ) : hasCompletedTodos ? (
                      <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
                        <ListTodoIcon className="size-9 text-muted-foreground" strokeWidth={1.5} />
                        <p className="m-0 text-base font-semibold text-foreground">No Active Tasks</p>
                        <p className="m-0 text-sm text-muted-foreground">
                          Completed tasks are in the Logbook.
                        </p>
                      </div>
                    ) : (
                      <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
                        <ListTodoIcon className="size-9 text-muted-foreground" strokeWidth={1.5} />
                        <p className="m-0 text-base font-semibold text-foreground">No Tasks Yet</p>
                        <p className="m-0 text-sm text-muted-foreground">
                          Create your first task to get started.
                        </p>
                        <Button type="button" size="sm" className="mt-2" onClick={onNewTask}>
                          <PlusIcon />
                          New Task
                        </Button>
                      </div>
                    )}
                  </TableCell>
                </TableRow>
              ) : (
                todos.map((todo) => (
                  <SortableTodoRow
                    key={todo.id}
                    todo={todo}
                    draggable={draggable}
                    showDragHandle={!isLogbook}
                    showCompletedDate={isLogbook}
                    onToggleStatus={onToggleStatus}
                    onEdit={onEdit}
                    onDelete={onDelete}
                  />
                ))
              )}
            </TableBody>
          </SortableContext>
        </Table>
      </div>
    </DndContext>
  );
}

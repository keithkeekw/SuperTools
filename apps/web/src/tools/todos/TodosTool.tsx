import { useEffect, useMemo, useState } from 'react';
import type {
  CreateTodoRequest,
  Todo,
  TodoPriority,
  UpdateTodoRequest,
} from '@supertools/shared';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  BookCheckIcon,
  CircleAlertIcon,
  Columns3Icon,
  ListTodoIcon,
  PlusIcon,
  SearchIcon,
  Table2Icon,
  XIcon,
} from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { TodoBoard } from './TodoBoard';
import { TodoDeleteDialog } from './TodoDeleteDialog';
import { TodoDialog, type TodoFormValues } from './TodoDialog';
import { TodoTable } from './TodoTable';
import {
  PRIORITY_OPTIONS,
  fileToBase64,
  filterAndSortTodos,
  type PriorityFilter,
  type TodoSort,
  type TodoSortKey,
  type TodoView,
} from './todo-utils';
import { useTodos } from './useTodos';

const SORT_OPTIONS: { value: TodoSortKey; label: string }[] = [
  { value: 'manual', label: 'Manual' },
  { value: 'title', label: 'Task Title' },
  { value: 'todoDate', label: 'Todo Date' },
  { value: 'dueDate', label: 'Due Date' },
  { value: 'priority', label: 'Priority' },
];

const PRIORITY_FILTER_OPTIONS: { value: PriorityFilter; label: string }[] = [
  { value: 'all', label: 'All Priorities' },
  ...PRIORITY_OPTIONS,
];

function isPriority(value: unknown): value is TodoPriority {
  return value === 'high' || value === 'medium' || value === 'low';
}

function isSortKey(value: unknown): value is TodoSortKey {
  return (
    value === 'manual' ||
    value === 'title' ||
    value === 'todoDate' ||
    value === 'dueDate' ||
    value === 'priority'
  );
}

export default function TodosTool() {
  const {
    todos,
    status,
    error,
    mutationError,
    clearMutationError,
    reload,
    addTodo,
    editTodo,
    removeTodo,
    toggleStatus,
    reorder,
    moveProgress,
  } = useTodos();

  const [searchParams, setSearchParams] = useSearchParams();
  const editTaskId = searchParams.get('edit');
  const [screen, setScreen] = useState<'tasks' | 'logbook'>('tasks');
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<PriorityFilter>('all');
  const [view, setView] = useState<TodoView>('table');
  const [sort, setSort] = useState<TodoSort>({ key: 'manual', direction: 'asc' });
  const [dialogState, setDialogState] = useState<{ open: boolean; todo: Todo | null }>({
    open: false,
    todo: null,
  });
  const [deleteTarget, setDeleteTarget] = useState<Todo | null>(null);

  useEffect(() => {
    if (!editTaskId || status !== 'ready') {
      return;
    }
    const target = todos.find((todo) => todo.id === editTaskId);
    if (target) {
      setScreen(target.status === 'done' ? 'logbook' : 'tasks');
      setDialogState({ open: true, todo: target });
    }
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('edit');
        return next;
      },
      { replace: true },
    );
  }, [editTaskId, status, todos, setSearchParams]);

  const hasActiveFilters =
    search.trim().length > 0 || priorityFilter !== 'all';

  const activeTodos = useMemo(
    () => todos.filter((todo) => todo.status === 'active'),
    [todos],
  );

  const visibleTodos = useMemo(
    () =>
      filterAndSortTodos(activeTodos, {
        search,
        status: 'active',
        priority: priorityFilter,
        sort,
      }),
    [activeTodos, search, priorityFilter, sort],
  );

  const countLabel =
    visibleTodos.length === activeTodos.length
      ? `${activeTodos.length} active ${activeTodos.length === 1 ? 'task' : 'tasks'}`
      : `${visibleTodos.length} of ${activeTodos.length} active tasks`;

  const doneTodos = useMemo(
    () => todos.filter((todo) => todo.status === 'done'),
    [todos],
  );
  const logbookTodos = useMemo(
    () =>
      filterAndSortTodos(doneTodos, {
        search,
        status: 'done',
        priority: priorityFilter,
        sort,
      }),
    [doneTodos, search, priorityFilter, sort],
  );
  const logbookActiveFilters =
    search.trim().length > 0 || priorityFilter !== 'all';
  const logbookCountLabel =
    logbookTodos.length === doneTodos.length
      ? `${doneTodos.length} completed ${doneTodos.length === 1 ? 'task' : 'tasks'}`
      : `${logbookTodos.length} of ${doneTodos.length} completed tasks`;

  function openCreateDialog() {
    setDialogState({ open: true, todo: null });
  }

  function openEditDialog(todo: Todo) {
    setDialogState({ open: true, todo });
  }

  function handleSortColumn(column: Exclude<TodoSortKey, 'manual'>) {
    setSort((current) =>
      current.key === column
        ? {
            key: column,
            direction: current.direction === 'asc' ? 'desc' : 'asc',
          }
        : { key: column, direction: 'asc' },
    );
  }

  function clearFilters() {
    setSearch('');
    setPriorityFilter('all');
  }

  async function handleSave(values: TodoFormValues, todo: Todo | null) {
    const attachments = await Promise.all(
      values.files.map(async (file) => ({
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        dataBase64: await fileToBase64(file),
      })),
    );
    const base = {
      title: values.title,
      notes: values.notes.length > 0 ? values.notes : null,
      todoDate: values.todoDate.length > 0 ? values.todoDate : null,
      dueDate: values.dueDate.length > 0 ? values.dueDate : null,
      priority: values.priority,
      progress: values.progress,
      tags: values.tags,
    };

    if (todo) {
      const input: UpdateTodoRequest = {
        ...base,
        ...(attachments.length > 0 ? { attachments } : {}),
        ...(values.removedAttachmentIds.length > 0
          ? { removeAttachmentIds: values.removedAttachmentIds }
          : {}),
      };
      await editTodo(todo.id, input);
    } else {
      const input: CreateTodoRequest = {
        ...base,
        ...(attachments.length > 0 ? { attachments } : {}),
      };
      await addTodo(input);
    }
  }

  const searchField = (
    <div className="relative min-w-52 flex-1">
      <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="search"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        placeholder="Search by title, notes, or tags"
        aria-label="Search Tasks"
        title="Search tasks by title, notes, or tags"
        className="h-9 pr-8 pl-8"
      />
      {search.length > 0 && (
        <button
          type="button"
          onClick={() => setSearch('')}
          aria-label="Clear Search"
          title="Clear Search"
          className="absolute top-1/2 right-2 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          <XIcon className="size-3.5" />
        </button>
      )}
    </div>
  );

  const priorityFilterField = (
    <Select
      items={PRIORITY_FILTER_OPTIONS}
      value={priorityFilter}
      onValueChange={(value) => {
        if (value === 'all' || isPriority(value)) {
          setPriorityFilter(value);
        }
      }}
    >
      <SelectTrigger
        aria-label="Filter by Priority"
        title="Filter tasks by priority"
        className="h-9 w-36"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {PRIORITY_FILTER_OPTIONS.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  function renderSortControls(showDragHint: boolean) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-muted-foreground">Sort</span>
        <Select
          items={SORT_OPTIONS}
          value={sort.key}
          onValueChange={(value) => {
            if (isSortKey(value)) {
              setSort((current) => ({
                key: value,
                direction: value === 'manual' ? 'asc' : current.direction,
              }));
            }
          }}
        >
          <SelectTrigger
            aria-label="Sort Tasks"
            title="Choose how to sort tasks"
            className="h-8 w-36"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SORT_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="size-8"
          disabled={sort.key === 'manual'}
          onClick={() =>
            setSort((current) => ({
              ...current,
              direction: current.direction === 'asc' ? 'desc' : 'asc',
            }))
          }
          aria-label={sort.direction === 'asc' ? 'Sort Descending' : 'Sort Ascending'}
          title={sort.direction === 'asc' ? 'Sort Descending' : 'Sort Ascending'}
        >
          {sort.direction === 'asc' ? <ArrowUpIcon /> : <ArrowDownIcon />}
        </Button>
        {showDragHint && sort.key !== 'manual' && (
          <span className="text-xs text-muted-foreground">
            Switch to Manual to drag tasks.
          </span>
        )}
      </div>
    );
  }

  const mutationAlert = mutationError ? (
    <Alert variant="destructive" className="mb-4">
      <CircleAlertIcon />
      <AlertTitle>Unable to Update Task</AlertTitle>
      <AlertDescription>{mutationError}</AlertDescription>
      <AlertAction>
        <Button variant="outline" size="sm" onClick={clearMutationError}>
          Dismiss
        </Button>
      </AlertAction>
    </Alert>
  ) : null;

  return (
    <section>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="m-0 text-2xl font-bold tracking-tight md:text-3xl">Tasks</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Capture, organize, and track your tasks.
          </p>
        </div>
        <Button
          type="button"
          onClick={openCreateDialog}
          disabled={status === 'loading'}
          title="Create a new task"
        >
          <PlusIcon />
          New Task
        </Button>
      </header>

      {status === 'loading' ? (
        <div role="status" className="flex flex-col gap-4">
          <span className="sr-only">Loading Tasks…</span>
          <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
            <div className="flex flex-wrap gap-2.5">
              <Skeleton className="h-9 w-56 flex-1" />
              <Skeleton className="h-9 w-48" />
              <Skeleton className="h-9 w-36" />
            </div>
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-8 w-44" />
              <Skeleton className="h-4 w-20" />
            </div>
          </div>
          <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="flex items-center gap-3">
                <Skeleton className="size-4 rounded" />
                <Skeleton className="size-4 rounded" />
                <Skeleton className="h-4 flex-1" />
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-4 w-20" />
              </div>
            ))}
          </div>
        </div>
      ) : status === 'error' ? (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>Unable to Load Tasks</AlertTitle>
          <AlertDescription>{error ?? 'Unable to load tasks.'}</AlertDescription>
          <AlertAction>
            <Button variant="outline" size="sm" onClick={reload}>
              Retry
            </Button>
          </AlertAction>
        </Alert>
      ) : (
        <>
          <Tabs
            value={screen}
            onValueChange={(value) => {
              if (value === 'tasks' || value === 'logbook') {
                setScreen(value);
              }
            }}
            className="mb-5"
          >
            <TabsList className="h-9 w-full max-w-xs p-1">
              <TabsTrigger
                value="tasks"
                className="gap-1.5 px-4"
                title="Show active tasks"
              >
                <ListTodoIcon />
                Tasks
              </TabsTrigger>
              <TabsTrigger
                value="logbook"
                className="gap-1.5 px-4"
                title="Show completed tasks in the Logbook"
              >
                <BookCheckIcon />
                Logbook
              </TabsTrigger>
            </TabsList>
          </Tabs>

          {screen === 'tasks' ? (
            <>
              <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
                <div className="flex flex-wrap items-center gap-2.5">
                  {searchField}
                  {priorityFilterField}

                  <div className="flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setView('table')}
                      aria-pressed={view === 'table'}
                      title="Show tasks as a table"
                      className={view === 'table' ? 'bg-accent text-accent-foreground' : ''}
                    >
                      <Table2Icon />
                      Table
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setView('board')}
                      aria-pressed={view === 'board'}
                      title="Show tasks as a board grouped by progress"
                      className={view === 'board' ? 'bg-accent text-accent-foreground' : ''}
                    >
                      <Columns3Icon />
                      Board
                    </Button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  {renderSortControls(true)}
                  <p className="m-0 text-sm text-muted-foreground">{countLabel}</p>
                </div>
              </div>

              {mutationAlert}

              {view === 'table' ? (
                <TodoTable
                  todos={visibleTodos}
                  allTodos={todos}
                  sort={sort}
                  onSort={handleSortColumn}
                  onToggleStatus={toggleStatus}
                  onEdit={openEditDialog}
                  onDelete={setDeleteTarget}
                  onReorder={reorder}
                  hasAnyTodos={activeTodos.length > 0}
                  hasCompletedTodos={doneTodos.length > 0}
                  hasActiveFilters={hasActiveFilters}
                  onNewTask={openCreateDialog}
                  onClearFilters={clearFilters}
                />
              ) : (
                <TodoBoard
                  todos={visibleTodos}
                  allTodos={todos}
                  sort={sort}
                  onToggleStatus={toggleStatus}
                  onEdit={openEditDialog}
                  onDelete={setDeleteTarget}
                  onReorder={reorder}
                  onMoveProgress={moveProgress}
                  hasAnyTodos={activeTodos.length > 0}
                  hasCompletedTodos={doneTodos.length > 0}
                  hasActiveFilters={hasActiveFilters}
                  onNewTask={openCreateDialog}
                  onClearFilters={clearFilters}
                />
              )}
            </>
          ) : (
            <>
              <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
                <div className="flex flex-wrap items-center gap-2.5">
                  {searchField}
                  {priorityFilterField}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {renderSortControls(false)}
                  <p className="m-0 text-sm text-muted-foreground">{logbookCountLabel}</p>
                </div>
              </div>

              {mutationAlert}

              <TodoTable
                mode="logbook"
                todos={logbookTodos}
                allTodos={todos}
                sort={sort}
                onSort={handleSortColumn}
                onToggleStatus={toggleStatus}
                onEdit={openEditDialog}
                onDelete={setDeleteTarget}
                onReorder={reorder}
                hasAnyTodos={doneTodos.length > 0}
                hasActiveFilters={logbookActiveFilters}
                onNewTask={openCreateDialog}
                onClearFilters={clearFilters}
              />
            </>
          )}
        </>
      )}

      <TodoDialog
        open={dialogState.open}
        todo={dialogState.todo}
        onOpenChange={(open) =>
          setDialogState((current) => ({
            open,
            todo: open ? current.todo : null,
          }))
        }
        onSubmit={handleSave}
      />

      <TodoDeleteDialog
        open={deleteTarget !== null}
        todo={deleteTarget}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
          }
        }}
        onConfirm={async (todo) => {
          await removeTodo(todo.id);
        }}
      />
    </section>
  );
}

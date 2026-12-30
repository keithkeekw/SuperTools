import type { Todo, TodoPriority, TodoProgress } from '@supertools/shared';

export const PRIORITY_OPTIONS: { value: TodoPriority; label: string }[] = [
  { value: 'high', label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low', label: 'Low' },
];

export const PROGRESS_OPTIONS: { value: TodoProgress; label: string }[] = [
  { value: 'open', label: 'Open' },
  { value: 'in_progress', label: 'In Progress' },
  { value: 'pending', label: 'Pending' },
  { value: 'on_hold', label: 'On-Hold' },
];

export function progressLabel(progress: TodoProgress): string {
  return (
    PROGRESS_OPTIONS.find((option) => option.value === progress)?.label ?? progress
  );
}

export function progressBadgeClass(progress: TodoProgress): string {
  if (progress === 'open') {
    return 'border-cobalt-200 bg-cobalt-50 text-cobalt-700 dark:border-cobalt-800 dark:bg-cobalt-950/40 dark:text-cobalt-300';
  }
  if (progress === 'in_progress') {
    return 'border-warning/30 bg-warning/10 text-warning';
  }
  if (progress === 'pending') {
    return 'border-border bg-muted text-muted-foreground';
  }
  return 'border-destructive/25 bg-destructive/10 text-destructive';
}

export function progressDotClass(progress: TodoProgress): string {
  if (progress === 'open') {
    return 'bg-cobalt-500';
  }
  if (progress === 'in_progress') {
    return 'bg-warning';
  }
  if (progress === 'pending') {
    return 'bg-muted-foreground';
  }
  return 'bg-destructive';
}

export const PRIORITY_RANK: Record<TodoPriority, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

export const MAX_ATTACHMENTS = 5;
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function attachmentUrl(todoId: string, attachmentId: string): string {
  return `/api/tools/todos/${encodeURIComponent(todoId)}/attachments/${encodeURIComponent(attachmentId)}`;
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      if (comma < 0) {
        reject(new Error('Unable to read attachment.'));
        return;
      }
      resolve(result.slice(comma + 1));
    };
    reader.onerror = () => reject(new Error('Unable to read attachment.'));
    reader.readAsDataURL(file);
  });
}

export type TodoSortKey = 'manual' | 'title' | 'todoDate' | 'dueDate' | 'priority';
export type SortDirection = 'asc' | 'desc';
export type StatusFilter = 'all' | 'active' | 'done';
export type PriorityFilter = 'all' | TodoPriority;
export type TodoView = 'table' | 'board';

export interface TodoSort {
  key: TodoSortKey;
  direction: SortDirection;
}

export interface FilterState {
  search: string;
  status: StatusFilter;
  priority: PriorityFilter;
  sort: TodoSort;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function todayIsoDate(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

export function formatDisplayDate(isoDate: string | null): string {
  if (!isoDate) {
    return '—';
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    return isoDate;
  }
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function isOverdue(todo: Todo): boolean {
  return (
    todo.status === 'active' &&
    todo.dueDate !== null &&
    todo.dueDate < todayIsoDate()
  );
}

export function priorityBadgeClass(priority: TodoPriority): string {
  if (priority === 'high') {
    return 'border-destructive/25 bg-destructive/10 text-destructive';
  }
  if (priority === 'medium') {
    return 'border-warning/30 bg-warning/10 text-warning';
  }
  return 'border-border bg-muted text-muted-foreground';
}

function compareNullableDates(
  a: string | null,
  b: string | null,
  direction: SortDirection,
): number {
  if (a === b) {
    return 0;
  }
  if (a === null) {
    return 1;
  }
  if (b === null) {
    return -1;
  }
  return (a < b ? -1 : 1) * (direction === 'asc' ? 1 : -1);
}

export function filterAndSortTodos(todos: Todo[], filters: FilterState): Todo[] {
  const query = filters.search.trim().toLocaleLowerCase();
  const filtered = todos.filter((todo) => {
    if (filters.status !== 'all' && todo.status !== filters.status) {
      return false;
    }
    if (filters.priority !== 'all' && todo.priority !== filters.priority) {
      return false;
    }
    if (query.length > 0) {
      const haystack = `${todo.title}\n${todo.notes ?? ''}\n${todo.tags.join('\n')}`.toLocaleLowerCase();
      if (!haystack.includes(query)) {
        return false;
      }
    }
    return true;
  });

  if (filters.sort.key === 'manual') {
    return filtered;
  }

  const { key, direction } = filters.sort;
  return [...filtered].sort((a, b) => {
    if (key === 'title') {
      const comparison = a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
      return comparison * (direction === 'asc' ? 1 : -1);
    }
    if (key === 'todoDate') {
      return compareNullableDates(a.todoDate, b.todoDate, direction);
    }
    if (key === 'dueDate') {
      return compareNullableDates(a.dueDate, b.dueDate, direction);
    }
    if (key === 'priority') {
      const aRank = PRIORITY_RANK[a.priority];
      const bRank = PRIORITY_RANK[b.priority];
      const comparison = aRank === bRank ? a.title.localeCompare(b.title) : aRank - bRank;
      return comparison * (direction === 'asc' ? 1 : -1);
    }
    return 0;
  });
}

export function replaceVisibleSlots(
  allIds: string[],
  visibleIds: string[],
  newVisibleIds: string[],
): string[] {
  const visibleSet = new Set(visibleIds);
  let index = 0;
  return allIds.map((id) => {
    if (!visibleSet.has(id)) {
      return id;
    }
    const next = newVisibleIds[index];
    index += 1;
    return next ?? id;
  });
}

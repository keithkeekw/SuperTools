import type {
  Project,
  ProjectStatus,
  ProjectTask,
  ProjectTaskStatus,
} from '@supertools/shared';

export const PROJECT_STATUS_OPTIONS: {
  value: ProjectStatus;
  label: string;
}[] = [
  { value: 'initiate', label: 'Initiate' },
  { value: 'in_progress', label: 'In-Progress' },
  { value: 'on_hold', label: 'On-Hold' },
  { value: 'completed', label: 'Completed' },
];

export const MAX_PROJECT_ATTACHMENTS = 5;
export const MAX_PROJECT_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_PROJECT_STAKEHOLDERS = 20;
export const MAX_PROJECT_STAKEHOLDER_LENGTH = 80;
export const PROJECT_STATUS_FILTER_OPTIONS: {
  value: ProjectStatus | 'all';
  label: string;
}[] = [
  { value: 'all', label: 'All Statuses' },
  ...PROJECT_STATUS_OPTIONS,
];

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function projectStatusLabel(status: ProjectStatus): string {
  return (
    PROJECT_STATUS_OPTIONS.find((option) => option.value === status)?.label ??
    status
  );
}

export function projectStatusBadgeClass(status: ProjectStatus): string {
  if (status === 'initiate') {
    return 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-300';
  }
  if (status === 'in_progress') {
    return 'border-cobalt-200 bg-cobalt-50 text-cobalt-700 dark:border-cobalt-800 dark:bg-cobalt-950/40 dark:text-cobalt-300';
  }
  if (status === 'on_hold') {
    return 'border-warning/30 bg-warning/10 text-warning';
  }
  return 'border-success/30 bg-success/10 text-success';
}

export const PROJECT_TASK_STATUS_OPTIONS: {
  value: ProjectTaskStatus;
  label: string;
}[] = [
  { value: 'open', label: 'Open' },
  { value: 'ongoing', label: 'On-Going' },
  { value: 'on_hold', label: 'On-Hold' },
  { value: 'pending', label: 'Pending' },
  { value: 'completed', label: 'Completed' },
];

export function projectTaskStatusLabel(status: ProjectTaskStatus): string {
  return (
    PROJECT_TASK_STATUS_OPTIONS.find((option) => option.value === status)
      ?.label ?? status
  );
}

export function projectTaskStatusBadgeClass(status: ProjectTaskStatus): string {
  if (status === 'open') {
    return 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-900/40 dark:text-slate-300';
  }
  if (status === 'ongoing') {
    return 'border-cobalt-200 bg-cobalt-50 text-cobalt-700 dark:border-cobalt-800 dark:bg-cobalt-950/40 dark:text-cobalt-300';
  }
  if (status === 'on_hold') {
    return 'border-warning/30 bg-warning/10 text-warning';
  }
  if (status === 'pending') {
    return 'border-border bg-muted text-muted-foreground';
  }
  return 'border-success/30 bg-success/10 text-success';
}

export function projectTaskStatusDotClass(status: ProjectTaskStatus): string {
  if (status === 'open') return 'bg-muted-foreground';
  if (status === 'ongoing') return 'bg-primary';
  if (status === 'on_hold') return 'bg-warning';
  if (status === 'pending') return 'bg-slate-400';
  return 'bg-success';
}

export function formatProjectDate(isoDate: string | null | undefined): string {
  if (!isoDate) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function todayIsoDate(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(bytes < 10240 ? 1 : 0)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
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

export type ProjectSortKey = 'title' | 'dueDate' | 'status' | 'progress';
export type SortDirection = 'asc' | 'desc';

export interface ProjectFilters {
  search: string;
  status: ProjectStatus | 'all';
  dueFrom: string;
  dueTo: string;
  sortKey: ProjectSortKey;
  sortDirection: SortDirection;
}

const STATUS_RANK: Record<ProjectStatus, number> = {
  on_hold: 0,
  initiate: 1,
  in_progress: 2,
  completed: 3,
};

export function filterAndSortProjects(
  projects: readonly Project[],
  filters: ProjectFilters,
): Project[] {
  const query = filters.search.trim().toLocaleLowerCase();
  const filtered = projects.filter((project) => {
    if (filters.status !== 'all' && project.status !== filters.status) {
      return false;
    }
    if (filters.dueFrom && project.dueDate < filters.dueFrom) {
      return false;
    }
    if (filters.dueTo && project.dueDate > filters.dueTo) {
      return false;
    }
    if (query.length > 0) {
      const haystack =
        `${project.title}\n${project.description ?? ''}\n${project.objectives ?? ''}\n${project.stakeholders.join(' ')}`.toLocaleLowerCase();
      if (!haystack.includes(query)) {
        return false;
      }
    }
    return true;
  });
  const direction = filters.sortDirection === 'asc' ? 1 : -1;
  return filtered.sort((left, right) => {
    let result = 0;
    if (filters.sortKey === 'title') {
      result = left.title.localeCompare(right.title, undefined, {
        sensitivity: 'base',
      });
    } else if (filters.sortKey === 'dueDate') {
      result = left.dueDate.localeCompare(right.dueDate);
    } else if (filters.sortKey === 'status') {
      result = STATUS_RANK[left.status] - STATUS_RANK[right.status];
    } else {
      result = left.progress - right.progress;
    }
    if (result !== 0) return result * direction;
    return left.title.localeCompare(right.title, undefined, {
      sensitivity: 'base',
    });
  });
}

export const UNCATEGORIZED_LABEL = 'Uncategorized';

export function groupTasksByCategory(
  tasks: readonly ProjectTask[],
): { category: string; tasks: ProjectTask[] }[] {
  const groups = new Map<string, ProjectTask[]>();
  for (const task of tasks) {
    const key =
      task.category?.trim().length && task.category.trim().length > 0
        ? task.category.trim()
        : UNCATEGORIZED_LABEL;
    const list = groups.get(key) ?? [];
    list.push(task);
    groups.set(key, list);
  }
  return [...groups.entries()]
    .map(([category, categoryTasks]) => ({
      category,
      tasks: [...categoryTasks].sort((left, right) => {
        if (left.isMilestone !== right.isMilestone) {
          return left.isMilestone ? 1 : -1;
        }
        const start = left.startDate.localeCompare(right.startDate);
        if (start !== 0) return start;
        return left.title.localeCompare(right.title, undefined, {
          sensitivity: 'base',
        });
      }),
    }))
    .sort((left, right) => {
      if (left.category === UNCATEGORIZED_LABEL) return 1;
      if (right.category === UNCATEGORIZED_LABEL) return -1;
      return left.category.localeCompare(right.category, undefined, {
        sensitivity: 'base',
      });
    });
}

export function parseProjectDate(iso: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return new Date(iso);
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

export function projectDateToIso(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addProjectDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

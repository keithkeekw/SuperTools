import { useEffect, useMemo, useState } from 'react';
import type {
  Bookmark,
  HealthResponse,
  Project,
  Todo,
  VaultFile,
  WorldClock as WorldClockSetting,
} from '@supertools/shared';
import {
  BookmarkIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  ClockIcon,
  FolderKanbanIcon,
  ListTodoIcon,
  PackageIcon,
  ServerIcon,
  StarIcon,
  SunIcon,
  VaultIcon,
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import {
  getBookmarks,
  getHealth,
  getProjects,
  getTodos,
  getVaultFiles,
  getWorldClockSettings,
} from '@/api';
import { DashboardSkeleton } from '@/components/page-skeleton';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import {
  useRegisterScreenCommands,
  type ScreenCommand,
} from '@/commands/command-context';
import { useAppSettings } from '@/settings/AppSettingsContext';
import {
  hasDaylightSavingRule,
  isDaylightSaving,
  timeZoneAbbreviation,
} from '@/settings/world-clock-utils';
import { BookmarkFavicon } from '@/tools/bookmarks/BookmarkFavicon';
import {
  bookmarkTypeBadgeClass,
  sortBookmarks,
} from '@/tools/bookmarks/bookmark-utils';
import {
  formatDisplayDate,
  isOverdue,
  priorityBadgeClass,
  todayIsoDate,
} from '@/tools/todos/todo-utils';
import {
  formatVaultFileSize,
  vaultCategoryBadgeClass,
  vaultCategoryLabel,
  vaultFileCategory,
} from '@/tools/vault/vault-utils';
import { ProjectProgress } from '@/tools/projects/ProjectProgress';
import {
  formatProjectDate,
  projectStatusBadgeClass,
  projectStatusLabel,
} from '@/tools/projects/project-utils';
import { toolRegistry } from '@/tools/registry';

type ConnectionState =
  | { status: 'loading' }
  | { status: 'ok'; health: HealthResponse }
  | { status: 'error'; message: string };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function WorldClock({ label, timeZone, now }: {
  label: string;
  timeZone: string;
  now: Date;
}) {
  const time = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(now);
  const dateLabel = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
    day: '2-digit',
    month: 'short',
  }).format(now);
  const abbreviation = timeZoneAbbreviation(now, timeZone);
  const hasDstRule = useMemo(
    () => hasDaylightSavingRule(timeZone),
    [timeZone],
  );
  const dstActive = hasDstRule && isDaylightSaving(now, timeZone);

  return (
    <div
      className="flex min-w-0 flex-col gap-1 rounded-lg border border-border bg-muted/30 px-3 py-2"
      title={`${label} — ${timeZone}${dstActive ? ' (daylight saving active)' : ''}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-muted-foreground">{label}</span>
        <Badge
          variant="outline"
          className={cn(
            'px-1.5 py-0 text-[10px] font-medium',
            dstActive
              ? 'border-warning/30 bg-warning/10 text-warning'
              : 'border-border bg-background text-muted-foreground',
          )}
        >
          {dstActive ? (
            <>
              <SunIcon aria-hidden="true" className="size-2.5" />
              DST Active
            </>
          ) : hasDstRule ? (
            'Standard Time'
          ) : (
            'No DST'
          )}
        </Badge>
      </div>
      <span className="truncate text-base font-semibold leading-tight tracking-tight text-foreground tabular-nums">
        {time}
      </span>
      <span className="truncate text-[11px] text-muted-foreground">
        {abbreviation} · {dateLabel}
      </span>
    </div>
  );
}

type DashboardTasksState =
  | { status: 'loading' }
  | { status: 'ready'; todos: Todo[] }
  | { status: 'error'; message: string };

function DashboardTasksCard() {
  const [tasksState, setTasksState] = useState<DashboardTasksState>({ status: 'loading' });
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setTasksState({ status: 'loading' });
    getTodos().then(
      (todos) => {
        if (!cancelled) {
          setTasksState({ status: 'ready', todos });
        }
      },
      (error: unknown) => {
        if (!cancelled) {
          setTasksState({ status: 'error', message: errorMessage(error) });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const today = todayIsoDate();
  const relevantTasks = useMemo(() => {
    if (tasksState.status !== 'ready') {
      return [];
    }
    return tasksState.todos
      .filter(
        (todo) =>
          todo.status === 'active' &&
          (todo.todoDate === today ||
            todo.dueDate === today ||
            isOverdue(todo)),
      )
      .sort((left, right) => {
        const leftOverdue = isOverdue(left);
        const rightOverdue = isOverdue(right);
        if (leftOverdue !== rightOverdue) {
          return leftOverdue ? -1 : 1;
        }
        const leftDue = left.dueDate ?? '9999-12-31';
        const rightDue = right.dueDate ?? '9999-12-31';
        if (leftDue !== rightDue) {
          return leftDue < rightDue ? -1 : 1;
        }
        return left.title.localeCompare(right.title);
      });
  }, [tasksState, today]);

  return (
    <Card className="py-0">
      <CardContent className="p-4">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <ListTodoIcon aria-hidden="true" className="size-4 text-muted-foreground" />
            <h2 className="m-0 text-sm font-medium text-foreground">
              Today&apos;s Tasks &amp; Overdue
            </h2>
          </div>
          <Link
            to="/tools/todos"
            title="Open the Tasks app"
            className="text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            Open Tasks
          </Link>
        </div>
        {tasksState.status === 'loading' ? (
          <div role="status" className="flex flex-col gap-2">
            <span className="sr-only">Loading Tasks…</span>
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : tasksState.status === 'error' ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
            <p className="m-0 flex items-center gap-1.5 text-sm text-destructive">
              <CircleAlertIcon className="size-4 shrink-0" />
              Unable to load tasks: {tasksState.message}
            </p>
            <button
              type="button"
              onClick={() => setReloadToken((value) => value + 1)}
              title="Retry loading tasks"
              className="text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              Retry
            </button>
          </div>
        ) : relevantTasks.length === 0 ? (
          <p className="m-0 rounded-lg border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">
            No tasks due today and no overdue tasks.
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {relevantTasks.map((todo) => {
              const overdue = isOverdue(todo);
              const dueToday = !overdue && todo.dueDate === today;
              const todoToday = todo.todoDate === today;
              return (
                <li key={todo.id}>
                  <Link
                    to={`/tools/todos?edit=${encodeURIComponent(todo.id)}`}
                    title={`Edit task: ${todo.title}`}
                    className="flex flex-col gap-1 rounded-lg border border-border bg-muted/30 px-3 py-2 transition-colors hover:border-primary/30 hover:bg-muted/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="min-w-0 flex-1 truncate text-sm font-medium text-foreground"
                        title={todo.title}
                      >
                        {todo.title}
                      </span>
                      {overdue && (
                        <Badge
                          variant="outline"
                          className="border-destructive/25 bg-destructive/10 text-destructive"
                        >
                          Overdue
                        </Badge>
                      )}
                      {dueToday && (
                        <Badge
                          variant="outline"
                          className="border-warning/30 bg-warning/10 text-warning"
                        >
                          Due Today
                        </Badge>
                      )}
                      {todoToday && (
                        <Badge
                          variant="outline"
                          className="border-cobalt-200 bg-cobalt-50 text-cobalt-700 dark:border-cobalt-800 dark:bg-cobalt-950/40 dark:text-cobalt-300"
                        >
                          Todo Today
                        </Badge>
                      )}
                      <Badge
                        variant="outline"
                        className={cn(priorityBadgeClass(todo.priority))}
                      >
                        {todo.priority === 'high'
                          ? 'High'
                          : todo.priority === 'medium'
                            ? 'Medium'
                            : 'Low'}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                      <span>Todo Date: {formatDisplayDate(todo.todoDate)}</span>
                      <span
                        className={cn(
                          overdue && 'font-medium text-destructive',
                          dueToday && 'font-medium text-warning',
                        )}
                      >
                        Due Date: {formatDisplayDate(todo.dueDate)}
                      </span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

type DashboardBookmarksState =
  | { status: 'loading' }
  | { status: 'ready'; bookmarks: Bookmark[] }
  | { status: 'error'; message: string };

function DashboardFavoriteBookmarksCard() {
  const [bookmarksState, setBookmarksState] = useState<DashboardBookmarksState>({
    status: 'loading',
  });
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setBookmarksState({ status: 'loading' });
    getBookmarks().then(
      (bookmarks) => {
        if (!cancelled) {
          setBookmarksState({ status: 'ready', bookmarks });
        }
      },
      (error: unknown) => {
        if (!cancelled) {
          setBookmarksState({ status: 'error', message: errorMessage(error) });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const favoriteBookmarks = useMemo(() => {
    if (bookmarksState.status !== 'ready') {
      return [];
    }
    return sortBookmarks(
      bookmarksState.bookmarks.filter((bookmark) => bookmark.favorite),
    );
  }, [bookmarksState]);

  return (
    <Card className="py-0">
      <CardContent className="p-4">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <StarIcon
              aria-hidden="true"
              className="size-4 fill-current text-warning"
            />
            <h2 className="m-0 text-sm font-medium text-foreground">
              Favorite Bookmarks
            </h2>
          </div>
          <Link
            to="/tools/bookmarks"
            title="Open the Bookmarks app"
            className="text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            Open Bookmarks
          </Link>
        </div>
        {bookmarksState.status === 'loading' ? (
          <div role="status" className="flex flex-col gap-2">
            <span className="sr-only">Loading favorite bookmarks…</span>
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
          </div>
        ) : bookmarksState.status === 'error' ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
            <p className="m-0 flex items-center gap-1.5 text-sm text-destructive">
              <CircleAlertIcon className="size-4 shrink-0" />
              Unable to load bookmarks: {bookmarksState.message}
            </p>
            <button
              type="button"
              onClick={() => setReloadToken((value) => value + 1)}
              title="Retry loading bookmarks"
              className="text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              Retry
            </button>
          </div>
        ) : favoriteBookmarks.length === 0 ? (
          <p className="m-0 rounded-lg border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">
            No favorite bookmarks yet. Star a bookmark in Bookmarks to show it
            here.
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {favoriteBookmarks.map((bookmark) => (
              <li key={bookmark.id}>
                <a
                  href={bookmark.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={`${bookmark.title} — open ${bookmark.url} in a new tab`}
                  className="flex items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 transition-colors hover:border-primary/30 hover:bg-muted/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="flex size-5 shrink-0 items-center justify-center">
                    <BookmarkFavicon bookmark={bookmark} />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-sm font-medium text-foreground">
                      {bookmark.title}
                    </span>
                    <span className="truncate text-[11px] text-muted-foreground">
                      {bookmark.url}
                    </span>
                  </span>
                  <Badge
                    variant="outline"
                    className={cn(
                      'hidden shrink-0 sm:inline-flex',
                      bookmarkTypeBadgeClass(bookmark.typeId),
                    )}
                  >
                    {bookmark.typeName}
                  </Badge>
                </a>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

type DashboardVaultState =
  | { status: 'loading' }
  | { status: 'ready'; files: VaultFile[] }
  | { status: 'error'; message: string };

function DashboardFavoriteVaultFilesCard() {
  const [vaultState, setVaultState] = useState<DashboardVaultState>({
    status: 'loading',
  });
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setVaultState({ status: 'loading' });
    getVaultFiles().then(
      (files) => {
        if (!cancelled) {
          setVaultState({ status: 'ready', files });
        }
      },
      (error: unknown) => {
        if (!cancelled) {
          setVaultState({ status: 'error', message: errorMessage(error) });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const favoriteFiles = useMemo(() => {
    if (vaultState.status !== 'ready') {
      return [];
    }
    return vaultState.files
      .filter((file) => file.favorite)
      .sort((left, right) =>
        left.originalName.localeCompare(right.originalName, undefined, {
          sensitivity: 'base',
        }),
      );
  }, [vaultState]);

  return (
    <Card className="py-0">
      <CardContent className="p-4">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <StarIcon
              aria-hidden="true"
              className="size-4 fill-current text-warning"
            />
            <h2 className="m-0 text-sm font-medium text-foreground">
              Favorite Vault Files
            </h2>
          </div>
          <Link
            to="/tools/vault"
            title="Open the Vault app"
            className="text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            Open Vault
          </Link>
        </div>
        {vaultState.status === 'loading' ? (
          <div role="status" className="flex flex-col gap-2">
            <span className="sr-only">Loading favorite Vault files…</span>
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
          </div>
        ) : vaultState.status === 'error' ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
            <p className="m-0 flex items-center gap-1.5 text-sm text-destructive">
              <CircleAlertIcon className="size-4 shrink-0" />
              Unable to load Vault files: {vaultState.message}
            </p>
            <button
              type="button"
              onClick={() => setReloadToken((value) => value + 1)}
              title="Retry loading Vault files"
              className="text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              Retry
            </button>
          </div>
        ) : favoriteFiles.length === 0 ? (
          <p className="m-0 rounded-lg border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">
            No favorite Vault files yet. Star a file in Vault to show it here.
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {favoriteFiles.map((file) => {
              const category = vaultFileCategory(file);
              return (
                <li key={file.id}>
                  <Link
                    to={`/tools/vault?file=${encodeURIComponent(file.id)}`}
                    title={`Open ${file.originalName} in Vault`}
                    className="flex items-center gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 transition-colors hover:border-primary/30 hover:bg-muted/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                      <VaultIcon className="size-4" aria-hidden="true" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-sm font-medium text-foreground">
                        {file.originalName}
                      </span>
                      <span className="truncate text-[11px] text-muted-foreground">
                        {file.folderName ?? 'All Files'} ·{' '}
                        {formatVaultFileSize(file.size)}
                      </span>
                    </span>
                    <Badge
                      variant="outline"
                      className={cn(
                        'hidden shrink-0 sm:inline-flex',
                        vaultCategoryBadgeClass(category),
                      )}
                    >
                      {vaultCategoryLabel(category)}
                    </Badge>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

type DashboardProjectsState =
  | { status: 'loading' }
  | { status: 'ready'; projects: Project[] }
  | { status: 'error'; message: string };

function DashboardOpenProjectsCard() {
  const [projectsState, setProjectsState] = useState<DashboardProjectsState>({
    status: 'loading',
  });
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setProjectsState({ status: 'loading' });
    getProjects().then(
      (projects) => {
        if (!cancelled) {
          setProjectsState({ status: 'ready', projects });
        }
      },
      (error: unknown) => {
        if (!cancelled) {
          setProjectsState({ status: 'error', message: errorMessage(error) });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const openProjects = useMemo(() => {
    if (projectsState.status !== 'ready') return [];
    return projectsState.projects
      .filter(
        (project) => !project.archived && project.status !== 'completed',
      )
      .sort((left, right) => {
        const due = left.dueDate.localeCompare(right.dueDate);
        if (due !== 0) return due;
        return left.title.localeCompare(right.title, undefined, {
          sensitivity: 'base',
        });
      });
  }, [projectsState]);

  return (
    <Card className="py-0">
      <CardContent className="p-4">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <FolderKanbanIcon
              aria-hidden="true"
              className="size-4 text-muted-foreground"
            />
            <h2 className="m-0 text-sm font-medium text-foreground">
              Open Projects
            </h2>
          </div>
          <Link
            to="/tools/projects"
            title="Open the Projects app"
            className="text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            Open Projects
          </Link>
        </div>
        {projectsState.status === 'loading' ? (
          <div role="status" className="flex flex-col gap-2">
            <span className="sr-only">Loading open projects…</span>
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : projectsState.status === 'error' ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2">
            <p className="m-0 flex items-center gap-1.5 text-sm text-destructive">
              <CircleAlertIcon className="size-4 shrink-0" />
              Unable to load projects: {projectsState.message}
            </p>
            <button
              type="button"
              onClick={() => setReloadToken((value) => value + 1)}
              title="Retry loading projects"
              className="text-xs font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              Retry
            </button>
          </div>
        ) : openProjects.length === 0 ? (
          <p className="m-0 rounded-lg border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">
            No open projects yet. Add a project in Projects to show it here.
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {openProjects.map((project) => (
              <li key={project.id}>
                <Link
                  to={`/tools/projects/${encodeURIComponent(project.id)}`}
                  title={`Open project: ${project.title}`}
                  className="flex items-start gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2 transition-colors hover:border-primary/30 hover:bg-muted/60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                    <FolderKanbanIcon className="size-4" aria-hidden="true" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-sm font-medium text-foreground">
                        {project.title}
                      </span>
                      <Badge
                        variant="outline"
                        className={projectStatusBadgeClass(project.status)}
                      >
                        {projectStatusLabel(project.status)}
                      </Badge>
                    </span>
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                      <span>Due Date: {formatProjectDate(project.dueDate)}</span>
                      <span>
                        {project.taskCount}{' '}
                        {project.taskCount === 1 ? 'task' : 'tasks'}
                      </span>
                    </span>
                    <ProjectProgress
                      value={project.progress}
                      className="max-w-xs"
                    />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

type WorldClocksState =
  | { status: 'loading' }
  | { status: 'ready'; clocks: WorldClockSetting[] }
  | { status: 'error'; message: string };

function worldClockGridClass(count: number): string {
  if (count <= 1) {
    return 'grid-cols-1';
  }
  if (count === 2) {
    return 'grid-cols-1 sm:grid-cols-2';
  }
  if (count === 3) {
    return 'grid-cols-1 sm:grid-cols-3';
  }
  if (count === 4) {
    return 'grid-cols-2 lg:grid-cols-4';
  }
  return 'grid-cols-2 md:grid-cols-3 xl:grid-cols-5';
}

function WorldClocks() {
  const [now, setNow] = useState(() => new Date());
  const [clocksState, setClocksState] = useState<WorldClocksState>({
    status: 'loading',
  });
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setClocksState({ status: 'loading' });
    getWorldClockSettings().then(
      (settings) => {
        if (!cancelled) {
          setClocksState({ status: 'ready', clocks: settings.clocks });
        }
      },
      (error: unknown) => {
        if (!cancelled) {
          setClocksState({ status: 'error', message: errorMessage(error) });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const clocks = clocksState.status === 'ready' ? clocksState.clocks : [];

  return (
    <Card className="py-0">
      <CardContent className="p-4">
        <div className="mb-2.5 flex items-center gap-1.5">
          <ClockIcon aria-hidden="true" className="size-4 text-muted-foreground" />
          <h2 className="m-0 text-sm font-medium text-foreground">World Clocks</h2>
        </div>
        {clocksState.status === 'loading' ? (
          <div
            role="status"
            className="grid grid-cols-2 gap-2 lg:grid-cols-4"
          >
            <span className="sr-only">Loading World Clocks…</span>
            <Skeleton className="h-[74px] w-full" />
            <Skeleton className="h-[74px] w-full" />
            <Skeleton className="h-[74px] w-full" />
            <Skeleton className="h-[74px] w-full" />
          </div>
        ) : clocksState.status === 'error' ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/30 px-3 py-2">
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              <CircleAlertIcon
                aria-hidden="true"
                className="size-4 shrink-0 text-destructive"
              />
              Unable to load World Clocks: {clocksState.message}
            </span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              title="Retry loading world clocks"
              onClick={() => setReloadToken((token) => token + 1)}
            >
              Retry
            </Button>
          </div>
        ) : clocks.length === 0 ? (
          <p className="m-0 rounded-lg border border-dashed border-border bg-muted/30 px-3 py-4 text-sm text-muted-foreground">
            No world clocks configured. Add up to 5 timezones in{' '}
            <Link
              to="/settings?tab=world-clocks"
              className="font-medium text-primary hover:underline"
            >
              Settings → World Clocks
            </Link>
            .
          </p>
        ) : (
          <div className={cn('grid gap-2', worldClockGridClass(clocks.length))}>
            {clocks.map((clock) => (
              <WorldClock
                key={clock.id}
                label={clock.label}
                timeZone={clock.timeZone}
                now={now}
              />
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const [connection, setConnection] = useState<ConnectionState>({ status: 'loading' });
  const { status: appsStatus, enabledCount, isToolEnabled } = useAppSettings();
  const showTasksCard =
    appsStatus !== 'loading' && isToolEnabled('todos');
  const showBookmarksCard =
    appsStatus !== 'loading' && isToolEnabled('bookmarks');
  const showVaultCard =
    appsStatus !== 'loading' && isToolEnabled('vault');
  const showProjectsCard =
    appsStatus !== 'loading' && isToolEnabled('projects');

  useRegisterScreenCommands(
    'dashboard',
    useMemo<ScreenCommand[]>(() => {
      const commands: ScreenCommand[] = [];
      if (showTasksCard) {
        commands.push({
          id: 'dashboard-open-tasks',
          group: 'Dashboard',
          label: 'Open Tasks',
          description: 'Go to the Tasks app',
          icon: ListTodoIcon,
          keywords: ['todos', 'today', 'overdue'],
          run: () => navigate('/tools/todos'),
        });
      }
      if (showBookmarksCard) {
        commands.push({
          id: 'dashboard-open-bookmarks',
          group: 'Dashboard',
          label: 'Open Bookmarks',
          description: 'Go to the Bookmarks app',
          icon: BookmarkIcon,
          keywords: ['links', 'favorites'],
          run: () => navigate('/tools/bookmarks'),
        });
      }
      if (showProjectsCard) {
        commands.push({
          id: 'dashboard-open-projects',
          group: 'Dashboard',
          label: 'Open Projects',
          description: 'Go to the Projects app',
          icon: FolderKanbanIcon,
          keywords: ['projects', 'open', 'tasks', 'gantt'],
          run: () => navigate('/tools/projects'),
        });
      }
      if (showVaultCard) {
        commands.push({
          id: 'dashboard-open-vault',
          group: 'Dashboard',
          label: 'Open Vault',
          description: 'Go to the Vault app',
          icon: VaultIcon,
          keywords: ['files', 'favorites', 'vault'],
          run: () => navigate('/tools/vault'),
        });
      }
      return commands;
    }, [navigate, showTasksCard, showBookmarksCard, showVaultCard, showProjectsCard]),
  );

  useEffect(() => {
    let cancelled = false;

    getHealth().then(
      (health) => {
        if (!cancelled) {
          setConnection({ status: 'ok', health });
        }
      },
      (error: unknown) => {
        if (!cancelled) {
          setConnection({ status: 'error', message: errorMessage(error) });
        }
      },
    );

    return () => {
      cancelled = true;
    };
  }, []);

  const appCount = enabledCount;

  return (
    <section>
      <header className="mb-5">
        <h1 className="m-0 text-2xl font-bold tracking-tight md:text-3xl">Dashboard</h1>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
          A quick overview of your local SuperTools workspace.
        </p>
      </header>

      {connection.status === 'loading' ? (
        <DashboardSkeleton showHeading={false} />
      ) : (
        <div className="flex flex-col gap-4">
          <Card className="py-0">
            <CardContent className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <ServerIcon className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="m-0 text-xs font-medium text-muted-foreground">
                  API Connection
                </p>
                {connection.status === 'ok' ? (
                  <p className="m-0 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold text-foreground">
                    <span className="inline-flex items-center gap-1.5">
                      <CircleCheckIcon className="size-4 text-primary" />
                      Connected
                    </span>
                    <span className="text-xs font-normal text-muted-foreground">
                      Version {connection.health.version} is responding normally.
                    </span>
                  </p>
                ) : (
                  <div className="mt-0.5">
                    <p className="m-0 flex items-center gap-1.5 text-sm font-semibold text-destructive">
                      <CircleAlertIcon className="size-4" />
                      Unreachable
                    </p>
                    <p className="m-0 mt-0.5 break-words text-xs text-muted-foreground">
                      {connection.message}
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="flex min-w-0 items-start gap-3 sm:border-l sm:border-border sm:pl-6">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                <PackageIcon className="size-4" />
              </span>
              <div className="min-w-0">
                <p className="m-0 text-xs font-medium text-muted-foreground">
                  Installed Apps
                </p>
                {appsStatus === 'loading' ? (
                  <div className="mt-1 flex items-center gap-2">
                    <Skeleton className="h-5 w-8" />
                    <span className="text-xs text-muted-foreground">Loading Apps…</span>
                  </div>
                ) : (
                  <p className="m-0 mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="text-lg font-semibold leading-none tracking-tight text-foreground">
                      {appCount}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {appCount === 0
                        ? toolRegistry.length === 0
                          ? 'No Apps Yet'
                          : 'No Apps Enabled'
                        : `${appCount} ${appCount === 1 ? 'app' : 'apps'} available from the sidebar.`}
                    </span>
                  </p>
                )}
              </div>
            </div>
            </CardContent>
          </Card>
          <WorldClocks />
          {(showTasksCard || showBookmarksCard) && (
            <div
              className={cn(
                'grid items-stretch gap-4',
                showTasksCard && showBookmarksCard && 'lg:grid-cols-2',
              )}
            >
              {showTasksCard && <DashboardTasksCard />}
              {showBookmarksCard && <DashboardFavoriteBookmarksCard />}
            </div>
          )}
          {(showProjectsCard || showVaultCard) && (
            <div
              className={cn(
                'grid items-stretch gap-4',
                showProjectsCard && showVaultCard && 'lg:grid-cols-2',
              )}
            >
              {showProjectsCard && <DashboardOpenProjectsCard />}
              {showVaultCard && <DashboardFavoriteVaultFilesCard />}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

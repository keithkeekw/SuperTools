import { useEffect, useMemo, useState } from 'react';
import type { Project, ProjectStatus } from '@supertools/shared';
import { Archive, ArrowDown, ArrowUp, WarningCircle, DownloadSimple, PencilSimple, Plus, ArrowCounterClockwise, MagnifyingGlass, Trash, X } from '@phosphor-icons/react'
import { Link, useSearchParams } from 'react-router-dom';
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  archiveProject,
  createProject,
  deleteProject,
  getProjects,
  unarchiveProject,
  updateProject,
} from '@/api';
import { ProjectExportDialog } from './ProjectExportDialog';
import {
  ProjectFormDialog,
  type ProjectFormValues,
} from './ProjectFormDialog';
import { ProjectProgress } from './ProjectProgress';
import {
  downloadProjectsTableExport,
  type ProjectExportFormat,
} from './project-export';
import {
  PROJECT_STATUS_FILTER_OPTIONS,
  errorMessage,
  fileToBase64,
  filterAndSortProjects,
  formatProjectDate,
  projectStatusBadgeClass,
  projectStatusLabel,
  type ProjectSortKey,
  type SortDirection,
} from './project-utils';

function isStatusFilter(value: string | null): value is ProjectStatus | 'all' {
  return (
    value === 'all' ||
    value === 'initiate' ||
    value === 'in_progress' ||
    value === 'on_hold' ||
    value === 'completed'
  );
}

function isSortKey(value: string | null): value is ProjectSortKey {
  return (
    value === 'title' ||
    value === 'dueDate' ||
    value === 'status' ||
    value === 'progress'
  );
}

export default function ProjectsTool() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [projects, setProjects] = useState<Project[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  const search = searchParams.get('q') ?? '';
  const statusFilterValue = searchParams.get('status');
  const statusFilter = isStatusFilter(statusFilterValue)
    ? statusFilterValue
    : 'all';
  const dueFrom = searchParams.get('dueFrom') ?? '';
  const dueTo = searchParams.get('dueTo') ?? '';
  const sortKeyValue = searchParams.get('sort');
  const sortKey = isSortKey(sortKeyValue) ? sortKeyValue : 'dueDate';
  const sortDirection: SortDirection =
    searchParams.get('dir') === 'desc' ? 'desc' : 'asc';
  const tab = searchParams.get('tab') === 'archived' ? 'archived' : 'active';
  const activeCount = projects.filter((project) => !project.archived).length;
  const archivedCount = projects.filter((project) => project.archived).length;

  function updateParam(key: string, value: string, defaultValue: string) {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value.length === 0 || value === defaultValue) {
          next.delete(key);
        } else {
          next.set(key, value);
        }
        return next;
      },
      { replace: true },
    );
  }

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    getProjects().then(
      (list) => {
        if (cancelled) return;
        setProjects(list);
        setStatus('ready');
      },
      (loadError: unknown) => {
        if (cancelled) return;
        setStatus('error');
        setError(errorMessage(loadError));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const filteredProjects = useMemo(
    () =>
      filterAndSortProjects(
        projects.filter((project) =>
          tab === 'archived' ? project.archived : !project.archived,
        ),
        {
          search,
          status: statusFilter,
          dueFrom,
          dueTo,
          sortKey,
          sortDirection,
        },
      ),
    [
      projects,
      tab,
      search,
      statusFilter,
      dueFrom,
      dueTo,
      sortKey,
      sortDirection,
    ],
  );

  const hasActiveFilters =
    search.trim().length > 0 ||
    statusFilter !== 'all' ||
    dueFrom.length > 0 ||
    dueTo.length > 0;

  function clearFilters() {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('q');
        next.delete('status');
        next.delete('dueFrom');
        next.delete('dueTo');
        return next;
      },
      { replace: true },
    );
  }

  function toggleSort(key: Exclude<ProjectSortKey, 'status'> | 'status') {
    if (sortKey === key) {
      updateParam('dir', sortDirection === 'asc' ? 'desc' : 'asc', 'asc');
    } else {
      updateParam('sort', key, 'dueDate');
      updateParam('dir', 'asc', 'asc');
    }
  }

  async function handleSaveProject(
    values: ProjectFormValues,
    project: Project | null,
  ) {
    setActionError(null);
    const attachments = await Promise.all(
      values.files.map(async (file) => ({
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        dataBase64: await fileToBase64(file),
      })),
    );
    const base = {
      title: values.title,
      description: values.description.length > 0 ? values.description : null,
      objectives: values.objectives.length > 0 ? values.objectives : null,
      startDate: values.startDate,
      dueDate: values.dueDate,
      onHold: values.onHold,
      stakeholders: values.stakeholders,
    };
    if (project) {
      const updated = await updateProject(project.id, {
        ...base,
        ...(attachments.length > 0 ? { attachments } : {}),
        ...(values.removedAttachmentIds.length > 0
          ? { removeAttachmentIds: values.removedAttachmentIds }
          : {}),
      });
      setProjects((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
    } else {
      await createProject({
        ...base,
        ...(attachments.length > 0 ? { attachments } : {}),
      });
      setReloadToken((value) => value + 1);
    }
  }

  async function handleArchiveProject(project: Project, archived: boolean) {
    setActionError(null);
    try {
      const updated = archived
        ? await archiveProject(project.id)
        : await unarchiveProject(project.id);
      setProjects((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
    } catch (archiveError) {
      setActionError(errorMessage(archiveError));
    }
  }

  async function handleDeleteProject() {
    if (!deleteTarget) return;
    setDeletePending(true);
    setDeleteError(null);
    try {
      await deleteProject(deleteTarget.id);
      setProjects((current) =>
        current.filter((item) => item.id !== deleteTarget.id),
      );
      setDeleteTarget(null);
    } catch (deleteFailure) {
      setDeleteError(errorMessage(deleteFailure));
    } finally {
      setDeletePending(false);
    }
  }

  function handleExport(format: ProjectExportFormat) {
    downloadProjectsTableExport(filteredProjects, format);
  }

  function sortIcon(key: ProjectSortKey) {
    if (sortKey !== key) return null;
    return sortDirection === 'asc' ? (
      <ArrowUp className="size-3.5" />
    ) : (
      <ArrowDown className="size-3.5" />
    );
  }

  return (
    <section>
      <header className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="m-0 text-2xl font-bold tracking-tight md:text-3xl">
            Projects
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Manage projects, tasks, milestones, and timelines.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => setExportOpen(true)}
            disabled={filteredProjects.length === 0}
          >
            <DownloadSimple data-icon="inline-start" />
            Export
          </Button>
          <Button
            type="button"
            onClick={() => {
              setEditingProject(null);
              setDialogOpen(true);
            }}
          >
            <Plus data-icon="inline-start" />
            Add Project
          </Button>
        </div>
      </header>

      {actionError && (
        <Alert variant="destructive" className="mb-4">
          <WarningCircle />
          <AlertTitle>Unable to Update Projects</AlertTitle>
          <AlertDescription>{actionError}</AlertDescription>
          <AlertAction>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setActionError(null)}
            >
              Dismiss
            </Button>
          </AlertAction>
        </Alert>
      )}

      <Tabs
        value={tab}
        onValueChange={(value) => {
          if (value === 'active' || value === 'archived') {
            updateParam('tab', value, 'active');
          }
        }}
        className="mb-5"
      >
        <TabsList className="h-9 w-full max-w-xs p-1">
          <TabsTrigger value="active" className="gap-1.5 px-4">
            Active{' '}
            <span className="tabular-nums opacity-70">({activeCount})</span>
          </TabsTrigger>
          <TabsTrigger value="archived" className="gap-1.5 px-4">
            Archived{' '}
            <span className="tabular-nums opacity-70">({archivedCount})</span>
          </TabsTrigger>
        </TabsList>
      </Tabs>

      <div className="mb-5 flex flex-col gap-3 rounded-2xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-52 flex-1">
            <MagnifyingGlass className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => updateParam('q', event.target.value, '')}
              placeholder="Search projects..."
              className="h-9 pl-8"
              aria-label="Search projects"
            />
          </div>
          <Select
            items={PROJECT_STATUS_FILTER_OPTIONS}
            value={statusFilter}
            onValueChange={(value) => {
              if (typeof value === 'string' && isStatusFilter(value)) {
                updateParam('status', value, 'all');
              }
            }}
          >
            <SelectTrigger
              className="h-9 w-44"
              aria-label="Filter by status"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PROJECT_STATUS_FILTER_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            type="date"
            value={dueFrom}
            onChange={(event) =>
              updateParam('dueFrom', event.target.value, '')
            }
            className="h-9 w-40"
            aria-label="Due date from"
            title="Due date from"
          />
          <Input
            type="date"
            value={dueTo}
            onChange={(event) => updateParam('dueTo', event.target.value, '')}
            className="h-9 w-40"
            aria-label="Due date to"
            title="Due date to"
          />
          {hasActiveFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={clearFilters}
            >
              <X data-icon="inline-start" />
              Clear
            </Button>
          )}
        </div>
      </div>

      {status === 'loading' ? (
        <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-4">
          {[0, 1, 2, 3].map((row) => (
            <Skeleton key={row} className="h-10 w-full" />
          ))}
        </div>
      ) : status === 'error' ? (
        <Alert variant="destructive">
          <WarningCircle />
          <AlertTitle>Unable to Load Projects</AlertTitle>
          <AlertDescription>{error ?? 'Unable to load projects.'}</AlertDescription>
          <AlertAction>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setReloadToken((value) => value + 1)}
            >
              Retry
            </Button>
          </AlertAction>
        </Alert>
      ) : projects.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-8 text-center">
          <p className="m-0 text-sm text-muted-foreground">
            No projects yet. Add your first project to get started.
          </p>
        </div>
      ) : filteredProjects.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-8 text-center">
          <p className="m-0 text-sm text-muted-foreground">
            No projects match your filters.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl border border-border bg-card p-2">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 hover:text-primary"
                    onClick={() => toggleSort('title')}
                  >
                    Title {sortIcon('title')}
                  </button>
                </TableHead>
                <TableHead>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 hover:text-primary"
                    onClick={() => toggleSort('dueDate')}
                  >
                    Due Date {sortIcon('dueDate')}
                  </button>
                </TableHead>
                <TableHead>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 hover:text-primary"
                    onClick={() => toggleSort('status')}
                  >
                    Status {sortIcon('status')}
                  </button>
                </TableHead>
                <TableHead>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 hover:text-primary"
                    onClick={() => toggleSort('progress')}
                  >
                    Progress {sortIcon('progress')}
                  </button>
                </TableHead>
                <TableHead className="w-16">Tasks</TableHead>
                <TableHead className="w-28 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredProjects.map((project) => (
                <TableRow key={project.id}>
                  <TableCell className="w-[30rem] max-w-[30rem] whitespace-nowrap">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <Link
                          to={`/tools/projects/${project.id}`}
                          title={project.title}
                          className="max-w-[24rem] truncate font-medium text-foreground hover:text-primary hover:underline"
                        >
                          {project.title}
                        </Link>
                        {project.archived && (
                          <Badge variant="secondary" className="shrink-0">
                            Archived
                          </Badge>
                        )}
                      </div>
                      {project.description && (
                        <span
                          className="block w-full truncate text-xs text-muted-foreground"
                          title={project.description}
                        >
                          {project.description}
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>{formatProjectDate(project.dueDate)}</TableCell>
                  <TableCell>
                    <Badge
                      variant="outline"
                      className={projectStatusBadgeClass(project.status)}
                    >
                      {projectStatusLabel(project.status)}
                    </Badge>
                  </TableCell>
                  <TableCell className="min-w-44">
                    <ProjectProgress value={project.progress} />
                  </TableCell>
                  <TableCell className="w-16">{project.taskCount}</TableCell>
                  <TableCell className="w-28">
                    <div className="flex justify-end gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Edit ${project.title}`}
                        title={`Edit ${project.title}`}
                        onClick={() => {
                          setEditingProject(project);
                          setDialogOpen(true);
                        }}
                      >
                        <PencilSimple />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`${project.archived ? 'Unarchive' : 'Archive'} ${project.title}`}
                        title={`${project.archived ? 'Unarchive' : 'Archive'} ${project.title}`}
                        className="text-muted-foreground hover:bg-muted hover:text-foreground"
                        onClick={() =>
                          void handleArchiveProject(project, !project.archived)
                        }
                      >
                        {project.archived ? <ArrowCounterClockwise /> : <Archive />}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Delete ${project.title}`}
                        title={`Delete ${project.title}`}
                        className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => {
                          setDeleteError(null);
                          setDeleteTarget(project);
                        }}
                      >
                        <Trash />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <ProjectFormDialog
        open={dialogOpen}
        project={editingProject}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) setEditingProject(null);
        }}
        onSubmit={handleSaveProject}
      />

      <ProjectExportDialog
        open={exportOpen}
        title="Export Projects"
        description={`Export ${filteredProjects.length} project${filteredProjects.length === 1 ? '' : 's'} from the current filtered and sorted result.`}
        count={filteredProjects.length}
        onOpenChange={setExportOpen}
        onExport={handleExport}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deletePending) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Project?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget
                ? `\u201c${deleteTarget.title}\u201d and all of its tasks, milestones, attachments, and dependencies will be permanently deleted.`
                : 'This project will be permanently deleted.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteError && (
            <Alert variant="destructive">
              <WarningCircle />
              <AlertTitle>Unable to Delete Project</AlertTitle>
              <AlertDescription>{deleteError}</AlertDescription>
            </Alert>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletePending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deletePending}
              onClick={(event) => {
                event.preventDefault();
                void handleDeleteProject();
              }}
            >
              {deletePending ? 'Deleting…' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  CreateProjectTaskRequest,
  Project,
  ProjectDetail,
  ProjectMilestone,
  ProjectTask,
  UpdateProjectTaskRequest,
} from '@supertools/shared';
import {
  ArchiveIcon,
  ArrowLeftIcon,
  CalendarRangeIcon,
  ChartGanttIcon,
  CircleAlertIcon,
  Columns3Icon,
  DownloadIcon,
  ListChecksIcon,
  PaperclipIcon,
  PencilIcon,
  PlusIcon,
  RotateCcwIcon,
  Trash2Icon,
} from 'lucide-react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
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
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  addProjectTaskDependency,
  archiveProject,
  createProjectMilestone,
  createProjectTask,
  deleteProjectMilestone,
  deleteProjectTask,
  deleteProjectTaskDependency,
  getProject,
  projectAttachmentUrl,
  projectTaskAttachmentUrl,
  unarchiveProject,
  updateProject,
  updateProjectMilestone,
  updateProjectTask,
} from '@/api';
import { ProjectExportDialog } from './ProjectExportDialog';
import {
  ProjectFormDialog,
  type ProjectFormValues,
} from './ProjectFormDialog';
import { ProjectGantt } from './ProjectGantt';
import { ProjectKanban } from './ProjectKanban';
import { ProjectMilestoneDialog } from './ProjectMilestoneDialog';
import { ProjectProgress } from './ProjectProgress';
import {
  ProjectTaskDialog,
  type ProjectTaskFormValues,
} from './ProjectTaskDialog';
import {
  downloadProjectDetailExport,
  type ProjectExportFormat,
} from './project-export';
import {
  errorMessage,
  fileToBase64,
  formatFileSize,
  formatProjectDate,
  groupTasksByCategory,
  projectStatusBadgeClass,
  projectStatusLabel,
  projectTaskStatusBadgeClass,
  projectTaskStatusLabel,
} from './project-utils';

export default function ProjectDetailPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [taskDialogOpen, setTaskDialogOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<ProjectTask | null>(null);
  const [deleteTaskTarget, setDeleteTaskTarget] = useState<ProjectTask | null>(
    null,
  );
  const [deleteTaskPending, setDeleteTaskPending] = useState(false);
  const [deleteTaskError, setDeleteTaskError] = useState<string | null>(null);
  const [projectDialogOpen, setProjectDialogOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [milestoneDialogOpen, setMilestoneDialogOpen] = useState(false);
  const [editingMilestone, setEditingMilestone] =
    useState<ProjectMilestone | null>(null);
  const [deleteMilestoneTarget, setDeleteMilestoneTarget] =
    useState<ProjectMilestone | null>(null);
  const [deleteMilestonePending, setDeleteMilestonePending] = useState(false);
  const [deleteMilestoneError, setDeleteMilestoneError] = useState<string | null>(
    null,
  );
  const tabValue = searchParams.get('tab');
  const tab =
    tabValue === 'gantt'
      ? 'gantt'
      : tabValue === 'kanban'
        ? 'kanban'
        : 'tasks';

  const loadProject = useCallback(
    async (showLoading: boolean) => {
      if (!projectId) return;
      if (showLoading) setStatus('loading');
      setError(null);
      try {
        const detail = await getProject(projectId);
        setProject(detail);
        setStatus('ready');
      } catch (loadError) {
        setStatus('error');
        setError(errorMessage(loadError));
      }
    },
    [projectId],
  );

  useEffect(() => {
    void loadProject(true);
  }, [loadProject]);

  const taskGroups = useMemo(
    () => groupTasksByCategory(project?.tasks ?? []),
    [project?.tasks],
  );

  function setTab(next: 'tasks' | 'gantt' | 'kanban') {
    setSearchParams(
      (current) => {
        const params = new URLSearchParams(current);
        if (next === 'tasks') params.delete('tab');
        else params.set('tab', next);
        return params;
      },
      { replace: true },
    );
  }

  function openCreateTask() {
    setEditingTask(null);
    setTaskDialogOpen(true);
  }

  function openEditTask(task: ProjectTask) {
    setEditingTask(task);
    setTaskDialogOpen(true);
  }

  async function handleSaveTask(
    values: ProjectTaskFormValues,
    task: ProjectTask | null,
  ) {
    if (!project) return;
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
      category: values.category.length > 0 ? values.category : null,
      status: values.status,
      startDate: values.startDate,
      dueDate: values.dueDate,
      notes: values.notes.length > 0 ? values.notes : null,
      progress: values.progress,
      isMilestone: values.isMilestone,
      dependsOnIds: values.dependsOnIds,
    };
    if (task) {
      const input: UpdateProjectTaskRequest = {
        ...base,
        ...(attachments.length > 0 ? { attachments } : {}),
        ...(values.removedAttachmentIds.length > 0
          ? { removeAttachmentIds: values.removedAttachmentIds }
          : {}),
      };
      await updateProjectTask(project.id, task.id, input);
    } else {
      const input: CreateProjectTaskRequest = {
        ...base,
        ...(attachments.length > 0 ? { attachments } : {}),
      };
      await createProjectTask(project.id, input);
    }
    await loadProject(false);
  }

  async function handleDeleteTask() {
    if (!project || !deleteTaskTarget) return;
    setDeleteTaskPending(true);
    setDeleteTaskError(null);
    try {
      await deleteProjectTask(project.id, deleteTaskTarget.id);
      setDeleteTaskTarget(null);
      await loadProject(false);
    } catch (deleteError) {
      setDeleteTaskError(errorMessage(deleteError));
    } finally {
      setDeleteTaskPending(false);
    }
  }

  async function handleSaveProject(
    values: ProjectFormValues,
    existing: Project | null,
  ) {
    if (!existing) return;
    const attachments = await Promise.all(
      values.files.map(async (file) => ({
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        dataBase64: await fileToBase64(file),
      })),
    );
    await updateProject(existing.id, {
      title: values.title,
      description: values.description.length > 0 ? values.description : null,
      startDate: values.startDate,
      dueDate: values.dueDate,
      onHold: values.onHold,
      stakeholders: values.stakeholders,
      ...(attachments.length > 0 ? { attachments } : {}),
      ...(values.removedAttachmentIds.length > 0
        ? { removeAttachmentIds: values.removedAttachmentIds }
        : {}),
    });
    await loadProject(false);
  }

  async function handleUpdateTaskDates(
    taskId: string,
    startDate: string,
    dueDate: string,
  ) {
    if (!project) return;
    await updateProjectTask(project.id, taskId, { startDate, dueDate });
    await loadProject(false);
  }

  async function handleCreateDependency(
    taskId: string,
    dependsOnTaskId: string,
  ) {
    if (!project) return;
    await addProjectTaskDependency(project.id, taskId, dependsOnTaskId);
    await loadProject(false);
  }

  async function handleDeleteDependency(
    taskId: string,
    dependsOnTaskId: string,
  ) {
    if (!project) return;
    await deleteProjectTaskDependency(project.id, taskId, dependsOnTaskId);
    await loadProject(false);
  }

  async function handleUpdateMilestoneDate(
    milestoneId: string,
    date: string,
  ) {
    if (!project) return;
    await updateProjectMilestone(project.id, milestoneId, { date });
    await loadProject(false);
  }

  async function handleUpdateTaskStatus(
    taskId: string,
    status: ProjectTask['status'],
  ) {
    if (!project) return;
    await updateProjectTask(project.id, taskId, { status });
    await loadProject(false);
  }

  async function handleSaveMilestone(
    values: { title: string; date: string },
    milestone: ProjectMilestone | null,
  ) {
    if (!project) return;
    setActionError(null);
    if (milestone) {
      await updateProjectMilestone(project.id, milestone.id, values);
    } else {
      await createProjectMilestone(project.id, values);
    }
    await loadProject(false);
  }

  async function handleDeleteMilestone() {
    if (!project || !deleteMilestoneTarget) return;
    setDeleteMilestonePending(true);
    setDeleteMilestoneError(null);
    try {
      await deleteProjectMilestone(project.id, deleteMilestoneTarget.id);
      setDeleteMilestoneTarget(null);
      await loadProject(false);
    } catch (deleteError) {
      setDeleteMilestoneError(errorMessage(deleteError));
    } finally {
      setDeleteMilestonePending(false);
    }
  }

  async function handleArchiveToggle() {
    if (!project) return;
    setActionError(null);
    try {
      if (project.archived) {
        await unarchiveProject(project.id);
      } else {
        await archiveProject(project.id);
      }
      await loadProject(false);
    } catch (archiveError) {
      setActionError(errorMessage(archiveError));
    }
  }

  if (status === 'loading') {
    return (
      <section className="flex flex-col gap-4" role="status">
        <span className="sr-only">Loading project…</span>
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-64 w-full" />
      </section>
    );
  }

  if (status === 'error' || !project) {
    return (
      <section className="flex flex-col gap-4">
        <Link
          to="/tools/projects"
          className="inline-flex w-fit items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeftIcon className="size-4" />
          Back to Projects
        </Link>
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>Unable to Load Project</AlertTitle>
          <AlertDescription>{error ?? 'Project not found.'}</AlertDescription>
          <AlertAction>
            <Button variant="outline" size="sm" onClick={() => void loadProject(true)}>
              Retry
            </Button>
          </AlertAction>
        </Alert>
      </section>
    );
  }

  const taskById = new Map(project.tasks.map((task) => [task.id, task]));

  return (
    <section>
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            to="/tools/projects"
            className="mb-2 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeftIcon className="size-4" />
            Back to Projects
          </Link>
          <h1 className="m-0 text-2xl font-bold tracking-tight md:text-3xl">
            {project.title}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => void handleArchiveToggle()}
          >
            {project.archived ? (
              <RotateCcwIcon data-icon="inline-start" />
            ) : (
              <ArchiveIcon data-icon="inline-start" />
            )}
            {project.archived ? 'Unarchive Project' : 'Archive Project'}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setExportOpen(true)}
          >
            <DownloadIcon data-icon="inline-start" />
            Export
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => setProjectDialogOpen(true)}
          >
            <PencilIcon data-icon="inline-start" />
            Edit Project
          </Button>
        </div>
      </header>

      {actionError && (
        <Alert variant="destructive" className="mb-4">
          <CircleAlertIcon />
          <AlertTitle>Unable to Update Project</AlertTitle>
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

      <Card className="mb-5 gap-3">
        <CardHeader>
          <CardTitle>Project Details</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <div className="grid gap-2 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground">Status:</span>
                <Badge
                  variant="outline"
                  className={projectStatusBadgeClass(project.status)}
                >
                  {projectStatusLabel(project.status)}
                </Badge>
                {project.archived && <Badge variant="secondary">Archived</Badge>}
              </div>
              <div>
                <span className="text-muted-foreground">Start Date: </span>
                {formatProjectDate(project.startDate)}
              </div>
              <div>
                <span className="text-muted-foreground">Due Date: </span>
                {formatProjectDate(project.dueDate)}
              </div>
              <div>
                <span className="text-muted-foreground">Tasks: </span>
                {project.taskCount}
              </div>
              {project.stakeholders.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-muted-foreground">Stakeholders:</span>
                  {project.stakeholders.map((name) => (
                    <Badge key={name} variant="secondary">
                      {name}
                    </Badge>
                  ))}
                </div>
              )}
              {project.description && (
                <div className="whitespace-pre-wrap text-muted-foreground">
                  {project.description}
                </div>
              )}
              {project.attachments.length > 0 && (
                <div className="flex flex-col gap-1">
                  <span className="text-muted-foreground">Attachments:</span>
                  <div className="flex flex-wrap gap-1.5">
                    {project.attachments.map((attachment) => (
                      <a
                        key={attachment.id}
                        href={projectAttachmentUrl(project.id, attachment.id)}
                        download={attachment.name}
                        className="inline-flex max-w-72 items-center gap-1.5 rounded-full border border-border bg-muted/30 px-2.5 py-1 text-xs text-primary hover:bg-muted"
                        title={`Download ${attachment.name}`}
                      >
                        <PaperclipIcon className="size-3 shrink-0" />
                        <span className="truncate">{attachment.name}</span>
                        <span className="text-muted-foreground">
                          {formatFileSize(attachment.size)}
                        </span>
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="flex flex-col justify-center gap-2 rounded-xl border border-border bg-muted/20 p-4">
              <span className="text-xs font-medium text-muted-foreground">
                Project Progress
              </span>
              <ProjectProgress value={project.progress} className="text-base" />
              <span className="text-xs text-muted-foreground">
                Average of {' '}
                {project.tasks.length === 0
                  ? '0 tasks'
                  : `${project.tasks.length} task${project.tasks.length === 1 ? '' : 's'}`}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      <Tabs
        value={tab}
        onValueChange={(value) => {
          if (value === 'tasks' || value === 'gantt' || value === 'kanban') {
            setTab(value);
          }
        }}
        className="mb-4"
      >
        <TabsList className="h-9 w-full max-w-md p-1">
          <TabsTrigger value="tasks" className="gap-1.5 px-4">
            <ListChecksIcon className="size-3.5" />
            Tasks{' '}
            <span className="tabular-nums opacity-70">
              ({project.tasks.length})
            </span>
          </TabsTrigger>
          <TabsTrigger value="gantt" className="gap-1.5 px-4">
            <ChartGanttIcon className="size-3.5" />
            Gantt chart
          </TabsTrigger>
          <TabsTrigger value="kanban" className="gap-1.5 px-4">
            <Columns3Icon className="size-3.5" />
            Kanban board
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {tab === 'tasks' ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="m-0 text-sm text-muted-foreground">
              Tasks grouped by category.
            </p>
            <Button type="button" size="sm" onClick={openCreateTask}>
              <PlusIcon data-icon="inline-start" />
              Add Task
            </Button>
          </div>

          {project.tasks.length === 0 ? (
            <div className="rounded-2xl border border-border bg-card p-8 text-center">
              <p className="m-0 mb-3 text-sm text-muted-foreground">
                No tasks yet. Add a task to start tracking progress.
              </p>
              <Button type="button" size="sm" onClick={openCreateTask}>
                <PlusIcon data-icon="inline-start" />
                Add Task
              </Button>
            </div>
          ) : (
            taskGroups.map((group) => (
              <div
                key={group.category}
                className="rounded-2xl border border-border bg-card p-4"
              >
                <div className="mb-3 flex items-center gap-2">
                  <h2 className="m-0 font-heading text-base font-semibold">
                    {group.category}
                  </h2>
                  <Badge variant="secondary">{group.tasks.length}</Badge>
                </div>
                <div className="flex flex-col gap-3">
                  {group.tasks.map((task) => (
                    <div
                      key={task.id}
                      className="rounded-xl border border-border bg-background p-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-foreground">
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
                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                            <span className="inline-flex items-center gap-1">
                              <CalendarRangeIcon className="size-3.5" />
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
                            onClick={() => openEditTask(task)}
                          >
                            <PencilIcon />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Delete ${task.title}`}
                            title={`Delete ${task.title}`}
                            className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                            onClick={() => {
                              setDeleteTaskError(null);
                              setDeleteTaskTarget(task);
                            }}
                          >
                            <Trash2Icon />
                          </Button>
                        </div>
                      </div>
                      <ProjectProgress
                        value={task.progress}
                        className="mt-3 max-w-md"
                      />
                      {task.notes && (
                        <p className="m-0 mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
                          {task.notes}
                        </p>
                      )}
                      {task.attachments.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {task.attachments.map((attachment) => (
                            <a
                              key={attachment.id}
                              href={projectTaskAttachmentUrl(
                                project.id,
                                task.id,
                                attachment.id,
                              )}
                              download={attachment.name}
                              className="inline-flex max-w-64 items-center gap-1.5 rounded-full border border-border bg-muted/30 px-2.5 py-1 text-xs text-primary hover:bg-muted"
                              title={`Download ${attachment.name}`}
                            >
                              <PaperclipIcon className="size-3 shrink-0" />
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
              </div>
            ))
          )}
        </div>
      ) : tab === 'gantt' ? (
        <ProjectGantt
          project={project}
          onUpdateTaskDates={handleUpdateTaskDates}
          onCreateDependency={handleCreateDependency}
          onDeleteDependency={handleDeleteDependency}
          onUpdateMilestoneDate={handleUpdateMilestoneDate}
          onAddMilestone={() => {
            setEditingMilestone(null);
            setMilestoneDialogOpen(true);
          }}
          onEditMilestone={(milestone) => {
            setEditingMilestone(milestone);
            setMilestoneDialogOpen(true);
          }}
          onRequestDeleteMilestone={(milestone) => {
            setDeleteMilestoneError(null);
            setDeleteMilestoneTarget(milestone);
          }}
        />
      ) : (
        <ProjectKanban
          project={project}
          onUpdateTaskStatus={handleUpdateTaskStatus}
          onEditTask={openEditTask}
          onDeleteTask={(task) => {
            setDeleteTaskError(null);
            setDeleteTaskTarget(task);
          }}
          onAddTask={openCreateTask}
        />
      )}

      <ProjectTaskDialog
        open={taskDialogOpen}
        projectId={project.id}
        task={editingTask}
        tasks={project.tasks}
        onOpenChange={(open) => {
          setTaskDialogOpen(open);
          if (!open) setEditingTask(null);
        }}
        onSubmit={handleSaveTask}
      />

      <ProjectFormDialog
        open={projectDialogOpen}
        project={project}
        onOpenChange={setProjectDialogOpen}
        onSubmit={handleSaveProject}
      />

      <ProjectMilestoneDialog
        open={milestoneDialogOpen}
        milestone={editingMilestone}
        onOpenChange={(open) => {
          setMilestoneDialogOpen(open);
          if (!open) setEditingMilestone(null);
        }}
        onSubmit={handleSaveMilestone}
      />

      <ProjectExportDialog
        open={exportOpen}
        title="Export Project"
        description="Export project details, tasks, milestones, and attachment filenames as CSV or XLSX."
        count={1}
        onOpenChange={setExportOpen}
        onExport={(format: ProjectExportFormat) =>
          downloadProjectDetailExport(project, format)
        }
      />

      <AlertDialog
        open={deleteTaskTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleteTaskPending) {
            setDeleteTaskTarget(null);
            setDeleteTaskError(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Task?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTaskTarget
                ? `\u201c${deleteTaskTarget.title}\u201d will be permanently deleted. Dependencies pointing to it will also be removed.`
                : 'This task will be permanently deleted.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteTaskError && (
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertTitle>Unable to Delete Task</AlertTitle>
              <AlertDescription>{deleteTaskError}</AlertDescription>
            </Alert>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteTaskPending}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleteTaskPending}
              onClick={(event) => {
                event.preventDefault();
                void handleDeleteTask();
              }}
            >
              {deleteTaskPending ? 'Deleting…' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={deleteMilestoneTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleteMilestonePending) {
            setDeleteMilestoneTarget(null);
            setDeleteMilestoneError(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Milestone?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteMilestoneTarget
                ? `\u201c${deleteMilestoneTarget.title}\u201d will be permanently deleted.`
                : 'This milestone will be permanently deleted.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteMilestoneError && (
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertTitle>Unable to Delete Milestone</AlertTitle>
              <AlertDescription>{deleteMilestoneError}</AlertDescription>
            </Alert>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMilestonePending}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deleteMilestonePending}
              onClick={(event) => {
                event.preventDefault();
                void handleDeleteMilestone();
              }}
            >
              {deleteMilestonePending ? 'Deleting…' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

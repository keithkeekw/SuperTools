import { useEffect, useMemo, useRef, useState } from 'react';
import type { ProjectDetail, ProjectMilestone, ProjectTask } from '@supertools/shared';
import {
  CircleAlertIcon,
  FlagIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
  XIcon,
} from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Gantt } from '@/components/reui/gantt/gantt';
import { GanttNav } from '@/components/reui/gantt/gantt-nav';
import { GanttView } from '@/components/reui/gantt/gantt-view';
import type {
  GanttEvent,
  GanttProposedUpdate,
  GanttResource,
} from '@/components/reui/gantt/gantt-types';
import {
  addProjectDays,
  errorMessage,
  formatProjectDate,
  groupTasksByCategory,
  parseProjectDate,
  projectDateToIso,
} from './project-utils';

type ProjectGanttData =
  | { kind: 'task'; task: ProjectTask }
  | { kind: 'milestone'; milestone: ProjectMilestone };

interface ConnectorDragState {
  sourceEventId: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  targetEventId: string | null;
}

function taskIdFromEvent(eventId: string): string | null {
  return eventId.startsWith('task:') ? eventId.slice('task:'.length) : null;
}

function buildGanttData(project: ProjectDetail): {
  resources: GanttResource[];
  events: GanttEvent<ProjectGanttData>[];
} {
  const groups = groupTasksByCategory(project.tasks);
  const resources: GanttResource[] = [];
  if (project.milestones.length > 0) {
    resources.push({
      id: 'group:project-milestones',
      title: 'Milestones',
      scheduleMode: 'single',
      children: project.milestones.map((milestone) => ({
        id: `milestone:${milestone.id}`,
        title: milestone.title,
        scheduleMode: 'single',
      })),
    });
  }
  for (const group of groups) {
    const groupId = `category:${group.category}`;
    resources.push({
      id: groupId,
      title: group.category,
      scheduleMode: 'single',
      children: group.tasks.map((task) => ({
        id: `task:${task.id}`,
        title: task.title,
        scheduleMode: 'single',
      })),
    });
  }
  const events: GanttEvent<ProjectGanttData>[] = [];
  for (const task of project.tasks) {
    const dueDate = parseProjectDate(task.dueDate);
    const start = task.isMilestone
      ? dueDate
      : parseProjectDate(task.startDate);
    const end = task.isMilestone ? dueDate : addProjectDays(dueDate, 1);
    events.push({
      id: `task:${task.id}`,
      title: task.title,
      start,
      end,
      allDay: true,
      progress: task.progress,
      resourceId: `task:${task.id}`,
      dependencies: task.dependsOnIds.map((id) => `task:${id}`),
      resizable: !task.isMilestone,
      data: { kind: 'task', task },
    });
  }
  for (const milestone of project.milestones) {
    const date = parseProjectDate(milestone.date);
    events.push({
      id: `milestone:${milestone.id}`,
      title: milestone.title,
      start: date,
      end: date,
      allDay: true,
      color: 'var(--warning)',
      resourceId: `milestone:${milestone.id}`,
      data: { kind: 'milestone', milestone },
    });
  }
  return { resources, events };
}

export function ProjectGantt({
  project,
  onUpdateTaskDates,
  onCreateDependency,
  onDeleteDependency,
  onUpdateMilestoneDate,
  onAddMilestone,
  onEditMilestone,
  onRequestDeleteMilestone,
}: {
  project: ProjectDetail;
  onUpdateTaskDates: (
    taskId: string,
    startDate: string,
    dueDate: string,
  ) => Promise<void>;
  onCreateDependency: (
    taskId: string,
    dependsOnTaskId: string,
  ) => Promise<void>;
  onDeleteDependency: (
    taskId: string,
    dependsOnTaskId: string,
  ) => Promise<void>;
  onUpdateMilestoneDate: (
    milestoneId: string,
    date: string,
  ) => Promise<void>;
  onAddMilestone: () => void;
  onEditMilestone: (milestone: ProjectMilestone) => void;
  onRequestDeleteMilestone: (milestone: ProjectMilestone) => void;
}) {
  const { resources, events: baseEvents } = useMemo(
    () => buildGanttData(project),
    [project],
  );
  const [events, setEvents] =
    useState<GanttEvent<ProjectGanttData>[]>(baseEvents);
  const [selectedDependency, setSelectedDependency] = useState<string | null>(
    null,
  );
  const [connectorDrag, setConnectorDrag] =
    useState<ConnectorDragState | null>(null);
  const connectorDragRef = useRef<ConnectorDragState | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setEvents(baseEvents);
    setSelectedDependency((current) => {
      if (!current) return current;
      const [fromId, toId] = current.split('->');
      const toTask = toId ? taskIdFromEvent(toId) : null;
      const task = project.tasks.find((item) => item.id === toTask);
      if (!task || !fromId) return null;
      return task.dependsOnIds.includes(fromId.slice('task:'.length))
        ? current
        : null;
    });
  }, [baseEvents, project.tasks]);

  connectorDragRef.current = connectorDrag;

  const anchorDate = useMemo(() => {
    const dates = [
      project.startDate,
      project.dueDate,
      ...project.tasks.map((task) => task.startDate),
      ...project.milestones.map((milestone) => milestone.date),
    ]
      .filter(Boolean)
      .sort();
    return parseProjectDate(dates[0] ?? project.dueDate);
  }, [project]);

  function handleEventUpdate(
    update: GanttProposedUpdate<ProjectGanttData>,
  ): boolean | { start?: Date; end?: Date } {
    const data = update.event.data;
    if (!data) return false;
    const previousEvent = update.event;
    const revert = () => {
      setEvents((current) =>
        current.map((event) =>
          event.id === previousEvent.id ? previousEvent : event,
        ),
      );
    };
    setError(null);

    if (data.kind === 'milestone') {
      if (update.source === 'resize-start' || update.source === 'resize-end') {
        return false;
      }
      const date = projectDateToIso(update.start);
      if (date !== data.milestone.date) {
        void onUpdateMilestoneDate(data.milestone.id, date).catch(
          (updateError: unknown) => {
            revert();
            setError(errorMessage(updateError));
          },
        );
      }
      return { start: update.start, end: update.start };
    }

    const task = data.task;
    if (task.isMilestone) {
      if (update.source === 'resize-start' || update.source === 'resize-end') {
        return false;
      }
      const date = projectDateToIso(update.start);
      if (date !== task.dueDate) {
        void onUpdateTaskDates(task.id, date, date).catch(
          (updateError: unknown) => {
            revert();
            setError(errorMessage(updateError));
          },
        );
      }
      return { start: update.start, end: update.start };
    }

    const startDate = projectDateToIso(update.start);
    const dueDate = projectDateToIso(addProjectDays(update.end, -1));
    if (dueDate < startDate) return false;
    if (startDate !== task.startDate || dueDate !== task.dueDate) {
      void onUpdateTaskDates(task.id, startDate, dueDate).catch(
        (updateError: unknown) => {
          revert();
          setError(errorMessage(updateError));
        },
      );
    }
    return true;
  }

  function handleCanDrop(update: GanttProposedUpdate<ProjectGanttData>): boolean {
    const data = update.event.data;
    if (!data) return false;
    if (data.kind === 'milestone') {
      return update.source === 'drag' || update.source === 'keyboard';
    }
    if (data.task.isMilestone) {
      return update.source === 'drag' || update.source === 'keyboard';
    }
    return update.end.getTime() > update.start.getTime();
  }

  function handleConnectorStart(
    event: React.PointerEvent<HTMLElement>,
    sourceEventId: string,
  ) {
    event.preventDefault();
    event.stopPropagation();
    if (!sourceEventId.startsWith('task:')) return;
    const bar = (event.currentTarget as HTMLElement).closest<HTMLElement>(
      '[data-event-id]',
    );
    const rect = bar?.getBoundingClientRect();
    setConnectorDrag({
      sourceEventId,
      startX: rect ? rect.right : event.clientX,
      startY: rect ? rect.top + rect.height / 2 : event.clientY,
      x: event.clientX,
      y: event.clientY,
      targetEventId: null,
    });
  }

  useEffect(() => {
    if (!connectorDrag?.sourceEventId) return;
    const sourceEventId = connectorDrag.sourceEventId;

    const handlePointerMove = (event: PointerEvent) => {
      const target = document
        .elementFromPoint(event.clientX, event.clientY)
        ?.closest<HTMLElement>('[data-event-id]');
      const targetId = target?.dataset.eventId ?? null;
      setConnectorDrag((current) =>
        current
          ? {
              ...current,
              x: event.clientX,
              y: event.clientY,
              targetEventId:
                targetId &&
                targetId !== sourceEventId &&
                targetId.startsWith('task:')
                  ? targetId
                  : null,
            }
          : current,
      );
    };

    const handlePointerUp = () => {
      const current = connectorDragRef.current;
      setConnectorDrag(null);
      const sourceTaskId = taskIdFromEvent(sourceEventId);
      const targetTaskId = current?.targetEventId
        ? taskIdFromEvent(current.targetEventId)
        : null;
      if (!sourceTaskId || !targetTaskId) return;
      setError(null);
      void onCreateDependency(targetTaskId, sourceTaskId).catch(
        (createError: unknown) => setError(errorMessage(createError)),
      );
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [connectorDrag?.sourceEventId, onCreateDependency]);

  async function removeDependencyByKey(key: string) {
    const [fromEventId, toEventId] = key.split('->');
    if (!fromEventId || !toEventId) return;
    const fromTaskId = taskIdFromEvent(fromEventId);
    const toTaskId = taskIdFromEvent(toEventId);
    if (!fromTaskId || !toTaskId) return;
    setError(null);
    try {
      await onDeleteDependency(toTaskId, fromTaskId);
      setSelectedDependency((current) => (current === key ? null : current));
    } catch (deleteError) {
      setError(errorMessage(deleteError));
    }
  }

  useEffect(() => {
    if (!selectedDependency) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Delete' && event.key !== 'Backspace') return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      void removeDependencyByKey(selectedDependency);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedDependency, onDeleteDependency]);

  const selectedDependencyLabel = useMemo(() => {
    if (!selectedDependency) return null;
    const [fromEventId, toEventId] = selectedDependency.split('->');
    const fromTask = project.tasks.find(
      (task) => fromEventId && taskIdFromEvent(fromEventId) === task.id,
    );
    const toTask = project.tasks.find(
      (task) => toEventId && taskIdFromEvent(toEventId) === task.id,
    );
    if (!fromTask || !toTask) return null;
    return `${toTask.title} depends on ${fromTask.title}`;
  }, [selectedDependency, project.tasks]);

  const hasAnything = project.tasks.length > 0 || project.milestones.length > 0;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onAddMilestone}
          >
            <PlusIcon data-icon="inline-start" />
            Add Milestone
          </Button>
          <span className="text-xs text-muted-foreground">
            Drag bars to move, edges to resize, and the round handle to link tasks.
            Click an arrow to select a dependency.
          </span>
        </div>
        {selectedDependency && selectedDependencyLabel && (
          <div className="flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-2.5 py-1.5 text-xs">
            <span className="text-foreground">{selectedDependencyLabel}</span>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => void removeDependencyByKey(selectedDependency)}
            >
              <Trash2Icon data-icon="inline-start" />
              Remove dependency
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Clear dependency selection"
              onClick={() => setSelectedDependency(null)}
            >
              <XIcon />
            </Button>
          </div>
        )}
      </div>

      {project.milestones.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-3">
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <FlagIcon className="size-3.5" />
            Project Milestones
          </span>
          {project.milestones.map((milestone) => (
            <div
              key={milestone.id}
              className="flex items-center gap-1 rounded-full border border-border bg-muted/30 px-2 py-0.5 text-xs"
            >
              <span className="font-medium text-foreground">
                {milestone.title}
              </span>
              <span className="text-muted-foreground">
                {formatProjectDate(milestone.date)}
              </span>
              <button
                type="button"
                aria-label={`Edit milestone ${milestone.title}`}
                title={`Edit milestone ${milestone.title}`}
                onClick={() => onEditMilestone(milestone)}
                className="ml-1 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <PencilIcon className="size-3" />
              </button>
              <button
                type="button"
                aria-label={`Delete milestone ${milestone.title}`}
                title={`Delete milestone ${milestone.title}`}
                onClick={() => onRequestDeleteMilestone(milestone)}
                className="rounded p-0.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2Icon className="size-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {error && (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>Unable to Update Timeline</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {!hasAnything ? (
        <div className="flex min-h-52 flex-col items-center justify-center rounded-2xl border border-border bg-card p-6 text-center">
          <p className="m-0 text-sm text-muted-foreground">
            Add tasks or milestones to see the Gantt chart.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <Gantt<ProjectGanttData>
            className="h-[560px] text-xs"
            resources={resources}
            events={events}
            onEventsChange={setEvents}
            defaultScale="month"
            defaultDate={anchorDate}
            initialCenter="anchor"
            scrollbars="native"
            rowCheckboxes={false}
            summaryBars={false}
            baselineBars={false}
            displayScheduleHint={false}
            displayCreateTaskHint={false}
            dragCreate={false}
            offscreenIndicators
            infiniteScroll
            zoomControl
            wheelZoom
            offDays
            barLabel="auto"
            treePanel={{ width: 260, minWidth: 200, maxWidth: 420, nameColumnWidth: 200 }}
            interactions={{ selectSlot: false, drag: true, resize: true }}
            canDropEvent={handleCanDrop}
            onEventUpdate={handleEventUpdate}
            selectedDependencyKey={selectedDependency}
            onDependencyClick={(fromId, toId) => {
              const key = `${fromId}->${toId}`;
              setSelectedDependency((current) =>
                current === key ? null : key,
              );
            }}
            renderEvent={(props) => {
              const data = props.occurrence.event.data;
              if (!data || data.kind !== 'task') {
                return <span className="truncate font-medium">{props.occurrence.event.title}</span>;
              }
              const milestone =
                props.occurrence.start.getTime() ===
                props.occurrence.end.getTime();
              return (
                <>
                  {!milestone && (
                    <span className="truncate pr-3 font-medium">
                      {props.occurrence.event.title}
                    </span>
                  )}
                  {!milestone && (
                    <span className="ml-auto shrink-0 pr-2 text-[10px] opacity-80">
                      {data.task.progress}%
                    </span>
                  )}
                  <span
                    data-slot="gantt-connector-handle"
                    role="button"
                    tabIndex={-1}
                    aria-label={`Create dependency from ${data.task.title}`}
                    title="Drag to create dependency"
                    onPointerDown={(event) =>
                      handleConnectorStart(event, props.occurrence.eventId)
                    }
                    onClick={(event) => event.stopPropagation()}
                    className="absolute -right-1 top-1/2 z-10 flex size-3 -translate-y-1/2 cursor-crosshair items-center justify-center rounded-full border border-primary bg-background shadow-sm"
                  >
                    <span className="size-1.5 rounded-full bg-primary" />
                  </span>
                </>
              );
            }}
            classNames={{ event: 'overflow-visible', dependencies: 'text-muted-foreground/80' }}
          >
            <GanttNav />
            <GanttView />
          </Gantt>
        </div>
      )}

      {connectorDrag && (
        <svg className="pointer-events-none fixed inset-0 z-[100] size-full">
          <line
            x1={connectorDrag.startX}
            y1={connectorDrag.startY}
            x2={connectorDrag.x}
            y2={connectorDrag.y}
            stroke={
              connectorDrag.targetEventId
                ? 'var(--color-primary)'
                : 'var(--muted-foreground)'
            }
            strokeWidth={2}
            strokeDasharray="5 4"
          />
          <circle
            cx={connectorDrag.x}
            cy={connectorDrag.y}
            r={4}
            fill="var(--color-primary)"
          />
        </svg>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import type {
  ChatCheckpoint,
  ChatMessage,
  ChatSource,
  ChatToolCall,
  ChatTraceStep,
} from '@supertools/shared';
import {
  ChevronDownIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  FileTextIcon,
  GitBranchIcon,
  GlobeIcon,
  HistoryIcon,
  LoaderCircleIcon,
  RotateCcwIcon,
  WrenchIcon,
  XIcon,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { MarkdownContent } from '@/components/markdown-content';
import { Textarea } from '@/components/ui/textarea';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from '@/components/ui/trace';

function formatChatTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function ChainOfThoughtTrace({
  trace,
  reasoning,
  streaming,
}: {
  trace: ChatTraceStep[];
  reasoning: string | null;
  streaming: boolean;
}) {
  const [open, setOpen] = useState<boolean | undefined>(undefined);
  if (trace.length === 0 && (!reasoning || reasoning.trim().length === 0)) {
    return null;
  }
  const running =
    streaming || trace.some((step) => step.status === 'running');
  const failed = trace.some((step) => step.status === 'error');
  return (
    <Trace>
      <TraceCollapsible
        open={open ?? running}
        onOpenChange={setOpen}
      >
        <TraceCollapsibleTrigger>
          <TraceLine
            status={running ? 'running' : failed ? 'error' : undefined}
          >
            <TraceIcon>
              {running ? (
                <LoaderCircleIcon className="animate-spin" />
              ) : failed ? (
                <CircleAlertIcon />
              ) : (
                <CircleCheckIcon />
              )}
            </TraceIcon>
            <TraceTitle>{running ? 'Thinking…' : 'Chain of Thought'}</TraceTitle>
            {trace.length > 0 && (
              <TraceDescription>
                {trace.length} step{trace.length === 1 ? '' : 's'}
              </TraceDescription>
            )}
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent keepMounted>
          <div className="flex flex-col gap-2">
            {reasoning && reasoning.trim().length > 0 && (
              <div className="rounded-md border border-border bg-muted/30 p-2 text-xs leading-relaxed whitespace-pre-wrap text-foreground">
                {reasoning}
              </div>
            )}
            {trace.length > 0 && (
              <Trace>
                {trace.map((step) => (
                  <TraceLine
                    key={step.id}
                    status={
                      step.status === 'running'
                        ? 'running'
                        : step.status === 'error'
                          ? 'error'
                          : step.status === 'pending'
                            ? 'pending'
                            : undefined
                    }
                  >
                    <TraceIcon>
                      {step.status === 'running' ? (
                        <LoaderCircleIcon className="animate-spin" />
                      ) : step.status === 'error' ? (
                        <CircleAlertIcon />
                      ) : step.status === 'pending' ? (
                        <LoaderCircleIcon />
                      ) : (
                        <CircleCheckIcon />
                      )}
                    </TraceIcon>
                    <TraceTitle>{step.title}</TraceTitle>
                    {step.detail && (
                      <TraceDescription>{step.detail}</TraceDescription>
                    )}
                  </TraceLine>
                ))}
              </Trace>
            )}
          </div>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}

export function ToolsPanel({ tools }: { tools: ChatToolCall[] }) {
  const [open, setOpen] = useState(false);
  if (tools.length === 0) return null;
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="flex flex-col gap-1.5"
    >
      <CollapsibleTrigger
        type="button"
        title={open ? 'Collapse tools' : 'Expand tools'}
        className="flex w-fit items-center gap-1.5 rounded-md text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronDownIcon
          className={cn(
            'size-3.5 transition-transform',
            !open && '-rotate-90',
          )}
          aria-hidden="true"
        />
        <WrenchIcon className="size-3.5" aria-hidden="true" />
        Tools
        <span className="rounded-full border border-border bg-muted/40 px-1.5 text-[10px] tabular-nums">
          {tools.length}
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="flex flex-col gap-1.5">
          {tools.map((tool) => (
            <div
              key={tool.id}
              className="rounded-lg border border-border bg-muted/20 p-2 text-xs"
            >
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-medium text-foreground">
                  {tool.name}
                </span>
                <Badge
                  variant="outline"
                  className={cn(
                    'h-5',
                    tool.status === 'complete' &&
                      'border-success/30 bg-success/10 text-success',
                    tool.status === 'error' &&
                      'border-destructive/25 bg-destructive/10 text-destructive',
                  )}
                >
                  {tool.status === 'running'
                    ? 'Running'
                    : tool.status === 'error'
                      ? 'Error'
                      : 'Done'}
                </Badge>
              </div>
              <p className="m-0 mt-1 break-words text-muted-foreground">
                <span className="font-medium text-foreground">Input:</span>{' '}
                {tool.input || '—'}
              </p>
              {tool.error ? (
                <p className="m-0 mt-1 break-words text-destructive">
                  {tool.error}
                </p>
              ) : tool.output ? (
                <details className="mt-1">
                  <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
                    Result
                  </summary>
                  <pre className="m-0 mt-1 max-h-48 overflow-auto rounded bg-background p-1.5 whitespace-pre-wrap break-words font-mono text-[11px] text-muted-foreground">
                    {tool.output.slice(0, 2000)}
                  </pre>
                </details>
              ) : null}
            </div>
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function SourcesPanel({ sources }: { sources: ChatSource[] }) {
  const [open, setOpen] = useState(false);
  if (sources.length === 0) return null;
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className="flex flex-col gap-1.5"
    >
      <CollapsibleTrigger
        type="button"
        title={open ? 'Collapse sources' : 'Expand sources'}
        className="flex w-fit items-center gap-1.5 rounded-md text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronDownIcon
          className={cn(
            'size-3.5 transition-transform',
            !open && '-rotate-90',
          )}
          aria-hidden="true"
        />
        <FileTextIcon className="size-3.5" aria-hidden="true" />
        Sources
        <span className="rounded-full border border-border bg-muted/40 px-1.5 text-[10px] tabular-nums">
          {sources.length}
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="flex flex-col gap-1">
          {sources.map((source) => (
            <a
              key={source.id}
              href={source.url ?? '#'}
              target={source.type === 'web' ? '_blank' : undefined}
              rel={source.type === 'web' ? 'noopener noreferrer' : undefined}
              download={source.type === 'file' ? source.title : undefined}
              title={
                source.type === 'web'
                  ? `Open ${source.url ?? source.title} in a new tab`
                  : `Download ${source.title}`
              }
              className="flex min-w-0 items-start gap-2 rounded-lg border border-border bg-muted/20 px-2.5 py-1.5 text-xs transition-colors hover:border-primary/30 hover:bg-muted/50"
            >
              {source.type === 'web' ? (
                <GlobeIcon
                  className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              ) : (
                <FileTextIcon
                  className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-foreground">
                  {source.title}
                </span>
                {source.subtitle && (
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {source.subtitle}
                  </span>
                )}
              </span>
            </a>
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function ContextUsagePanel({
  messages,
  providerLabel,
  model,
  webEnabled,
}: {
  messages: ChatMessage[];
  providerLabel: string;
  model: string;
  webEnabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const totalChars = messages.reduce((total, message) => {
    const attachmentChars = message.attachments.reduce(
      (sum, attachment) => sum + attachment.size,
      0,
    );
    return total + message.content.length + (message.reasoning?.length ?? 0) + attachmentChars;
  }, 0);
  const estimatedTokens = Math.ceil(totalChars / 4);
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="rounded-lg border border-border/70 bg-muted/20 px-2.5 py-1.5">
        <CollapsibleTrigger
          type="button"
          title="Show or hide context usage details"
          className="flex w-full items-center justify-between gap-2 text-left text-xs"
        >
          <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-muted-foreground">
            <span className="font-medium text-foreground">Context</span>
            <span>~{estimatedTokens.toLocaleString()} tokens</span>
            <span>·</span>
            <span className="truncate">
              {providerLabel}: {model}
            </span>
            {webEnabled && (
              <Badge variant="secondary" className="h-5">
                Web enabled
              </Badge>
            )}
          </span>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="mt-2 grid gap-1 border-t border-border pt-2 text-xs text-muted-foreground sm:grid-cols-2">
            <span>Messages: {messages.length}</span>
            <span>Approx. tokens: {estimatedTokens.toLocaleString()}</span>
            <span>
              Attachments:{' '}
              {messages.reduce(
                (total, message) => total + message.attachments.length,
                0,
              )}
            </span>
            <span>Web tools: {webEnabled ? 'Enabled' : 'Off'}</span>
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
}

export function PlanPanel({
  message,
  onApprove,
  busy,
}: {
  message: ChatMessage;
  onApprove: (messageId: string, plan: string) => void;
  busy: boolean;
}) {
  const [planText, setPlanText] = useState(message.content);
  useEffect(() => {
    setPlanText(message.content);
  }, [message.content]);
  const approved = message.planStatus === 'approved';
  if (approved) {
    return (
      <div className="rounded-xl border border-success/30 bg-success/5 p-3">
        <div className="mb-1.5 flex items-center gap-2">
          <Badge variant="outline" className="border-success/30 bg-success/10 text-success">
            Plan approved
          </Badge>
        </div>
        <MarkdownContent content={message.content} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-xl border border-warning/30 bg-warning/5 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium text-foreground">Plan</span>
        <Badge variant="outline" className="border-warning/30 bg-warning/10 text-warning">
          Pending approval
        </Badge>
      </div>
      <Textarea
        value={planText}
        onChange={(event) => setPlanText(event.target.value)}
        rows={6}
        className="min-h-32 max-h-72 resize-y overflow-y-auto bg-background"
        placeholder="Edit the plan before approving…"
        aria-label="Editable plan"
        title="Edit the plan before approving"
        disabled={busy}
      />
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button
          type="button"
          size="sm"
          disabled={busy || planText.trim().length === 0}
          title="Approve the plan and continue to the final answer"
          onClick={() => onApprove(message.id, planText)}
        >
          {busy ? 'Continuing…' : 'Approve & Continue'}
        </Button>
      </div>
    </div>
  );
}

export function CheckpointsPanel({
  checkpoints,
  busy,
  onRestore,
  onBranch,
}: {
  checkpoints: ChatCheckpoint[];
  busy: boolean;
  onRestore: (checkpoint: ChatCheckpoint) => void;
  onBranch: (checkpoint: ChatCheckpoint) => void;
}) {
  const [open, setOpen] = useState(false);
  if (checkpoints.length === 0) return null;
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <div className="rounded-xl border border-border bg-card px-3 py-2">
        <CollapsibleTrigger
          type="button"
          title="Show or hide checkpoints"
          className="flex w-full items-center justify-between gap-2 text-left text-xs"
        >
          <span className="flex items-center gap-1.5 font-medium text-foreground">
            <HistoryIcon className="size-3.5" aria-hidden="true" />
            Checkpoints ({checkpoints.length})
          </span>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="mt-2 flex max-h-56 flex-col gap-1.5 overflow-y-auto border-t border-border pt-2">
            {checkpoints.map((checkpoint) => (
              <div
                key={checkpoint.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/20 px-2.5 py-1.5 text-xs"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-foreground">
                    {checkpoint.label}
                  </span>
                  <span className="text-muted-foreground">
                    {formatChatTime(checkpoint.createdAt)}
                  </span>
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={busy}
                    title="Restore conversation to this checkpoint"
                    onClick={() => onRestore(checkpoint)}
                  >
                    <RotateCcwIcon data-icon="inline-start" />
                    Restore
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={busy}
                    title="Create a new chat thread from this checkpoint"
                    onClick={() => onBranch(checkpoint)}
                  >
                    <GitBranchIcon data-icon="inline-start" />
                    Branch
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
}

export function QueuePanel({
  items,
  onRemove,
}: {
  items: { id: string; content: string }[];
  onRemove: (id: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-1.5 rounded-xl border border-warning/30 bg-warning/5 p-2.5">
      <span className="text-xs font-medium text-foreground">
        Queued ({items.length})
      </span>
      {items.map((item) => (
        <div
          key={item.id}
          className="flex items-center gap-2 rounded-md border border-border bg-background px-2 py-1 text-xs"
        >
          <span className="min-w-0 flex-1 truncate" title={item.content}>
            {item.content}
          </span>
          <button
            type="button"
            onClick={() => onRemove(item.id)}
            aria-label="Remove queued message"
            title="Remove queued message"
            className="inline-flex size-5 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <XIcon className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}

export function formatCheckpointTime(value: string): string {
  return formatChatTime(value);
}

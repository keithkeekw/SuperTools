import { useEffect, useState } from 'react';
import type { ComponentProps, FormEvent, KeyboardEvent } from 'react';
import type {
  AskMessage,
  AskSource,
  AskStep,
  AskThreadSummary,
  Employee,
} from '@supertools/shared';
import {
  ArrowUpIcon,
  CheckIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CopyIcon,
  FileTextIcon,
  LoaderCircleIcon,
  PlusIcon,
  SparklesIcon,
  SquareIcon,
  Trash2Icon,
} from 'lucide-react';
import { Link } from 'react-router-dom';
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
import {
  Bubble,
  BubbleContent,
} from '@/components/ui/bubble';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from '@/components/ui/input-group';
import {
  Message,
  MessageContent,
  MessageFooter,
  MessageHeader,
} from '@/components/ui/message';
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '@/components/ui/message-scroller';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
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
import { NoteMarkdown } from './NoteMarkdown';
import { formatIsoDate } from './ems-note-utils';
import { errorMessage } from './ems-utils';
import { useAskChat } from './useAskChat';

const STARTER_SUGGESTIONS = [
  'Summarize the key points from this employee’s notes.',
  'What strengths are consistently mentioned?',
  'What areas for improvement are noted?',
  'What recent feedback has been recorded?',
];

function AskChainOfThought({
  steps,
  streaming,
}: {
  steps: AskStep[];
  streaming: boolean;
}) {
  const [open, setOpen] = useState<boolean | undefined>(undefined);
  const running = steps.some((step) => step.status === 'running');
  const failed = steps.some((step) => step.status === 'error');

  return (
    <Trace>
      <TraceCollapsible open={open ?? (running || streaming)} onOpenChange={setOpen}>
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
            <TraceTitle>
              {running
                ? 'Reviewing employee notes'
                : `Researched in ${steps.length} step${steps.length === 1 ? '' : 's'}`}
            </TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent keepMounted>
          <Trace>
            {steps.map((step) => (
              <TraceLine
                key={step.key}
                status={
                  step.status === 'running'
                    ? 'running'
                    : step.status === 'error'
                      ? 'error'
                      : undefined
                }
              >
                <TraceIcon>
                  {step.status === 'running' ? (
                    <LoaderCircleIcon className="animate-spin" />
                  ) : step.status === 'error' ? (
                    <CircleAlertIcon />
                  ) : (
                    <CircleCheckIcon />
                  )}
                </TraceIcon>
                <TraceTitle>{step.label}</TraceTitle>
                {step.detail && (
                  <TraceDescription>{step.detail}</TraceDescription>
                )}
              </TraceLine>
            ))}
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}

function AskSources({ sources }: { sources: AskSource[] }) {
  return (
    <Trace>
      <TraceCollapsible defaultOpen>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceIcon>
              <FileTextIcon />
            </TraceIcon>
            <TraceTitle>
              Used {sources.length} source{sources.length === 1 ? '' : 's'}
            </TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent keepMounted>
          <Trace>
            {sources.map((source) => (
              <TraceLine key={source.noteId}>
                <TraceIcon>
                  <FileTextIcon />
                </TraceIcon>
                <TraceTitle>{source.title}</TraceTitle>
                <TraceDescription>
                  {formatIsoDate(source.noteDate)} · {source.noteTypeName}
                </TraceDescription>
              </TraceLine>
            ))}
          </Trace>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}

function formatMessageTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function MessageAction({
  label,
  children,
  ...props
}: ComponentProps<typeof Button> & { label: string }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            {...props}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>
        <p>{label}</p>
      </TooltipContent>
    </Tooltip>
  );
}

function AskMessageBubble({
  message,
  streaming,
}: {
  message: AskMessage;
  streaming: boolean;
}) {
  const isUser = message.role === 'user';
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(false), 2000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copyMessage() {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
    } catch {
      // Clipboard may be unavailable in restricted contexts.
    }
  }

  const timeLabel = formatMessageTime(message.createdAt);

  return (
    <Message align={isUser ? 'end' : 'start'}>
      <MessageContent className={isUser ? 'items-end gap-2' : 'gap-2'}>
        {isUser ? (
          <Bubble align="end" variant="default">
            <BubbleContent className="whitespace-pre-wrap">
              {message.content}
            </BubbleContent>
          </Bubble>
        ) : (
          <>
            <MessageHeader className="px-0">
              <span>Ask AI</span>
              {timeLabel && (
                <span className="ml-auto font-normal">{timeLabel}</span>
              )}
            </MessageHeader>
            {message.steps.length > 0 && (
              <AskChainOfThought steps={message.steps} streaming={streaming} />
            )}
            {message.content.length > 0 ? (
              <>
                <div className="[&_.prose>*:first-child]:mt-0 [&_.prose>*:last-child]:mb-0 [&_ol]:my-1.5 [&_p]:my-1.5 [&_pre]:my-2 [&_ul]:my-1.5">
                  <NoteMarkdown content={message.content} />
                </div>
                {message.sources.length > 0 && (
                  <AskSources sources={message.sources} />
                )}
                <MessageFooter className="gap-1 px-0">
                  <MessageAction
                    label={copied ? 'Copied' : 'Copy response'}
                    onClick={() => void copyMessage()}
                  >
                    {copied ? <CheckIcon /> : <CopyIcon />}
                  </MessageAction>
                </MessageFooter>
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
                <LoaderCircleIcon className="size-3.5 animate-spin" />
                Thinking…
              </span>
            )}
          </>
        )}
      </MessageContent>
    </Message>
  );
}

export function EmployeeAskDrawer({
  open,
  onOpenChange,
  employee,
  hasNotes,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employee: Employee;
  hasNotes: boolean;
}) {
  const {
    threads,
    activeThreadId,
    messages,
    threadsStatus,
    threadStatus,
    configStatus,
    chatSettings,
    error,
    streamError,
    sending,
    chatConfigured,
    embeddingsConfigured,
    ready,
    reload,
    selectThread,
    startNewChat,
    removeThread,
    sendMessage,
    stopStreaming,
    clearStreamError,
  } = useAskChat({ employeeId: employee.id, open, hasNotes });

  const [question, setQuestion] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<AskThreadSummary | null>(
    null,
  );
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setQuestion('');
      setDeleteTarget(null);
      setDeleteError(null);
    }
  }, [open]);

  const setupIssues: string[] = [];
  if (configStatus === 'ready') {
    if (!hasNotes) {
      setupIssues.push('Add notes for this employee before using Ask.');
    }
    if (!chatConfigured) {
      setupIssues.push(
        chatSettings?.provider === 'deepseek'
          ? 'Configure DeepSeek under Settings → AI.'
          : 'Configure an OpenAI-compatible chat provider under Settings → AI.',
      );
    }
    if (!embeddingsConfigured) {
      setupIssues.push(
        'Configure the embeddings provider under Settings → AI so Ask can retrieve this employee’s notes.',
      );
    }
  }

  const latestAssistant = [...messages]
    .reverse()
    .find((message) => message.role === 'assistant');
  const followUpSuggestions =
    latestAssistant && latestAssistant.content.length > 0
      ? latestAssistant.suggestions
      : [];
  const showFollowUps =
    ready && !sending && followUpSuggestions.length > 0;

  const threadItems = [
    { value: 'new', label: 'New Chat' },
    ...threads.map((thread) => ({ value: thread.id, label: thread.title })),
  ];

  function submitQuestion(raw: string) {
    if (sendMessage(raw)) {
      setQuestion('');
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submitQuestion(question);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submitQuestion(question);
    }
  }

  async function handleDeleteThread() {
    if (!deleteTarget || deletePending) {
      return;
    }
    setDeletePending(true);
    setDeleteError(null);
    try {
      await removeThread(deleteTarget.id);
      setDeleteTarget(null);
    } catch (deleteFailure) {
      setDeleteError(errorMessage(deleteFailure));
    } finally {
      setDeletePending(false);
    }
  }

  const activeThread = threads.find((thread) => thread.id === activeThreadId);
  const configError = configStatus === 'error' || threadsStatus === 'error';

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent
          side="right"
          className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-2xl"
        >
          <SheetHeader className="gap-2 border-b border-border p-3 pr-10">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <SparklesIcon aria-hidden="true" className="size-4" />
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <div className="flex min-w-0 items-center gap-2">
                  <SheetTitle className="min-w-0 flex-1 truncate text-sm font-semibold">
                    Ask · {employee.fullLegalName}
                  </SheetTitle>
                  <Badge
                    variant="outline"
                    className="h-5 shrink-0 px-1.5 text-[10px] font-medium"
                    title="Answers are grounded only in this employee's profile details and notes"
                  >
                    Profile + notes only
                  </Badge>
                </div>
                <SheetDescription
                  className="truncate text-xs"
                  title={[
                    employee.employeeId,
                    employee.departmentName,
                    employee.teamName,
                    employee.email,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                >
                  {[
                    employee.employeeId,
                    employee.departmentName,
                    employee.teamName,
                    employee.email,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </SheetDescription>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <Select
                items={threadItems}
                value={activeThreadId ?? 'new'}
                onValueChange={(value) => {
                  if (typeof value !== 'string') {
                    return;
                  }
                  if (value === 'new') {
                    startNewChat();
                  } else {
                    selectThread(value);
                  }
                }}
                disabled={sending || threadsStatus !== 'ready'}
              >
                <SelectTrigger
                  aria-label="Conversation"
                  title="Switch between saved conversations or start a new chat"
                  className="h-8 min-w-0 flex-1"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {threadItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {threads.length > 0 && (
                <Badge
                  variant="secondary"
                  className="hidden h-6 shrink-0 text-[10px] font-medium sm:inline-flex"
                  title={`${threads.length} saved conversation${
                    threads.length === 1 ? '' : 's'
                  }`}
                >
                  {threads.length} chat{threads.length === 1 ? '' : 's'}
                </Badge>
              )}
              <MessageAction
                label="New Chat"
                variant="outline"
                disabled={sending || !ready}
                onClick={startNewChat}
              >
                <PlusIcon />
              </MessageAction>
              {activeThread && (
                <MessageAction
                  label="Delete Conversation"
                  disabled={sending}
                  onClick={() => {
                    setDeleteError(null);
                    setDeleteTarget(activeThread);
                  }}
                  className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                >
                  <Trash2Icon />
                </MessageAction>
              )}
            </div>
          </SheetHeader>

          <div className="flex min-h-0 flex-1 flex-col">
            {configStatus === 'loading' || threadsStatus === 'loading' ? (
              <div
                role="status"
                className="flex flex-1 flex-col gap-3 p-4"
              >
                <span className="sr-only">Loading Ask…</span>
                <Skeleton className="h-20 w-3/4" />
                <Skeleton className="ml-auto h-12 w-2/3" />
                <Skeleton className="h-28 w-5/6" />
              </div>
            ) : configError ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6">
                <Alert variant="destructive">
                  <CircleAlertIcon />
                  <AlertTitle>Unable to Load Ask</AlertTitle>
                  <AlertDescription>
                    {error ?? 'Unable to load Ask data.'}
                  </AlertDescription>
                  <AlertAction>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={reload}
                    >
                      Retry
                    </Button>
                  </AlertAction>
                </Alert>
              </div>
            ) : setupIssues.length > 0 ? (
              <div className="flex flex-1 flex-col items-start gap-3 overflow-y-auto p-4">
                <Alert>
                  <CircleAlertIcon />
                  <AlertTitle>Ask Setup Required</AlertTitle>
                  <AlertDescription>
                    <ul className="m-0 list-disc pl-4">
                      {setupIssues.map((issue) => (
                        <li key={issue}>{issue}</li>
                      ))}
                    </ul>
                  </AlertDescription>
                  <AlertAction>
                    <Link
                      to="/settings?tab=ai"
                      className="whitespace-nowrap text-xs font-medium text-primary underline-offset-2 hover:underline"
                    >
                      Settings → AI
                    </Link>
                  </AlertAction>
                </Alert>
              </div>
            ) : threadStatus === 'loading' ? (
              <div
                role="status"
                className="flex flex-1 flex-col gap-3 p-4"
              >
                <span className="sr-only">Loading conversation…</span>
                <Skeleton className="h-20 w-3/4" />
                <Skeleton className="ml-auto h-12 w-2/3" />
                <Skeleton className="h-28 w-5/6" />
              </div>
            ) : threadStatus === 'error' ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6">
                <Alert variant="destructive">
                  <CircleAlertIcon />
                  <AlertTitle>Unable to Load Conversation</AlertTitle>
                  <AlertDescription>
                    {error ?? 'Unable to load this conversation.'}
                  </AlertDescription>
                  <AlertAction>
                    <Button variant="outline" size="sm" onClick={reload}>
                      Retry
                    </Button>
                  </AlertAction>
                </Alert>
              </div>
            ) : messages.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 overflow-y-auto p-6 text-center">
                <span className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <SparklesIcon aria-hidden="true" className="size-5" />
                </span>
                <div>
                  <h3 className="m-0 text-base font-semibold text-foreground">
                    Ask about {employee.fullLegalName}
                  </h3>
                  <p className="m-0 mt-1 max-w-md text-sm text-muted-foreground">
                    Ask a question about this employee. Answers use this
                    employee’s details and notes only and show the note sources
                    used.
                  </p>
                </div>
                {ready && (
                  <div className="flex max-w-lg flex-wrap justify-center gap-2">
                    {STARTER_SUGGESTIONS.map((suggestion) => (
                      <Button
                        key={suggestion}
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-auto max-w-full justify-start px-2.5 py-1.5 text-left text-xs whitespace-normal"
                        disabled={sending || !ready}
                        title={`Ask: ${suggestion}`}
                        onClick={() => submitQuestion(suggestion)}
                      >
                        {suggestion}
                      </Button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <MessageScrollerProvider autoScroll>
                <MessageScroller className="min-h-0 flex-1">
                  <MessageScrollerViewport className="px-4">
                    <MessageScrollerContent className="py-4">
                      {messages.map((message) => (
                        <MessageScrollerItem
                          key={message.id}
                          messageId={message.id}
                          scrollAnchor={message.role === 'user'}
                        >
                          <AskMessageBubble
                            message={message}
                            streaming={
                              sending &&
                              message.id.startsWith('streaming-assistant-')
                            }
                          />
                        </MessageScrollerItem>
                      ))}
                    </MessageScrollerContent>
                  </MessageScrollerViewport>
                  <MessageScrollerButton />
                </MessageScroller>
              </MessageScrollerProvider>
            )}

            <div className="flex flex-col gap-2 border-t border-border p-3">
              {streamError && (
                <Alert variant="destructive">
                  <CircleAlertIcon />
                  <AlertTitle>Ask Request Failed</AlertTitle>
                  <AlertDescription>{streamError}</AlertDescription>
                  <AlertAction>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={clearStreamError}
                    >
                      Dismiss
                    </Button>
                  </AlertAction>
                </Alert>
              )}
              {showFollowUps && (
                <div className="flex flex-wrap gap-2">
                  {followUpSuggestions.map((suggestion) => (
                    <Button
                      key={suggestion}
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-auto max-w-full justify-start px-2.5 py-1.5 text-left text-xs whitespace-normal"
                      disabled={sending || !ready}
                      title={`Ask: ${suggestion}`}
                      onClick={() => submitQuestion(suggestion)}
                    >
                      {suggestion}
                    </Button>
                  ))}
                </div>
              )}
              <form onSubmit={handleSubmit}>
                <InputGroup>
                  <InputGroupTextarea
                    value={question}
                    onChange={(event) => setQuestion(event.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder={
                      ready
                        ? 'Ask a question about this employee...'
                        : 'Ask is unavailable until setup is complete.'
                    }
                    aria-label="Ask a question"
                    title={
                      ready
                        ? 'Ask a question about this employee (Enter to send, Shift+Enter for newline)'
                        : 'Configure a chat provider and embeddings in Settings → AI to use Ask'
                    }
                    maxLength={2000}
                    disabled={!ready}
                    readOnly={sending}
                    className="min-h-16 max-h-40 p-3"
                  />
                  <InputGroupAddon
                    align="block-end"
                    className="justify-between"
                  >
                    <span className="px-1 text-[11px] text-muted-foreground">
                      {sending
                        ? 'Generating answer…'
                        : 'Uses this employee’s details and notes only'}
                    </span>
                    <InputGroupButton
                      type={sending ? 'button' : 'submit'}
                      variant="default"
                      size="icon-sm"
                      className="ml-auto rounded-full"
                      aria-label={
                        sending ? 'Stop generating' : 'Send question'
                      }
                      title={sending ? 'Stop generating' : 'Send question'}
                      disabled={
                        !ready || (!sending && question.trim().length === 0)
                      }
                      onClick={sending ? stopStreaming : undefined}
                    >
                      {sending ? <SquareIcon /> : <ArrowUpIcon />}
                    </InputGroupButton>
                  </InputGroupAddon>
                </InputGroup>
              </form>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !deletePending) {
            setDeleteTarget(null);
            setDeleteError(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Conversation?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget
                ? `“${deleteTarget.title}” and its messages will be permanently deleted.`
                : 'This conversation and its messages will be permanently deleted.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteError && (
            <Alert variant="destructive">
              <CircleAlertIcon />
              <AlertTitle>Unable to Delete Conversation</AlertTitle>
              <AlertDescription>{deleteError}</AlertDescription>
            </Alert>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletePending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={deletePending}
              onClick={() => {
                void handleDeleteThread();
              }}
            >
              {deletePending ? 'Deleting…' : 'Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

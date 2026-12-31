import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import type {
  AiChatSettings,
  ChatAttachment,
  ChatStreamEvent,
  ChatThread,
  ChatThreadSummary,
  DeepSeekSettings,
  VaultFile,
  WebSearchSettings,
} from '@supertools/shared';
import {
  CircleAlertIcon,
  GlobeIcon,
  ListChecksIcon,
  MessageSquareIcon,
  NotebookPenIcon,
  PaperclipIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  PlusIcon,
  SendIcon,
  SquareIcon,
  Trash2Icon,
  VaultIcon,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';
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
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupTextarea,
} from '@/components/ui/input-group';
import { Input } from '@/components/ui/input';
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '@/components/ui/message-scroller';
import { Skeleton } from '@/components/ui/skeleton';
import {
  createChatThread,
  deleteChatAttachment,
  deleteChatThread,
  getAiChatSettings,
  getChatThread,
  getChatThreads,
  getDeepSeekSettings,
  getWebSearchSettings,
  streamApproveChatPlan,
  streamChatMessage,
  streamEditChatMessage,
  updateChatThread,
  uploadChatAttachment,
} from '@/api';
import { fileToBase64 } from '@/tools/vault/vault-utils';
import { ChatMessageItem } from './ChatMessageItem';
import {
  ContextUsagePanel,
  QueuePanel,
} from './chat-components';
import { NotesPickerDialog } from './NotesPickerDialog';
import { VaultPickerDialog } from './VaultPickerDialog';

const MAX_ATTACHMENT_FILE_BYTES = 10 * 1024 * 1024;

interface QueuedMessage {
  id: string;
  content: string;
  planMode: boolean;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sortThreads(threads: ChatThreadSummary[]): ChatThreadSummary[] {
  return [...threads].sort((left, right) => {
    if (left.pinned !== right.pinned) return left.pinned ? -1 : 1;
    const updated = right.updatedAt.localeCompare(left.updatedAt);
    if (updated !== 0) return updated;
    return right.createdAt.localeCompare(left.createdAt);
  });
}

function makeQueueId(): string {
  return `queued-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export default function ChatTool() {
  const [threads, setThreads] = useState<ChatThreadSummary[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [activeThread, setActiveThread] = useState<ChatThread | null>(null);
  const [chatSettings, setChatSettings] = useState<AiChatSettings | null>(null);
  const [deepseekModel, setDeepseekModel] = useState<string>('deepseek-chat');
  const [webSettings, setWebSettings] = useState<WebSearchSettings | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [threadStatus, setThreadStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState('');
  const [planMode, setPlanMode] = useState(false);
  const [newThreadWebEnabled, setNewThreadWebEnabled] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachment[]>([]);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [queue, setQueue] = useState<QueuedMessage[]>([]);
  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [vaultPickerOpen, setVaultPickerOpen] = useState(false);
  const [notesPickerOpen, setNotesPickerOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<ChatThreadSummary | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ChatThreadSummary | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const sendingRef = useRef(false);
  const threadRequestRef = useRef(0);
  const activeThreadIdRef = useRef<string | null>(null);
  const queueRef = useRef<QueuedMessage[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const chatConfigured =
    chatSettings !== null &&
    (chatSettings.provider === 'deepseek'
      ? chatSettings.deepseekConfigured
      : chatSettings.openaiCompatible.configured);
  const providerLabel =
    chatSettings?.provider === 'openai_compatible'
      ? 'OpenRouter'
      : 'DeepSeek';
  const modelLabel =
    chatSettings?.provider === 'openai_compatible'
      ? chatSettings.openaiCompatible.chatModel
      : deepseekModel;
  const deepSeekWebAvailable =
    chatSettings?.provider === 'deepseek' &&
    chatSettings.deepseekConfigured === true;
  const webConfigured =
    deepSeekWebAvailable || (webSettings?.configured ?? false);
  const webEnabled = activeThread?.webEnabled ?? newThreadWebEnabled;
  const effectiveModelLabel =
    deepSeekWebAvailable && webEnabled ? 'deepseek-flash' : modelLabel;

  function setActiveThreadIdValue(id: string | null) {
    activeThreadIdRef.current = id;
    setActiveThreadId(id);
  }

  function updateQueue(next: QueuedMessage[]) {
    queueRef.current = next;
    setQueue(next);
  }

  function replaceThreadSummary(summary: ChatThreadSummary) {
    setThreads((current) =>
      sortThreads(
        current.some((thread) => thread.id === summary.id)
          ? current.map((thread) => (thread.id === summary.id ? summary : thread))
          : [summary, ...current],
      ),
    );
    setActiveThread((current) =>
      current && current.id === summary.id
        ? { ...current, ...summary }
        : current,
    );
  }

  function loadThread(threadId: string) {
    const requestId = ++threadRequestRef.current;
    setActiveThreadIdValue(threadId);
    setThreadStatus('loading');
    setError(null);
    setStreamError(null);
    setActionError(null);
    setEditingMessageId(null);
    setPendingAttachments([]);
    getChatThread(threadId).then(
      (thread) => {
        if (requestId !== threadRequestRef.current) return;
        setActiveThread(thread);
        setThreadStatus('ready');
      },
      (loadError: unknown) => {
        if (requestId !== threadRequestRef.current) return;
        setThreadStatus('error');
        setError(errorMessage(loadError));
      },
    );
  }

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);
    Promise.all([
      getChatThreads(),
      getAiChatSettings(),
      getWebSearchSettings(),
      getDeepSeekSettings(),
    ]).then(
      ([threadList, chat, web, deepseek]: [
        ChatThreadSummary[],
        AiChatSettings,
        WebSearchSettings,
        DeepSeekSettings,
      ]) => {
        if (cancelled) return;
        setThreads(sortThreads(threadList));
        setChatSettings(chat);
        setWebSettings(web);
        setDeepseekModel(deepseek.model);
        setStatus('ready');
        const first = threadList[0];
        if (first) {
          const requestId = ++threadRequestRef.current;
          setActiveThreadIdValue(first.id);
          setThreadStatus('loading');
          getChatThread(first.id).then(
            (thread) => {
              if (cancelled || requestId !== threadRequestRef.current) return;
              setActiveThread(thread);
              setThreadStatus('ready');
            },
            (loadError: unknown) => {
              if (cancelled || requestId !== threadRequestRef.current) return;
              setThreadStatus('error');
              setError(errorMessage(loadError));
            },
          );
        } else {
          setThreadStatus('ready');
        }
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

  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );

  async function ensureThread(): Promise<string> {
    const existing = activeThreadIdRef.current;
    if (existing) return existing;
    const created = await createChatThread({ webEnabled: newThreadWebEnabled });
    setThreads((current) => sortThreads([created, ...current]));
    setActiveThreadIdValue(created.id);
    setActiveThread({
      ...created,
      messages: [],
      checkpoints: [],
    });
    setThreadStatus('ready');
    return created.id;
  }

  function applyStreamEvent(event: ChatStreamEvent) {
    if (event.type === 'thread') {
      replaceThreadSummary(event.thread);
      return;
    }
    if (event.type === 'checkpoints') {
      setActiveThread((current) =>
        current && current.id === event.threadId
          ? { ...current, checkpoints: event.checkpoints }
          : current,
      );
      return;
    }
    if (event.type === 'message') {
      setActiveThread((current) => {
        if (!current) return current;
        if (current.messages.some((message) => message.id === event.message.id)) {
          return {
            ...current,
            messages: current.messages.map((message) =>
              message.id === event.message.id ? event.message : message,
            ),
          };
        }
        return {
          ...current,
          messages: [...current.messages, event.message],
          messageCount: current.messages.length + 1,
        };
      });
      return;
    }
    if (event.type === 'message-updated') {
      setActiveThread((current) =>
        current
          ? {
              ...current,
              messages: current.messages.map((message) =>
                message.id === event.message.id ? event.message : message,
              ),
            }
          : current,
      );
      return;
    }
    if (event.type === 'delta' || event.type === 'reasoning') {
      setActiveThread((current) => {
        if (!current) return current;
        return {
          ...current,
          messages: current.messages.map((message) => {
            if (message.id !== event.messageId) return message;
            if (event.type === 'delta') {
              return { ...message, content: `${message.content}${event.delta}` };
            }
            return {
              ...message,
              reasoning: `${message.reasoning ?? ''}${event.delta}`,
            };
          }),
        };
      });
      return;
    }
    if (event.type === 'trace') {
      setActiveThread((current) =>
        current
          ? {
              ...current,
              messages: current.messages.map((message) =>
                message.id === event.messageId
                  ? { ...message, trace: event.trace }
                  : message,
              ),
            }
          : current,
      );
      return;
    }
    if (event.type === 'tools') {
      setActiveThread((current) =>
        current
          ? {
              ...current,
              messages: current.messages.map((message) =>
                message.id === event.messageId
                  ? { ...message, tools: event.tools }
                  : message,
              ),
            }
          : current,
      );
      return;
    }
    if (event.type === 'sources') {
      setActiveThread((current) =>
        current
          ? {
              ...current,
              messages: current.messages.map((message) =>
                message.id === event.messageId
                  ? { ...message, sources: event.sources }
                  : message,
              ),
            }
          : current,
      );
      return;
    }
    if (event.type === 'done') {
      setActiveThread((current) =>
        current
          ? {
              ...current,
              messages: current.messages.map((message) =>
                message.id === event.message.id ? event.message : message,
              ),
            }
          : current,
      );
      return;
    }
    if (event.type === 'error') {
      setStreamError(event.message);
      if (event.messageId) {
        setActiveThread((current) =>
          current
            ? {
                ...current,
                messages: current.messages.map((message) =>
                  message.id === event.messageId
                    ? { ...message, status: 'error', error: event.message }
                    : message,
                ),
              }
            : current,
        );
      }
    }
  }

  async function performStream(
    threadId: string,
    starter: (
      signal: AbortSignal,
      onEvent: (event: ChatStreamEvent) => void,
    ) => Promise<void>,
  ) {
    if (sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    setStreamError(null);
    setActionError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    const state = {
      receivedDone: false,
      receivedError: false,
      aborted: false,
      failed: false,
    };
    try {
      await starter(controller.signal, (event) => {
        if (event.type === 'done') state.receivedDone = true;
        if (event.type === 'error') state.receivedError = true;
        applyStreamEvent(event);
      });
      if (
        !state.receivedDone &&
        !state.receivedError &&
        !controller.signal.aborted
      ) {
        state.failed = true;
        setStreamError('The Chat response stream ended unexpectedly.');
      }
    } catch (streamFailure) {
      if (controller.signal.aborted) {
        state.aborted = true;
      } else {
        state.failed = true;
        setStreamError(errorMessage(streamFailure));
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      sendingRef.current = false;
      setSending(false);
      if (state.aborted) {
        try {
          const thread = await getChatThread(threadId);
          if (activeThreadIdRef.current === threadId) {
            setActiveThread(thread);
          }
        } catch {
          // Ignore reload failures after stopping.
        }
      }
      getChatThreads().then(
        (list) => setThreads(sortThreads(list)),
        () => undefined,
      );
      if (!state.aborted && !state.failed && !state.receivedError) {
        const next = queueRef.current[0];
        if (next) {
          updateQueue(queueRef.current.slice(1));
          void sendNewMessage(next.content, next.planMode, [], false);
        }
      }
    }
  }

  async function sendNewMessage(
    raw: string,
    planForMessage: boolean,
    attachmentIds: string[],
    clearComposer = true,
  ) {
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (clearComposer) {
      setDraft('');
      setPlanMode(false);
      setEditingMessageId(null);
    }
    let threadId = activeThreadIdRef.current;
    if (!threadId) {
      try {
        threadId = await ensureThread();
      } catch (createError) {
        setActionError(errorMessage(createError));
        if (clearComposer) setDraft(raw);
        return;
      }
    }
    if (clearComposer) {
      setPendingAttachments([]);
    }
    await performStream(threadId, (signal, onEvent) =>
      streamChatMessage(
        threadId,
        { content: trimmed, attachmentIds, planMode: planForMessage },
        { signal, onEvent },
      ),
    );
  }

  async function saveEdit() {
    const threadId = activeThreadIdRef.current;
    const messageId = editingMessageId;
    const trimmed = draft.trim();
    if (!threadId || !messageId || !trimmed || sendingRef.current) return;
    const attachmentIds = pendingAttachments.map((attachment) => attachment.id);
    setDraft('');
    setEditingMessageId(null);
    setPlanMode(false);
    setPendingAttachments([]);
    await performStream(threadId, (signal, onEvent) =>
      streamEditChatMessage(
        threadId,
        messageId,
        { content: trimmed, attachmentIds },
        { signal, onEvent },
      ),
    );
  }

  function submitComposer() {
    const trimmed = draft.trim();
    if (!trimmed || !chatConfigured) return;
    if (editingMessageId) {
      void saveEdit();
      return;
    }
    if (sendingRef.current) {
      const item: QueuedMessage = {
        id: makeQueueId(),
        content: trimmed,
        planMode,
      };
      updateQueue([...queueRef.current, item]);
      setDraft('');
      setPlanMode(false);
      return;
    }
    const attachmentIds = pendingAttachments.map((attachment) => attachment.id);
    void sendNewMessage(trimmed, planMode, attachmentIds);
  }

  function handleComposerKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submitComposer();
    }
  }

  function stopStreaming() {
    abortRef.current?.abort();
  }

  function startNewChat() {
    abortRef.current?.abort();
    threadRequestRef.current += 1;
    setActiveThreadIdValue(null);
    setActiveThread(null);
    setThreadStatus('ready');
    setError(null);
    setStreamError(null);
    setActionError(null);
    setEditingMessageId(null);
    setPendingAttachments([]);
    setQueue([]);
    queueRef.current = [];
    setDraft('');
    setPlanMode(false);
    setNewThreadWebEnabled(false);
  }

  async function handleToggleWeb() {
    const next = !webEnabled;
    if (!activeThread) {
      setNewThreadWebEnabled(next);
      return;
    }
    setActionError(null);
    try {
      const updated = await updateChatThread(activeThread.id, {
        webEnabled: next,
      });
      replaceThreadSummary(updated);
    } catch (toggleError) {
      setActionError(errorMessage(toggleError));
    }
  }

  async function handleLocalFiles(files: File[]) {
    if (files.length === 0) return;
    let threadId: string;
    try {
      threadId = await ensureThread();
    } catch (createError) {
      setActionError(errorMessage(createError));
      return;
    }
    setUploadingAttachment(true);
    setActionError(null);
    const errors: string[] = [];
    let uploaded = 0;
    for (const file of files) {
      if (file.size === 0) {
        errors.push(`${file.name}: File is empty.`);
        continue;
      }
      if (file.size > MAX_ATTACHMENT_FILE_BYTES) {
        errors.push(`${file.name}: Attachments must be 10 MB or smaller.`);
        continue;
      }
      try {
        const dataBase64 = await fileToBase64(file);
        const attachment = await uploadChatAttachment(threadId, {
          kind: 'upload',
          name: file.name,
          mimeType: file.type,
          dataBase64,
        });
        setPendingAttachments((current) => [...current, attachment]);
        uploaded += 1;
      } catch (uploadError) {
        errors.push(`${file.name}: ${errorMessage(uploadError)}`);
      }
    }
    setUploadingAttachment(false);
    if (errors.length > 0) {
      setActionError(errors.join('\n'));
    }
    if (uploaded > 0) {
      setUploadingAttachment(false);
    }
  }

  async function handleVaultFileSelect(file: VaultFile) {
    setVaultPickerOpen(false);
    setUploadingAttachment(true);
    setActionError(null);
    try {
      const threadId = await ensureThread();
      const attachment = await uploadChatAttachment(threadId, {
        kind: 'vault',
        vaultFileId: file.id,
      });
      setPendingAttachments((current) => [...current, attachment]);
    } catch (attachError) {
      setActionError(errorMessage(attachError));
    } finally {
      setUploadingAttachment(false);
    }
  }

  async function handleNoteSelect(note: {
    id: string;
    title: string;
  }) {
    setNotesPickerOpen(false);
    setUploadingAttachment(true);
    setActionError(null);
    try {
      const threadId = await ensureThread();
      const attachment = await uploadChatAttachment(threadId, {
        kind: 'note',
        noteId: note.id,
      });
      setPendingAttachments((current) => [...current, attachment]);
    } catch (attachError) {
      setActionError(errorMessage(attachError));
    } finally {
      setUploadingAttachment(false);
    }
  }

  async function removePendingAttachment(attachment: ChatAttachment) {
    setPendingAttachments((current) =>
      current.filter((item) => item.id !== attachment.id),
    );
    try {
      await deleteChatAttachment(attachment.id);
    } catch {
      // Removal from the UI is already done; stale pending attachments are harmless.
    }
  }

  async function handleApprovePlan(messageId: string, planText: string) {
    const threadId = activeThreadIdRef.current;
    if (!threadId || sendingRef.current) return;
    await performStream(threadId, (signal, onEvent) =>
      streamApproveChatPlan(
        threadId,
        messageId,
        { plan: planText },
        { signal, onEvent },
      ),
    );
  }

  async function handleRenameSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!renameTarget) return;
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setRenameError('Enter a thread title.');
      return;
    }
    setRenameError(null);
    try {
      const updated = await updateChatThread(renameTarget.id, { title: trimmed });
      replaceThreadSummary(updated);
      setRenameTarget(null);
    } catch (renameFailure) {
      setRenameError(errorMessage(renameFailure));
    }
  }

  async function handleTogglePin(thread: ChatThreadSummary) {
    setActionError(null);
    try {
      const updated = await updateChatThread(thread.id, {
        pinned: !thread.pinned,
      });
      replaceThreadSummary(updated);
    } catch (pinError) {
      setActionError(errorMessage(pinError));
    }
  }

  async function handleDeleteThread() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setActionError(null);
    try {
      await deleteChatThread(target.id);
      setThreads((current) => current.filter((thread) => thread.id !== target.id));
      if (activeThreadIdRef.current === target.id) {
        startNewChat();
      }
      setDeleteTarget(null);
    } catch (deleteError) {
      setActionError(errorMessage(deleteError));
    }
  }

  const sidebarThreads = useMemo(() => sortThreads(threads), [threads]);

  if (status === 'loading') {
    return (
      <section className="flex flex-col gap-4">
        <header>
          <h1 className="m-0 text-2xl font-bold tracking-tight md:text-3xl">Chat</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Chat with the AI model configured in Settings.
          </p>
        </header>
        <div role="status" className="grid min-h-[420px] gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
          <span className="sr-only">Loading Chat…</span>
          <Skeleton className="h-full min-h-72 w-full rounded-2xl" />
          <Skeleton className="h-full min-h-96 w-full rounded-2xl" />
        </div>
      </section>
    );
  }

  if (status === 'error') {
    return (
      <section>
        <header className="mb-6">
          <h1 className="m-0 text-2xl font-bold tracking-tight md:text-3xl">Chat</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Chat with the AI model configured in Settings.
          </p>
        </header>
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertTitle>Unable to Load Chat</AlertTitle>
          <AlertDescription>{error ?? 'Unable to load Chat.'}</AlertDescription>
          <AlertAction>
            <Button
              variant="outline"
              size="sm"
              title="Retry loading Chat"
              onClick={() => setReloadToken((token) => token + 1)}
            >
              Retry
            </Button>
          </AlertAction>
        </Alert>
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-4 lg:h-[calc(100svh-8rem)] lg:min-h-[560px]">
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="m-0 text-2xl font-bold tracking-tight md:text-3xl">Chat</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Chat with the AI model configured in Settings, with plans,
            checkpoints, attachments, and optional web tools.
          </p>
        </div>
      </header>

      {actionError && (
        <Alert variant="destructive" className="shrink-0">
          <CircleAlertIcon />
          <AlertTitle>Chat Action Failed</AlertTitle>
          <AlertDescription className="whitespace-pre-line">
            {actionError}
          </AlertDescription>
          <AlertAction>
            <Button
              variant="outline"
              size="sm"
              title="Dismiss error"
              onClick={() => setActionError(null)}
            >
              Dismiss
            </Button>
          </AlertAction>
        </Alert>
      )}

      <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside className="flex min-h-0 flex-col rounded-2xl border border-border bg-card p-3">
          <Button
            type="button"
            className="w-full"
            title="Start a new chat"
            disabled={sending}
            onClick={startNewChat}
          >
            <PlusIcon data-icon="inline-start" />
            New Chat
          </Button>
          <div className="mt-3 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-1">
            {sidebarThreads.length === 0 ? (
              <p className="m-0 px-2 py-4 text-center text-xs text-muted-foreground">
                No conversations yet.
              </p>
            ) : (
              sidebarThreads.map((thread) => {
                const selected = activeThreadId === thread.id;
                return (
                  <div
                    key={thread.id}
                    className={cn(
                      'group flex items-center gap-1 rounded-lg px-1.5 py-1 transition-colors',
                      selected
                        ? 'bg-cobalt-50 text-cobalt-700 dark:bg-cobalt-950/40 dark:text-cobalt-300'
                        : 'hover:bg-muted/60',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (thread.id === activeThreadId) return;
                        abortRef.current?.abort();
                        loadThread(thread.id);
                      }}
                      title={`Open chat: ${thread.title}`}
                      className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 py-1 text-left text-sm"
                    >
                      {thread.pinned && (
                        <PinIcon
                          className="size-3.5 shrink-0 fill-current"
                          aria-hidden="true"
                        />
                      )}
                      <span className="min-w-0 flex-1 truncate">
                        {thread.title}
                      </span>
                    </button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      title={thread.pinned ? 'Unpin chat' : 'Pin chat'}
                      aria-label={thread.pinned ? 'Unpin chat' : 'Pin chat'}
                      onClick={() => void handleTogglePin(thread)}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      {thread.pinned ? <PinOffIcon /> : <PinIcon />}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      title="Rename chat"
                      aria-label="Rename chat"
                      onClick={() => {
                        setRenameTarget(thread);
                        setRenameValue(thread.title);
                        setRenameError(null);
                      }}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      <PencilIcon />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      title="Delete chat"
                      aria-label="Delete chat"
                      onClick={() => setDeleteTarget(thread)}
                      className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    >
                      <Trash2Icon />
                    </Button>
                  </div>
                );
              })
            )}
          </div>
        </aside>

        <div className="flex min-h-0 min-w-0 flex-col gap-3">
          {!chatConfigured && (
            <Alert className="shrink-0">
              <CircleAlertIcon />
              <AlertTitle>Chat Provider Not Configured</AlertTitle>
              <AlertDescription>
                Configure OpenRouter or DeepSeek in Settings → AI → Chat
                Provider before sending messages.
              </AlertDescription>
              <AlertAction>
                <Link
                  to="/settings?tab=ai"
                  className="inline-flex h-7 items-center rounded-lg border border-border bg-background px-2.5 text-xs font-medium hover:bg-muted"
                >
                  Open AI Settings
                </Link>
              </AlertAction>
            </Alert>
          )}

          {streamError && (
            <Alert variant="destructive" className="shrink-0">
              <CircleAlertIcon />
              <AlertTitle>Chat Request Failed</AlertTitle>
              <AlertDescription>{streamError}</AlertDescription>
              <AlertAction>
                <Button
                  variant="outline"
                  size="sm"
                  title="Dismiss error"
                  onClick={() => setStreamError(null)}
                >
                  Dismiss
                </Button>
              </AlertAction>
            </Alert>
          )}

          <div className="flex min-h-[420px] flex-1 flex-col overflow-hidden rounded-2xl border border-border bg-card lg:min-h-0">
            {threadStatus === 'loading' ? (
              <div role="status" className="flex flex-1 flex-col gap-4 p-4">
                <span className="sr-only">Loading conversation…</span>
                <Skeleton className="h-16 w-2/3 self-end" />
                <Skeleton className="h-28 w-4/5" />
                <Skeleton className="h-16 w-1/2 self-end" />
              </div>
            ) : threadStatus === 'error' ? (
              <div className="p-4">
                <Alert variant="destructive">
                  <CircleAlertIcon />
                  <AlertTitle>Unable to Load Conversation</AlertTitle>
                  <AlertDescription>
                    {error ?? 'Unable to load conversation.'}
                  </AlertDescription>
                  <AlertAction>
                    <Button
                      variant="outline"
                      size="sm"
                      title="Retry loading conversation"
                      onClick={() => {
                        if (activeThreadIdRef.current) {
                          loadThread(activeThreadIdRef.current);
                        }
                      }}
                    >
                      Retry
                    </Button>
                  </AlertAction>
                </Alert>
              </div>
            ) : !activeThread || activeThread.messages.length === 0 ? (
              <div className="flex flex-1 items-center justify-center p-4">
                <Empty className="border-0 py-4">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <MessageSquareIcon aria-hidden="true" />
                    </EmptyMedia>
                    <EmptyTitle>Start a Conversation</EmptyTitle>
                    <EmptyDescription>
                      Ask anything. Toggle Plan for an editable plan before the
                      answer, enable Web for web search/fetch, or attach Vault
                      files and local documents as context.
                    </EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <p className="m-0 text-xs text-muted-foreground">
                      Messages, plans, and sources are saved locally in
                      SQLite.
                    </p>
                  </EmptyContent>
                </Empty>
              </div>
            ) : (
              <MessageScrollerProvider autoScroll>
                <MessageScroller className="min-h-0 flex-1">
                  <MessageScrollerViewport className="px-4">
                    <MessageScrollerContent className="py-4">
                      {activeThread.messages.map((message) => {
                        const isStreaming =
                          sending &&
                          message.status === 'streaming' &&
                          message.role === 'assistant';
                        return (
                          <MessageScrollerItem
                            key={message.id}
                            messageId={message.id}
                            scrollAnchor={message.role === 'user'}
                          >
                            <ChatMessageItem
                              message={message}
                              streaming={isStreaming}
                              busy={sending}
                              onEdit={(target) => {
                                setEditingMessageId(target.id);
                                setDraft(target.content);
                                setActionError(null);
                                setStreamError(null);
                                window.setTimeout(() => {
                                  composerRef.current?.focus();
                                }, 0);
                              }}
                              onApprovePlan={(messageId, planText) => {
                                void handleApprovePlan(messageId, planText);
                              }}
                            />
                          </MessageScrollerItem>
                        );
                      })}
                    </MessageScrollerContent>
                  </MessageScrollerViewport>
                  <MessageScrollerButton />
                </MessageScroller>
              </MessageScrollerProvider>
            )}
          </div>

          <div className="flex shrink-0 flex-col gap-2">
            {queue.length > 0 && (
              <QueuePanel
                items={queue.map((item) => ({
                  id: item.id,
                  content: item.content,
                }))}
                onRemove={(id) =>
                  updateQueue(queueRef.current.filter((item) => item.id !== id))
                }
              />
            )}

            <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3">
              {activeThread && activeThread.messages.length > 0 && (
                <ContextUsagePanel
                  messages={activeThread.messages}
                  providerLabel={providerLabel}
                  model={effectiveModelLabel}
                  webEnabled={webEnabled}
                />
              )}

              {editingMessageId && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-warning/30 bg-warning/10 px-2.5 py-1.5 text-xs">
                  <span className="font-medium text-foreground">
                    Editing message — a checkpoint will be saved before
                    resending.
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    title="Cancel editing"
                    onClick={() => {
                      setEditingMessageId(null);
                      setDraft('');
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              )}

              {pendingAttachments.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {pendingAttachments.map((attachment) => (
                    <span
                      key={attachment.id}
                      className="inline-flex max-w-64 items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2.5 py-1 text-xs"
                      title={`${attachment.name} (${attachment.extractStatus})`}
                    >
                      <PaperclipIcon
                        className="size-3.5 shrink-0 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <span className="truncate">{attachment.name}</span>
                      <button
                        type="button"
                        disabled={sending || uploadingAttachment}
                        aria-label={`Remove attachment ${attachment.name}`}
                        title={`Remove attachment ${attachment.name}`}
                        onClick={() => void removePendingAttachment(attachment)}
                        className="inline-flex size-4 items-center justify-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground disabled:pointer-events-none disabled:opacity-50"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                aria-hidden="true"
                tabIndex={-1}
                onChange={(event) => {
                  const files = event.target.files
                    ? Array.from(event.target.files)
                    : [];
                  event.target.value = '';
                  if (files.length > 0) {
                    void handleLocalFiles(files);
                  }
                }}
              />

              <InputGroup className="bg-background">
                <InputGroupTextarea
                  ref={composerRef}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={handleComposerKeyDown}
                  rows={3}
                  placeholder={
                    !chatConfigured
                      ? 'Configure Settings → AI → Chat Provider to start chatting…'
                      : editingMessageId
                        ? 'Edit your message…'
                        : sending
                          ? 'Type a follow-up to queue it while the response streams…'
                          : 'Ask anything…'
                  }
                  disabled={!chatConfigured}
                  className="min-h-16 max-h-48 resize-y overflow-y-auto"
                  aria-label="Chat message"
                  title="Type a message. Enter sends; Shift+Enter adds a new line."
                />
                <InputGroupAddon
                  align="block-end"
                  className="flex-wrap justify-between gap-2 border-t border-border"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!chatConfigured || uploadingAttachment || sending}
                      title="Attach a Vault file as context"
                      onClick={() => setVaultPickerOpen(true)}
                    >
                      <VaultIcon data-icon="inline-start" />
                      Vault
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!chatConfigured || uploadingAttachment || sending}
                      title="Include a note from the Notes tool as context"
                      onClick={() => setNotesPickerOpen(true)}
                    >
                      <NotebookPenIcon data-icon="inline-start" />
                      Notes
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!chatConfigured || uploadingAttachment || sending}
                      title="Upload a local document as context (txt, md, csv, json, pdf, docx)"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <PaperclipIcon data-icon="inline-start" />
                      {uploadingAttachment ? 'Uploading…' : 'Attach File'}
                    </Button>
                    <Button
                      type="button"
                      variant={planMode ? 'default' : 'outline'}
                      size="sm"
                      aria-pressed={planMode}
                      disabled={!chatConfigured || uploadingAttachment}
                      title={
                        planMode
                          ? 'Plan mode enabled: AI will propose an editable plan before answering'
                          : 'Enable Plan mode to get an editable plan before the answer'
                      }
                      onClick={() => setPlanMode((value) => !value)}
                    >
                      <ListChecksIcon data-icon="inline-start" />
                      Plan
                    </Button>
                    <Button
                      type="button"
                      variant={webEnabled ? 'default' : 'outline'}
                      size="sm"
                      aria-pressed={webEnabled}
                      disabled={!webConfigured || sending}
                      title={
                        !webConfigured
                          ? chatSettings?.provider === 'deepseek'
                            ? 'Configure Settings → AI → DeepSeek to enable web tools'
                            : 'Configure Settings → AI → Web Search to enable web tools'
                          : deepSeekWebAvailable
                            ? webEnabled
                              ? 'DeepSeek web search and URL reading enabled for this chat (uses deepseek-flash)'
                              : 'Enable DeepSeek web search and URL reading for this chat (uses deepseek-flash)'
                            : webEnabled
                              ? 'Web tools enabled for this chat'
                              : 'Enable web tools for this chat'
                      }
                      onClick={() => void handleToggleWeb()}
                    >
                      <GlobeIcon data-icon="inline-start" />
                      Web
                    </Button>
                    {!webConfigured &&
                      chatSettings?.provider === 'openai_compatible' && (
                        <Link
                          to="/settings?tab=ai"
                          className="text-xs font-medium text-primary underline-offset-2 hover:underline"
                        >
                          Configure Web Search
                        </Link>
                      )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {sending && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        title="Stop generating"
                        onClick={stopStreaming}
                      >
                        <SquareIcon data-icon="inline-start" />
                        Stop
                      </Button>
                    )}
                    <Button
                      type="button"
                      size="sm"
                      disabled={
                        !chatConfigured ||
                        draft.trim().length === 0 ||
                        uploadingAttachment
                      }
                      title={
                        editingMessageId
                          ? 'Save and resend edited message'
                          : sending
                            ? 'Queue message to send after the current response'
                            : 'Send message'
                      }
                      onClick={submitComposer}
                    >
                      <SendIcon data-icon="inline-start" />
                      {editingMessageId
                        ? 'Save & Resend'
                        : sending
                          ? 'Queue'
                          : 'Send'}
                    </Button>
                  </div>
                </InputGroupAddon>
              </InputGroup>
              <p className="m-0 text-[11px] text-muted-foreground">
                Enter sends, Shift+Enter adds a new line. While a response is
                streaming, Enter queues your message.
              </p>
            </div>
          </div>
        </div>
      </div>

      <VaultPickerDialog
        open={vaultPickerOpen}
        busy={uploadingAttachment}
        onOpenChange={setVaultPickerOpen}
        onSelect={(file) => void handleVaultFileSelect(file)}
      />

      <NotesPickerDialog
        open={notesPickerOpen}
        busy={uploadingAttachment}
        onOpenChange={setNotesPickerOpen}
        onSelect={(note) => void handleNoteSelect(note)}
      />

      <Dialog
        open={renameTarget !== null}
        onOpenChange={(open) => {
          if (!open) setRenameTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold">Rename Chat</DialogTitle>
            <DialogDescription>Update the title for this conversation.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleRenameSubmit} className="flex flex-col gap-4">
            <Input
              value={renameValue}
              onChange={(event) => {
                setRenameValue(event.target.value);
                setRenameError(null);
              }}
              maxLength={120}
              autoFocus
              aria-label="Chat title"
              title="Chat title"
            />
            {renameError && (
              <p role="alert" className="m-0 text-xs text-destructive">
                {renameError}
              </p>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                title="Cancel renaming"
                onClick={() => setRenameTarget(null)}
              >
                Cancel
              </Button>
              <Button type="submit" title="Save chat title">
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Chat?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget
                ? `\u201c${deleteTarget.title}\u201d and all of its messages, attachments, and sources will be permanently deleted.`
                : 'This chat will be permanently deleted.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              title="Delete this chat"
              onClick={() => void handleDeleteThread()}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>


    </section>
  );
}

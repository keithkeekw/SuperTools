import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AiChatSettings,
  AiSettings,
  ProjectAskMessage,
  ProjectAskStreamEvent,
  ProjectAskThreadSummary,
} from '@supertools/shared';
import {
  createProjectAskThread,
  deleteProjectAskThread,
  getAiChatSettings,
  getAiSettings,
  getProjectAskThread,
  getProjectAskThreads,
  streamProjectAskMessage,
} from '@/api';
import { errorMessage } from './project-utils';

export type ProjectAskLoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export function useProjectAskChat({
  projectId,
  open,
}: {
  projectId: string;
  open: boolean;
}) {
  const [threads, setThreads] = useState<ProjectAskThreadSummary[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ProjectAskMessage[]>([]);
  const [threadsStatus, setThreadsStatus] =
    useState<ProjectAskLoadStatus>('idle');
  const [threadStatus, setThreadStatus] =
    useState<ProjectAskLoadStatus>('idle');
  const [configStatus, setConfigStatus] =
    useState<ProjectAskLoadStatus>('idle');
  const [chatSettings, setChatSettings] = useState<AiChatSettings | null>(null);
  const [aiSettings, setAiSettings] = useState<AiSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [reloadToken, setReloadToken] = useState(0);

  const abortRef = useRef<AbortController | null>(null);
  const sendingRef = useRef(false);
  const threadRequestRef = useRef(0);

  const chatConfigured =
    chatSettings !== null &&
    (chatSettings.provider === 'deepseek'
      ? chatSettings.deepseekConfigured
      : chatSettings.openaiCompatible.configured);
  const embeddingsConfigured = aiSettings?.configured ?? false;
  const ready =
    configStatus === 'ready' &&
    threadsStatus === 'ready' &&
    threadStatus === 'ready' &&
    chatConfigured &&
    embeddingsConfigured;

  const reload = useCallback(() => {
    setReloadToken((value) => value + 1);
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    let cancelled = false;
    threadRequestRef.current += 1;
    setThreadsStatus('loading');
    setConfigStatus('loading');
    setThreadStatus('loading');
    setError(null);
    setStreamError(null);
    setActiveThreadId(null);
    setMessages([]);

    Promise.all([
      getProjectAskThreads(projectId),
      getAiChatSettings(),
      getAiSettings(),
    ]).then(
      ([threadList, chat, ai]) => {
        if (cancelled) {
          return;
        }
        setThreads(threadList);
        setChatSettings(chat);
        setAiSettings(ai);
        setThreadsStatus('ready');
        setConfigStatus('ready');

        if (threadList.length === 0) {
          setThreadStatus('ready');
          return;
        }
        const first = threadList[0];
        if (!first) {
          setThreadStatus('ready');
          return;
        }
        const requestId = ++threadRequestRef.current;
        setActiveThreadId(first.id);
        getProjectAskThread(projectId, first.id).then(
          (thread) => {
            if (cancelled || requestId !== threadRequestRef.current) {
              return;
            }
            setMessages(thread.messages);
            setThreadStatus('ready');
          },
          (loadError: unknown) => {
            if (cancelled || requestId !== threadRequestRef.current) {
              return;
            }
            setThreadStatus('error');
            setError(errorMessage(loadError));
          },
        );
      },
      (loadError: unknown) => {
        if (cancelled) {
          return;
        }
        setThreadsStatus('error');
        setConfigStatus('error');
        setThreadStatus('error');
        setError(errorMessage(loadError));
      },
    );

    return () => {
      cancelled = true;
    };
  }, [open, projectId, reloadToken]);

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
    }
  }, [open]);

  useEffect(
    () => () => {
      abortRef.current?.abort();
    },
    [],
  );

  const refreshThreads = useCallback(() => {
    getProjectAskThreads(projectId).then(
      (threadList) => setThreads(threadList),
      () => undefined,
    );
  }, [projectId]);

  function loadThreadMessage(threadId: string) {
    const requestId = ++threadRequestRef.current;
    setActiveThreadId(threadId);
    setThreadStatus('loading');
    setError(null);
    setStreamError(null);
    getProjectAskThread(projectId, threadId).then(
      (thread) => {
        if (requestId !== threadRequestRef.current) {
          return;
        }
        setMessages(thread.messages);
        setThreadStatus('ready');
      },
      (loadError: unknown) => {
        if (requestId !== threadRequestRef.current) {
          return;
        }
        setThreadStatus('error');
        setError(errorMessage(loadError));
      },
    );
  }

  function selectThread(threadId: string) {
    if (threadId === activeThreadId) {
      return;
    }
    abortRef.current?.abort();
    loadThreadMessage(threadId);
  }

  function startNewChat() {
    abortRef.current?.abort();
    threadRequestRef.current += 1;
    setActiveThreadId(null);
    setMessages([]);
    setThreadStatus('ready');
    setError(null);
    setStreamError(null);
  }

  async function removeThread(threadId: string) {
    await deleteProjectAskThread(projectId, threadId);
    setThreads((current) => current.filter((thread) => thread.id !== threadId));
    if (activeThreadId === threadId) {
      threadRequestRef.current += 1;
      setActiveThreadId(null);
      setMessages([]);
      setThreadStatus('ready');
    }
  }

  function applyStreamEvent(
    streamingId: string,
    event: ProjectAskStreamEvent,
    state: { receivedDone: boolean; receivedError: boolean },
  ) {
    if (event.type === 'steps') {
      setMessages((current) =>
        current.map((message) =>
          message.id === streamingId
            ? { ...message, steps: event.steps }
            : message,
        ),
      );
      return;
    }
    if (event.type === 'sources') {
      setMessages((current) =>
        current.map((message) =>
          message.id === streamingId
            ? { ...message, sources: event.sources }
            : message,
        ),
      );
      return;
    }
    if (event.type === 'delta') {
      setMessages((current) =>
        current.map((message) =>
          message.id === streamingId
            ? { ...message, content: `${message.content}${event.delta}` }
            : message,
        ),
      );
      return;
    }
    if (event.type === 'suggestions') {
      setMessages((current) =>
        current.map((message) =>
          message.id === streamingId
            ? { ...message, suggestions: event.suggestions }
            : message,
        ),
      );
      return;
    }
    if (event.type === 'error') {
      state.receivedError = true;
      setStreamError(event.message);
      setMessages((current) =>
        current.filter((message) => message.id !== streamingId),
      );
      return;
    }
    if (event.type === 'done') {
      state.receivedDone = true;
      setMessages((current) =>
        current.map((message) =>
          message.id === streamingId ? event.message : message,
        ),
      );
    }
  }

  async function runSend(question: string) {
    setError(null);
    setStreamError(null);
    sendingRef.current = true;
    setSending(true);

    let threadId = activeThreadId;
    try {
      if (!threadId) {
        const created = await createProjectAskThread(projectId);
        threadId = created.id;
        setActiveThreadId(created.id);
        setThreads((current) => [
          {
            id: created.id,
            projectId: created.projectId,
            title: created.title,
            messageCount: 0,
            createdAt: created.createdAt,
            updatedAt: created.updatedAt,
          },
          ...current,
        ]);
      }
    } catch (createError) {
      setStreamError(errorMessage(createError));
      sendingRef.current = false;
      setSending(false);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    const now = new Date().toISOString();
    const userMessage: ProjectAskMessage = {
      id: `local-user-${Date.now()}`,
      threadId,
      role: 'user',
      content: question,
      steps: [],
      sources: [],
      suggestions: [],
      provider: null,
      model: null,
      createdAt: now,
    };
    const streamingId = `streaming-assistant-${Date.now()}`;
    const assistantMessage: ProjectAskMessage = {
      id: streamingId,
      threadId,
      role: 'assistant',
      content: '',
      steps: [],
      sources: [],
      suggestions: [],
      provider: null,
      model: null,
      createdAt: now,
    };
    setMessages((current) => [...current, userMessage, assistantMessage]);

    const state = { receivedDone: false, receivedError: false };
    try {
      await streamProjectAskMessage(projectId, threadId, question, {
        signal: controller.signal,
        onEvent: (event) => applyStreamEvent(streamingId, event, state),
      });
      if (
        !state.receivedDone &&
        !state.receivedError &&
        !controller.signal.aborted
      ) {
        setStreamError('The Ask response stream ended unexpectedly.');
        setMessages((current) =>
          current.filter((message) => message.id !== streamingId),
        );
      }
    } catch (streamFailure) {
      if (controller.signal.aborted) {
        setMessages((current) =>
          current.filter((message) => message.id !== streamingId),
        );
      } else {
        setStreamError(errorMessage(streamFailure));
        setMessages((current) =>
          current.filter((message) => message.id !== streamingId),
        );
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      sendingRef.current = false;
      setSending(false);
      refreshThreads();
    }
  }

  function sendMessage(question: string): boolean {
    const trimmed = question.trim();
    if (!trimmed || sendingRef.current || !ready) {
      return false;
    }
    void runSend(trimmed);
    return true;
  }

  function stopStreaming() {
    abortRef.current?.abort();
  }

  function clearStreamError() {
    setStreamError(null);
  }

  return {
    threads,
    activeThreadId,
    messages,
    threadsStatus,
    threadStatus,
    configStatus,
    chatSettings,
    aiSettings,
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
  };
}

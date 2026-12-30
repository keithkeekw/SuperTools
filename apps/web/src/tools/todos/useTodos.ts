import { useCallback, useEffect, useState } from 'react';
import type {
  CreateTodoRequest,
  Todo,
  TodoProgress,
  TodoStatus,
  UpdateTodoRequest,
} from '@supertools/shared';
import { createTodo, deleteTodo, getTodos, reorderTodos, updateTodo } from '@/api';
import { errorMessage } from './todo-utils';

export type TodosLoadStatus = 'loading' | 'ready' | 'error';

export function useTodos() {
  const [todos, setTodos] = useState<Todo[]>([]);
  const [status, setStatus] = useState<TodosLoadStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setError(null);

    getTodos().then(
      (list) => {
        if (cancelled) {
          return;
        }
        setTodos(list);
        setStatus('ready');
      },
      (requestError: unknown) => {
        if (cancelled) {
          return;
        }
        setStatus('error');
        setError(errorMessage(requestError));
      },
    );

    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const reload = useCallback(() => {
    setReloadToken((value) => value + 1);
  }, []);

  const clearMutationError = useCallback(() => {
    setMutationError(null);
  }, []);

  const addTodo = useCallback(async (input: CreateTodoRequest) => {
    const created = await createTodo(input);
    setTodos((current) => [...current, created]);
    return created;
  }, []);

  const editTodo = useCallback(async (id: string, input: UpdateTodoRequest) => {
    const updated = await updateTodo(id, input);
    setTodos((current) =>
      current.map((todo) => (todo.id === updated.id ? updated : todo)),
    );
    return updated;
  }, []);

  const removeTodo = useCallback(async (id: string) => {
    await deleteTodo(id);
    setTodos((current) => current.filter((todo) => todo.id !== id));
  }, []);

  const toggleStatus = useCallback(
    async (todo: Todo) => {
      const nextStatus: TodoStatus = todo.status === 'active' ? 'done' : 'active';
      const now = new Date().toISOString();
      setMutationError(null);
      setTodos((current) =>
        current.map((item) =>
          item.id === todo.id
            ? {
                ...item,
                status: nextStatus,
                completedAt: nextStatus === 'done' ? now : null,
              }
            : item,
        ),
      );

      try {
        const updated = await updateTodo(todo.id, { status: nextStatus });
        setTodos((current) =>
          current.map((item) => (item.id === updated.id ? updated : item)),
        );
      } catch (updateError) {
        setTodos((current) =>
          current.map((item) => (item.id === todo.id ? todo : item)),
        );
        setMutationError(errorMessage(updateError));
      }
    },
    [],
  );

  const reorder = useCallback(
    async (orderedIds: string[]) => {
      const previous = todos;
      const byId = new Map(todos.map((todo) => [todo.id, todo]));
      const optimistic = orderedIds
        .map((id) => byId.get(id))
        .filter((todo): todo is Todo => todo !== undefined);
      if (optimistic.length !== todos.length) {
        return;
      }

      setMutationError(null);
      setTodos(optimistic);

      try {
        const ordered = await reorderTodos(orderedIds);
        setTodos(ordered);
      } catch (updateError) {
        setTodos(previous);
        setMutationError(errorMessage(updateError));
      }
    },
    [todos],
  );

  const moveProgress = useCallback(
    async (taskId: string, targetProgress: TodoProgress, orderedIds: string[]) => {
      const previous = todos;
      const byId = new Map(todos.map((todo) => [todo.id, todo]));
      const optimistic = orderedIds
        .map((id) => {
          const todo = byId.get(id);
          if (!todo) {
            return undefined;
          }
          if (id !== taskId) {
            return todo;
          }
          return {
            ...todo,
            progress: targetProgress,
          };
        })
        .filter((todo): todo is Todo => todo !== undefined);
      if (optimistic.length !== todos.length) {
        return;
      }

      setMutationError(null);
      setTodos(optimistic);

      try {
        const original = byId.get(taskId);
        if (original && original.progress !== targetProgress) {
          await updateTodo(taskId, { progress: targetProgress });
        }
        const ordered = await reorderTodos(orderedIds);
        setTodos(ordered);
      } catch (updateError) {
        setTodos(previous);
        setMutationError(errorMessage(updateError));
      }
    },
    [todos],
  );

  return {
    todos,
    status,
    error,
    mutationError,
    clearMutationError,
    reload,
    addTodo,
    editTodo,
    removeTodo,
    toggleStatus,
    reorder,
    moveProgress,
  };
}

import type {
  CreateTodoRequest,
  ReorderTodosRequest,
  Todo,
  UpdateTodoRequest,
} from '@supertools/shared';
import type { ToolModule } from '../registry.ts';
import {
  TodoError,
  createTodo,
  deleteTodo,
  getTodoAttachment,
  listTodos,
  reorderTodos,
  updateTodo,
} from './repository.ts';

const ATTACHMENT_BODY_LIMIT = 40 * 1024 * 1024;

function errorBody(error: TodoError): { error: string; message: string } {
  return {
    error: error.status === 409 ? 'Conflict' : error.status === 404 ? 'Not Found' : 'Bad Request',
    message: error.message,
  };
}

export const todosTool: ToolModule = {
  id: 'todos',
  name: 'Tasks',
  description: 'Capture, organize, and track tasks.',
  register(app) {
    app.get<{ Querystring: { emsNoteId?: string } }>(
      '/',
      async (request): Promise<Todo[]> => {
        const emsNoteId = request.query.emsNoteId;
        return listTodos(
          app.db,
          typeof emsNoteId === 'string' && emsNoteId.length > 0
            ? { emsNoteId }
            : undefined,
        );
      },
    );

    app.post<{ Body: CreateTodoRequest }>(
      '/',
      { bodyLimit: ATTACHMENT_BODY_LIMIT },
      async (request, reply) => {
        try {
          return reply.code(201).send(createTodo(app.db, request.body));
        } catch (error) {
          if (error instanceof TodoError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.patch<{ Params: { id: string }; Body: UpdateTodoRequest }>(
      '/:id',
      { bodyLimit: ATTACHMENT_BODY_LIMIT },
      async (request, reply) => {
        try {
          const todo = updateTodo(app.db, request.params.id, request.body);
          if (!todo) {
            return reply.code(404).send({
              error: 'Not Found',
              message: 'Task not found.',
            });
          }
          return todo;
        } catch (error) {
          if (error instanceof TodoError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.delete<{ Params: { id: string } }>('/:id', async (request, reply) => {
      if (!deleteTodo(app.db, request.params.id)) {
        return reply.code(404).send({
          error: 'Not Found',
          message: 'Task not found.',
        });
      }
      return reply.code(204).send();
    });

    app.get<{ Params: { todoId: string; attachmentId: string } }>(
      '/:todoId/attachments/:attachmentId',
      async (request, reply) => {
        const found = getTodoAttachment(
          app.db,
          request.params.todoId,
          request.params.attachmentId,
        );
        if (!found) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Attachment not found.',
          });
        }

        const safeName = Array.from(found.attachment.name)
          .map((char) => (char === '"' || char.charCodeAt(0) < 32 ? '_' : char))
          .join('');
        return reply
          .header('Content-Type', found.attachment.mimeType)
          .header('Content-Disposition', `attachment; filename="${safeName}"`)
          .header('Content-Length', String(found.data.length))
          .header('X-Content-Type-Options', 'nosniff')
          .send(found.data);
      },
    );

    app.put<{ Body: ReorderTodosRequest }>('/reorder', async (request, reply) => {
      try {
        return reorderTodos(app.db, request.body);
      } catch (error) {
        if (error instanceof TodoError) {
          return reply.code(error.status).send(errorBody(error));
        }
        throw error;
      }
    });
  },
};

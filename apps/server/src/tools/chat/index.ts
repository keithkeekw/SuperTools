import { Readable } from 'node:stream';
import type { FastifyReply } from 'fastify';
import type {
  AddChatAttachmentRequest,
  ApproveChatPlanRequest,
  ChatMessageRequest,
  ChatThreadSummary,
  CreateChatCheckpointRequest,
  CreateChatThreadRequest,
  EditChatMessageRequest,
  UpdateChatThreadRequest,
} from '@supertools/shared';
import type { ToolModule } from '../registry.ts';
import { AiError } from '../../ai/settings.ts';
import {
  CHAT_ATTACHMENT_BODY_LIMIT,
  ChatError,
  addChatAttachment,
  branchChatCheckpoint,
  createChatCheckpoint,
  createChatThread,
  deleteChatThread,
  deletePendingChatAttachment,
  getChatAttachmentDownload,
  getChatThread,
  listChatThreads,
  restoreChatCheckpoint,
  updateChatThread,
} from './repository.ts';
import {
  prepareApprovePlan,
  prepareEditMessage,
  prepareSendMessage,
  streamPreparedTurn,
  type PreparedChatTurn,
} from './service.ts';

function errorStatus(status: number): string {
  if (status === 404) return 'Not Found';
  if (status === 409) return 'Conflict';
  if (status === 502) return 'Bad Gateway';
  if (status === 500) return 'Internal Server Error';
  return 'Bad Request';
}

function errorBody(error: ChatError | AiError): {
  error: string;
  message: string;
} {
  return { error: errorStatus(error.status), message: error.message };
}

function safeHeaderFilename(name: string): string {
  return Array.from(name)
    .map((char) => (char === '"' || char.charCodeAt(0) < 32 ? '_' : char))
    .join('');
}

function streamPreparedReply(
  reply: FastifyReply,
  prepared: PreparedChatTurn,
  db: Parameters<typeof streamPreparedTurn>[0],
): FastifyReply {
  const controller = new AbortController();
  let completed = false;
  const onClose = () => {
    if (!completed && !reply.raw.writableEnded) {
      controller.abort();
    }
  };
  reply.raw.on('close', onClose);

  async function* encodeEvents(): AsyncGenerator<string> {
    try {
      for (const event of prepared.initialEvents) {
        yield `data: ${JSON.stringify(event)}\n\n`;
      }
      for await (const event of streamPreparedTurn(
        db,
        prepared,
        controller.signal,
      )) {
        yield `data: ${JSON.stringify(event)}\n\n`;
      }
      completed = true;
    } finally {
      reply.raw.off('close', onClose);
    }
  }

  return reply
    .header('Content-Type', 'text/event-stream; charset=utf-8')
    .header('Cache-Control', 'no-cache, no-transform')
    .header('Connection', 'keep-alive')
    .header('X-Accel-Buffering', 'no')
    .send(Readable.from(encodeEvents()));
}

export const chatTool: ToolModule = {
  id: 'chat',
  name: 'Chat',
  description: 'Chat with the configured AI model, with plans, checkpoints, and web tools.',
  register(app) {
    app.get('/threads', async (): Promise<ChatThreadSummary[]> =>
      listChatThreads(app.db),
    );

    app.post<{ Body: CreateChatThreadRequest }>(
      '/threads',
      async (request, reply) => {
        try {
          return reply.code(201).send(createChatThread(app.db, request.body));
        } catch (error) {
          if (error instanceof ChatError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.get<{ Params: { id: string } }>(
      '/threads/:id',
      async (request, reply) => {
        const thread = getChatThread(app.db, request.params.id);
        if (!thread) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Chat thread not found.',
          });
        }
        return thread;
      },
    );

    app.patch<{ Params: { id: string }; Body: UpdateChatThreadRequest }>(
      '/threads/:id',
      async (request, reply) => {
        try {
          const thread = updateChatThread(
            app.db,
            request.params.id,
            request.body,
          );
          if (!thread) {
            return reply.code(404).send({
              error: 'Not Found',
              message: 'Chat thread not found.',
            });
          }
          return thread;
        } catch (error) {
          if (error instanceof ChatError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.delete<{ Params: { id: string } }>(
      '/threads/:id',
      async (request, reply) => {
        if (!deleteChatThread(app.db, request.params.id)) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Chat thread not found.',
          });
        }
        return reply.code(204).send();
      },
    );

    app.post<{ Params: { id: string }; Body: AddChatAttachmentRequest }>(
      '/threads/:id/attachments',
      { bodyLimit: CHAT_ATTACHMENT_BODY_LIMIT },
      async (request, reply) => {
        try {
          const attachment = await addChatAttachment(
            app.db,
            app.dataDir,
            request.params.id,
            request.body,
          );
          return reply.code(201).send(attachment);
        } catch (error) {
          if (error instanceof ChatError || error instanceof AiError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.delete<{ Params: { id: string } }>(
      '/attachments/:id',
      async (request, reply) => {
        if (!deletePendingChatAttachment(app.db, request.params.id)) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Pending attachment not found.',
          });
        }
        return reply.code(204).send();
      },
    );

    app.get<{ Params: { id: string } }>(
      '/attachments/:id/content',
      async (request, reply) => {
        const file = getChatAttachmentDownload(app.db, request.params.id);
        if (!file) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Attachment content not found.',
          });
        }
        return reply
          .header('Content-Type', file.mimeType)
          .header('Content-Length', String(file.data.length))
          .header(
            'Content-Disposition',
            `attachment; filename="${safeHeaderFilename(file.name)}"`,
          )
          .header('Cache-Control', 'no-store')
          .header('X-Content-Type-Options', 'nosniff')
          .send(file.data);
      },
    );

    app.post<{ Params: { id: string }; Body: ChatMessageRequest }>(
      '/threads/:id/messages',
      async (request, reply) => {
        try {
          const prepared = prepareSendMessage(
            app.db,
            request.params.id,
            request.body,
          );
          return streamPreparedReply(reply, prepared, app.db);
        } catch (error) {
          if (error instanceof ChatError || error instanceof AiError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.post<{
      Params: { id: string; messageId: string };
      Body: EditChatMessageRequest;
    }>(
      '/threads/:id/messages/:messageId/edit',
      async (request, reply) => {
        try {
          const prepared = prepareEditMessage(
            app.db,
            request.params.id,
            request.params.messageId,
            request.body,
          );
          return streamPreparedReply(reply, prepared, app.db);
        } catch (error) {
          if (error instanceof ChatError || error instanceof AiError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.post<{
      Params: { id: string; messageId: string };
      Body: ApproveChatPlanRequest;
    }>(
      '/threads/:id/messages/:messageId/approve',
      async (request, reply) => {
        try {
          const prepared = prepareApprovePlan(
            app.db,
            request.params.id,
            request.params.messageId,
            request.body,
          );
          return streamPreparedReply(reply, prepared, app.db);
        } catch (error) {
          if (error instanceof ChatError || error instanceof AiError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.post<{
      Params: { id: string; messageId: string };
      Body: CreateChatCheckpointRequest;
    }>(
      '/threads/:id/messages/:messageId/checkpoints',
      async (request, reply) => {
        try {
          const checkpoint = createChatCheckpoint(
            app.db,
            request.params.id,
            request.params.messageId,
            request.body?.label,
          );
          return reply.code(201).send(checkpoint);
        } catch (error) {
          if (error instanceof ChatError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.post<{ Params: { id: string } }>(
      '/checkpoints/:id/restore',
      async (request, reply) => {
        try {
          const thread = restoreChatCheckpoint(app.db, request.params.id);
          return thread;
        } catch (error) {
          if (error instanceof ChatError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.post<{ Params: { id: string } }>(
      '/checkpoints/:id/branch',
      async (request, reply) => {
        try {
          const thread = branchChatCheckpoint(app.db, request.params.id);
          return thread;
        } catch (error) {
          if (error instanceof ChatError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );
  },
};

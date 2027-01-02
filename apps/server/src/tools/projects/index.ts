import { Readable } from 'node:stream';
import type { FastifyReply } from 'fastify';
import type {
  CreateProjectAskThreadRequest,
  CreateProjectDependencyRequest,
  CreateProjectMilestoneRequest,
  CreateProjectNoteRequest,
  CreateProjectRequest,
  CreateProjectTaskRequest,
  ProjectAskMessageRequest,
  ProjectAskStreamEvent,
  ProjectAskThread,
  ProjectAskThreadSummary,
  UpdateProjectMilestoneRequest,
  UpdateProjectNoteRequest,
  UpdateProjectRequest,
  UpdateProjectTaskRequest,
} from '@supertools/shared';
import type { ToolModule } from '../registry.ts';
import { AiError } from '../../ai/settings.ts';
import {
  createProjectAskThread,
  deleteProjectAskThread,
  getProjectAskThread,
  listProjectAskThreads,
  prepareProjectAsk,
  streamProjectAskResponse,
  type PreparedProjectAsk,
} from './ask.ts';
import {
  ProjectError,
  addProjectTaskDependency,
  archiveProject,
  createProject,
  createProjectMilestone,
  createProjectNote,
  createProjectTask,
  deleteProject,
  deleteProjectMilestone,
  deleteProjectNote,
  deleteProjectTask,
  deleteProjectTaskDependency,
  getProjectAttachment,
  getProjectDetail,
  getProjectTaskAttachment,
  listProjects,
  updateProject,
  updateProjectMilestone,
  updateProjectNote,
  updateProjectTask,
  type ProjectAttachmentWithData,
} from './repository.ts';

const ATTACHMENT_BODY_LIMIT = 40 * 1024 * 1024;

function errorBody(error: ProjectError): { error: string; message: string } {
  return {
    error:
      error.status === 404
        ? 'Not Found'
        : error.status === 409
          ? 'Conflict'
          : 'Bad Request',
    message: error.message,
  };
}

function aiErrorBody(error: AiError): { error: string; message: string } {
  return {
    error:
      error.status === 404
        ? 'Not Found'
        : error.status === 502
          ? 'Bad Gateway'
          : 'Bad Request',
    message: error.message,
  };
}

function sendAttachment(reply: FastifyReply, file: ProjectAttachmentWithData) {
  const safeName = Array.from(file.attachment.name)
    .map((char) => (char === '"' || char.charCodeAt(0) < 32 ? '_' : char))
    .join('');
  return reply
    .header('Content-Type', file.attachment.mimeType)
    .header('Content-Disposition', `attachment; filename="${safeName}"`)
    .header('Content-Length', String(file.data.length))
    .header('X-Content-Type-Options', 'nosniff')
    .send(file.data);
}

export const projectsTool: ToolModule = {
  id: 'projects',
  name: 'Projects',
  description: 'Manage projects, tasks, milestones, and timelines.',
  register(app) {
    app.get('/', async () => listProjects(app.db));

    app.post<{ Body: CreateProjectRequest }>(
      '/',
      { bodyLimit: ATTACHMENT_BODY_LIMIT },
      async (request, reply) => {
        try {
          const project = createProject(app.db, request.body);
          app.embeddings.enqueueProject(project.id);
          return reply.code(201).send(project);
        } catch (error) {
          if (error instanceof ProjectError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.get<{ Params: { id: string } }>('/:id', async (request, reply) => {
      const project = getProjectDetail(app.db, request.params.id);
      if (!project) {
        return reply.code(404).send({
          error: 'Not Found',
          message: 'Project not found.',
        });
      }
      return project;
    });

    app.patch<{ Params: { id: string }; Body: UpdateProjectRequest }>(
      '/:id',
      { bodyLimit: ATTACHMENT_BODY_LIMIT },
      async (request, reply) => {
        try {
          const project = updateProject(
            app.db,
            request.params.id,
            request.body,
          );
          if (!project) {
            return reply.code(404).send({
              error: 'Not Found',
              message: 'Project not found.',
            });
          }
          app.embeddings.enqueueProject(project.id);
          return project;
        } catch (error) {
          if (error instanceof ProjectError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.delete<{ Params: { id: string } }>('/:id', async (request, reply) => {
      if (!deleteProject(app.db, request.params.id)) {
        return reply.code(404).send({
          error: 'Not Found',
          message: 'Project not found.',
        });
      }
      return reply.code(204).send();
    });

    app.post<{ Params: { id: string } }>(
      '/:id/archive',
      async (request, reply) => {
        const project = archiveProject(app.db, request.params.id, true);
        if (!project) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Project not found.',
          });
        }
        app.embeddings.enqueueProject(project.id);
        return project;
      },
    );

    app.post<{ Params: { id: string } }>(
      '/:id/unarchive',
      async (request, reply) => {
        const project = archiveProject(app.db, request.params.id, false);
        if (!project) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Project not found.',
          });
        }
        app.embeddings.enqueueProject(project.id);
        return project;
      },
    );

    app.get<{ Params: { id: string; attachmentId: string } }>(
      '/:id/attachments/:attachmentId',
      async (request, reply) => {
        const file = getProjectAttachment(
          app.db,
          request.params.id,
          request.params.attachmentId,
        );
        if (!file) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Attachment not found.',
          });
        }
        return sendAttachment(reply, file);
      },
    );

    app.post<{ Params: { id: string }; Body: CreateProjectTaskRequest }>(
      '/:id/tasks',
      { bodyLimit: ATTACHMENT_BODY_LIMIT },
      async (request, reply) => {
        try {
          const task = createProjectTask(
            app.db,
            request.params.id,
            request.body,
          );
          app.embeddings.enqueueProject(request.params.id);
          return reply.code(201).send(task);
        } catch (error) {
          if (error instanceof ProjectError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.patch<{
      Params: { id: string; taskId: string };
      Body: UpdateProjectTaskRequest;
    }>(
      '/:id/tasks/:taskId',
      { bodyLimit: ATTACHMENT_BODY_LIMIT },
      async (request, reply) => {
        try {
          const task = updateProjectTask(
            app.db,
            request.params.id,
            request.params.taskId,
            request.body,
          );
          if (!task) {
            return reply.code(404).send({
              error: 'Not Found',
              message: 'Task not found.',
            });
          }
          app.embeddings.enqueueProject(request.params.id);
          return task;
        } catch (error) {
          if (error instanceof ProjectError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.delete<{ Params: { id: string; taskId: string } }>(
      '/:id/tasks/:taskId',
      async (request, reply) => {
        if (
          !deleteProjectTask(app.db, request.params.id, request.params.taskId)
        ) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Task not found.',
          });
        }
        app.embeddings.enqueueProject(request.params.id);
        return reply.code(204).send();
      },
    );

    app.get<{
      Params: { id: string; taskId: string; attachmentId: string };
    }>(
      '/:id/tasks/:taskId/attachments/:attachmentId',
      async (request, reply) => {
        const file = getProjectTaskAttachment(
          app.db,
          request.params.id,
          request.params.taskId,
          request.params.attachmentId,
        );
        if (!file) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Attachment not found.',
          });
        }
        return sendAttachment(reply, file);
      },
    );

    app.post<{
      Params: { id: string; taskId: string };
      Body: CreateProjectDependencyRequest;
    }>(
      '/:id/tasks/:taskId/dependencies',
      async (request, reply) => {
        try {
          const task = addProjectTaskDependency(
            app.db,
            request.params.id,
            request.params.taskId,
            request.body,
          );
          if (!task) {
            return reply.code(404).send({
              error: 'Not Found',
              message: 'Task not found.',
            });
          }
          app.embeddings.enqueueProject(request.params.id);
          return task;
        } catch (error) {
          if (error instanceof ProjectError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.delete<{
      Params: { id: string; taskId: string; dependsOnTaskId: string };
    }>(
      '/:id/tasks/:taskId/dependencies/:dependsOnTaskId',
      async (request, reply) => {
        if (
          !deleteProjectTaskDependency(
            app.db,
            request.params.id,
            request.params.taskId,
            request.params.dependsOnTaskId,
          )
        ) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Dependency not found.',
          });
        }
        app.embeddings.enqueueProject(request.params.id);
        return reply.code(204).send();
      },
    );

    app.post<{ Params: { id: string }; Body: CreateProjectMilestoneRequest }>(
      '/:id/milestones',
      async (request, reply) => {
        try {
          const milestone = createProjectMilestone(
            app.db,
            request.params.id,
            request.body,
          );
          app.embeddings.enqueueProject(request.params.id);
          return reply.code(201).send(milestone);
        } catch (error) {
          if (error instanceof ProjectError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.patch<{
      Params: { id: string; milestoneId: string };
      Body: UpdateProjectMilestoneRequest;
    }>(
      '/:id/milestones/:milestoneId',
      async (request, reply) => {
        try {
          const milestone = updateProjectMilestone(
            app.db,
            request.params.id,
            request.params.milestoneId,
            request.body,
          );
          if (!milestone) {
            return reply.code(404).send({
              error: 'Not Found',
              message: 'Milestone not found.',
            });
          }
          app.embeddings.enqueueProject(request.params.id);
          return milestone;
        } catch (error) {
          if (error instanceof ProjectError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.delete<{ Params: { id: string; milestoneId: string } }>(
      '/:id/milestones/:milestoneId',
      async (request, reply) => {
        if (
          !deleteProjectMilestone(
            app.db,
            request.params.id,
            request.params.milestoneId,
          )
        ) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Milestone not found.',
          });
        }
        app.embeddings.enqueueProject(request.params.id);
        return reply.code(204).send();
      },
    );

    app.post<{ Params: { id: string }; Body: CreateProjectNoteRequest }>(
      '/:id/notes',
      async (request, reply) => {
        try {
          const note = createProjectNote(
            app.db,
            request.params.id,
            request.body,
          );
          app.embeddings.enqueueProject(request.params.id);
          return reply.code(201).send(note);
        } catch (error) {
          if (error instanceof ProjectError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.patch<{
      Params: { id: string; noteId: string };
      Body: UpdateProjectNoteRequest;
    }>(
      '/:id/notes/:noteId',
      async (request, reply) => {
        try {
          const note = updateProjectNote(
            app.db,
            request.params.id,
            request.params.noteId,
            request.body,
          );
          if (!note) {
            return reply.code(404).send({
              error: 'Not Found',
              message: 'Note not found.',
            });
          }
          app.embeddings.enqueueProject(request.params.id);
          return note;
        } catch (error) {
          if (error instanceof ProjectError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.delete<{ Params: { id: string; noteId: string } }>(
      '/:id/notes/:noteId',
      async (request, reply) => {
        if (!deleteProjectNote(app.db, request.params.id, request.params.noteId)) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Note not found.',
          });
        }
        app.embeddings.enqueueProject(request.params.id);
        return reply.code(204).send();
      },
    );

    // --- Project Ask chat ---------------------------------------------------
    app.get<{ Params: { id: string } }>(
      '/:id/ask/threads',
      async (request, reply) => {
        const threads = listProjectAskThreads(app.db, request.params.id);
        if (!threads) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Project not found.',
          });
        }
        return threads as ProjectAskThreadSummary[];
      },
    );

    app.post<{ Params: { id: string }; Body: CreateProjectAskThreadRequest }>(
      '/:id/ask/threads',
      async (request, reply) => {
        try {
          const thread = createProjectAskThread(
            app.db,
            request.params.id,
            request.body,
          );
          return reply.code(201).send(thread as ProjectAskThread);
        } catch (error) {
          if (error instanceof ProjectError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.get<{ Params: { id: string; threadId: string } }>(
      '/:id/ask/threads/:threadId',
      async (request, reply) => {
        const thread = getProjectAskThread(
          app.db,
          request.params.id,
          request.params.threadId,
        );
        if (!thread) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Ask thread not found.',
          });
        }
        return thread;
      },
    );

    app.delete<{ Params: { id: string; threadId: string } }>(
      '/:id/ask/threads/:threadId',
      async (request, reply) => {
        if (
          !deleteProjectAskThread(
            app.db,
            request.params.id,
            request.params.threadId,
          )
        ) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Ask thread not found.',
          });
        }
        return reply.code(204).send();
      },
    );

    app.post<{
      Params: { id: string; threadId: string };
      Body: ProjectAskMessageRequest;
    }>(
      '/:id/ask/threads/:threadId/messages',
      async (request, reply) => {
        let prepared: PreparedProjectAsk;
        try {
          prepared = await prepareProjectAsk(
            app.db,
            request.params.id,
            request.params.threadId,
            request.body,
          );
        } catch (error) {
          if (error instanceof ProjectError) {
            return reply.code(error.status).send(errorBody(error));
          }
          if (error instanceof AiError) {
            return reply.code(error.status).send(aiErrorBody(error));
          }
          throw error;
        }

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
            for await (const event of streamProjectAskResponse(
              app.db,
              prepared,
              controller.signal,
            )) {
              yield `data: ${JSON.stringify(event as ProjectAskStreamEvent)}\n\n`;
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
      },
    );
  },
};

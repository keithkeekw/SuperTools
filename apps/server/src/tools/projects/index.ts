import type { FastifyReply } from 'fastify';
import type {
  CreateProjectDependencyRequest,
  CreateProjectMilestoneRequest,
  CreateProjectRequest,
  CreateProjectTaskRequest,
  UpdateProjectMilestoneRequest,
  UpdateProjectRequest,
  UpdateProjectTaskRequest,
} from '@supertools/shared';
import type { ToolModule } from '../registry.ts';
import {
  ProjectError,
  addProjectTaskDependency,
  archiveProject,
  createProject,
  createProjectMilestone,
  createProjectTask,
  deleteProject,
  deleteProjectMilestone,
  deleteProjectTask,
  deleteProjectTaskDependency,
  getProjectAttachment,
  getProjectDetail,
  getProjectTaskAttachment,
  listProjects,
  updateProject,
  updateProjectMilestone,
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
          return reply.code(201).send(createProject(app.db, request.body));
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
          return reply
            .code(201)
            .send(createProjectTask(app.db, request.params.id, request.body));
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
        return reply.code(204).send();
      },
    );

    app.post<{ Params: { id: string }; Body: CreateProjectMilestoneRequest }>(
      '/:id/milestones',
      async (request, reply) => {
        try {
          return reply
            .code(201)
            .send(
              createProjectMilestone(app.db, request.params.id, request.body),
            );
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
        return reply.code(204).send();
      },
    );
  },
};

import { Readable } from 'node:stream';
import type {
  AskMessageRequest,
  AskThread,
  AskThreadSummary,
  BulkImportEmployeesRequest,
  CreateAskThreadRequest,
  CreateEmployeeRequest,
  CreateEmsNoteRequest,
  EmsDepartment,
  EmsNote,
  EmsNoteType,
  EmsTeam,
  Employee,
  SemanticSearchRequest,
  UpdateEmployeeRequest,
  UpdateEmsNoteRequest,
} from '@supertools/shared';
import type { ToolModule } from '../registry.ts';
import { AiError } from '../../ai/settings.ts';
import { semanticSearchNotes } from '../../ai/search.ts';
import {
  buildEmployeeCsvTemplate,
  importEmployeesFromCsv,
} from './csv.ts';
import {
  EmsError,
  archiveEmployee,
  createDepartment,
  createEmployee,
  createTeam,
  deleteDepartment,
  deleteEmployee,
  deleteTeam,
  getDepartment,
  getEmployee,
  getTeam,
  listDepartments,
  listEmployees,
  renameDepartment,
  renameTeam,
  restoreEmployee,
  updateEmployee,
} from './repository.ts';
import {
  createNote,
  createNoteType,
  deleteNote,
  deleteNoteType,
  getNote,
  getNoteAttachment,
  listEmployeeNotes,
  listNoteTypes,
  listNotesForEmployees,
  markNoteForRetry,
  renameNoteType,
  updateNote,
} from './notes.ts';
import {
  createAskThread,
  deleteAskThread,
  getAskThread,
  listAskThreads,
  prepareAsk,
  streamAskResponse,
  type PreparedAsk,
} from './ask.ts';
import { exportEmployeeNotes } from './notes-export.ts';

const BULK_BODY_LIMIT = 5 * 1024 * 1024;
const NOTE_BODY_LIMIT = 40 * 1024 * 1024;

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

function errorBody(error: EmsError): {
  error: string;
  message: string;
  errors?: NonNullable<EmsError['errors']>;
} {
  const body: {
    error: string;
    message: string;
    errors?: NonNullable<EmsError['errors']>;
  } = {
    error:
      error.status === 404
        ? 'Not Found'
        : error.status === 409
          ? 'Conflict'
          : 'Bad Request',
    message: error.message,
  };
  if (error.errors) {
    body.errors = error.errors;
  }
  return body;
}

export const emsTool: ToolModule = {
  id: 'ems',
  name: 'EMS',
  description: 'Employee Management System.',
  register(app) {
    // --- Employees ----------------------------------------------------------
    app.get('/employees', async (): Promise<Employee[]> =>
      listEmployees(app.db),
    );

    app.post<{ Body: CreateEmployeeRequest }>(
      '/employees',
      async (request, reply) => {
        try {
          return reply.code(201).send(createEmployee(app.db, request.body));
        } catch (error) {
          if (error instanceof EmsError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.get('/employees/template', async (_request, reply) => {
      return reply
        .header('Content-Type', 'text/csv; charset=utf-8')
        .header(
          'Content-Disposition',
          'attachment; filename="ems-employee-template.csv"',
        )
        .send(buildEmployeeCsvTemplate());
    });

    app.post<{ Body: BulkImportEmployeesRequest }>(
      '/employees/bulk',
      { bodyLimit: BULK_BODY_LIMIT },
      async (request, reply) => {
        try {
          return importEmployeesFromCsv(app.db, request.body?.csv);
        } catch (error) {
          if (error instanceof EmsError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.get<{ Params: { id: string } }>('/employees/:id', async (request, reply) => {
      const employee = getEmployee(app.db, request.params.id);
      if (!employee) {
        return reply.code(404).send({
          error: 'Not Found',
          message: 'Employee not found.',
        });
      }
      return employee;
    });

    app.patch<{ Params: { id: string }; Body: UpdateEmployeeRequest }>(
      '/employees/:id',
      async (request, reply) => {
        try {
          const employee = updateEmployee(
            app.db,
            request.params.id,
            request.body,
          );
          if (!employee) {
            return reply.code(404).send({
              error: 'Not Found',
              message: 'Employee not found.',
            });
          }
          return employee;
        } catch (error) {
          if (error instanceof EmsError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.post<{ Params: { id: string } }>(
      '/employees/:id/archive',
      async (request, reply) => {
        const employee = archiveEmployee(app.db, request.params.id);
        if (!employee) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Employee not found.',
          });
        }
        return employee;
      },
    );

    app.post<{ Params: { id: string } }>(
      '/employees/:id/restore',
      async (request, reply) => {
        const employee = restoreEmployee(app.db, request.params.id);
        if (!employee) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Employee not found.',
          });
        }
        return employee;
      },
    );

    app.delete<{ Params: { id: string } }>(
      '/employees/:id',
      async (request, reply) => {
        if (!deleteEmployee(app.db, request.params.id)) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Employee not found.',
          });
        }
        return reply.code(204).send();
      },
    );

    // --- Note types ---------------------------------------------------------
    app.get('/note-types', async (): Promise<EmsNoteType[]> =>
      listNoteTypes(app.db),
    );

    app.post('/note-types', async (request, reply) => {
      try {
        return reply.code(201).send(createNoteType(app.db, request.body));
      } catch (error) {
        if (error instanceof EmsError) {
          return reply.code(error.status).send(errorBody(error));
        }
        throw error;
      }
    });

    app.patch<{ Params: { id: string } }>(
      '/note-types/:id',
      async (request, reply) => {
        try {
          const noteType = renameNoteType(
            app.db,
            request.params.id,
            request.body,
          );
          if (!noteType) {
            return reply.code(404).send({
              error: 'Not Found',
              message: 'Note type not found.',
            });
          }
          return noteType;
        } catch (error) {
          if (error instanceof EmsError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.delete<{ Params: { id: string } }>(
      '/note-types/:id',
      async (request, reply) => {
        try {
          if (!deleteNoteType(app.db, request.params.id)) {
            return reply.code(404).send({
              error: 'Not Found',
              message: 'Note type not found.',
            });
          }
          return reply.code(204).send();
        } catch (error) {
          if (error instanceof EmsError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    // --- Employee notes -----------------------------------------------------
    app.get<{ Params: { id: string } }>(
      '/employees/:id/notes',
      async (request, reply) => {
        const notes = listEmployeeNotes(app.db, request.params.id);
        if (!notes) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Employee not found.',
          });
        }
        return notes;
      },
    );

    app.post<{ Params: { id: string }; Body: CreateEmsNoteRequest }>(
      '/employees/:id/notes',
      { bodyLimit: NOTE_BODY_LIMIT },
      async (request, reply) => {
        try {
          const note = createNote(app.db, request.params.id, request.body);
          app.embeddings.enqueue(note.id);
          return reply.code(201).send(note);
        } catch (error) {
          if (error instanceof EmsError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.post<{ Params: { id: string } }>(
      '/employees/:id/notes/export',
      async (request, reply) => {
        try {
          const result = await exportEmployeeNotes(
            app.db,
            request.params.id,
            request.body,
          );
          return reply
            .header('Content-Type', result.contentType)
            .header(
              'Content-Disposition',
              `attachment; filename="${result.fileName}"`,
            )
            .send(result.body);
        } catch (error) {
          if (error instanceof EmsError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.post<{ Params: { id: string }; Body: SemanticSearchRequest }>(
      '/employees/:id/notes/search',
      async (request, reply) => {
        try {
          const body = request.body ?? {};
          return await semanticSearchNotes(app.db, {
            employeeId: request.params.id,
            query: body.query,
            noteTypeId: body.noteTypeId,
            sentiment: body.sentiment,
            status: body.status,
            hasAttachments: body.hasAttachments,
            dateFrom: body.dateFrom,
            dateTo: body.dateTo,
          });
        } catch (error) {
          if (error instanceof AiError) {
            return reply.code(error.status).send(aiErrorBody(error));
          }
          throw error;
        }
      },
    );

    // --- Employee Ask chat --------------------------------------------------
    app.get<{ Params: { id: string } }>(
      '/employees/:id/ask/threads',
      async (request, reply) => {
        const threads = listAskThreads(app.db, request.params.id);
        if (!threads) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Employee not found.',
          });
        }
        return threads as AskThreadSummary[];
      },
    );

    app.post<{ Params: { id: string }; Body: CreateAskThreadRequest }>(
      '/employees/:id/ask/threads',
      async (request, reply) => {
        try {
          const thread = createAskThread(
            app.db,
            request.params.id,
            request.body,
          );
          return reply.code(201).send(thread as AskThread);
        } catch (error) {
          if (error instanceof EmsError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.get<{ Params: { id: string; threadId: string } }>(
      '/employees/:id/ask/threads/:threadId',
      async (request, reply) => {
        const thread = getAskThread(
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
      '/employees/:id/ask/threads/:threadId',
      async (request, reply) => {
        if (
          !deleteAskThread(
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

    app.post<{ Params: { id: string; threadId: string }; Body: AskMessageRequest }>(
      '/employees/:id/ask/threads/:threadId/messages',
      async (request, reply) => {
        let prepared: PreparedAsk;
        try {
          prepared = await prepareAsk(
            app.db,
            request.params.id,
            request.params.threadId,
            request.body,
          );
        } catch (error) {
          if (error instanceof EmsError) {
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
            for await (const event of streamAskResponse(
              app.db,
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
      },
    );

    app.get<{ Querystring: { employeeIds?: string } }>(
      '/notes',
      async (request): Promise<EmsNote[]> => {
        const raw = request.query?.employeeIds ?? '';
        const ids = raw
          .split(',')
          .map((value) => value.trim())
          .filter((value) => value.length > 0);
        return listNotesForEmployees(app.db, [...new Set(ids)]);
      },
    );

    app.patch<{ Params: { noteId: string }; Body: UpdateEmsNoteRequest }>(
      '/notes/:noteId',
      { bodyLimit: NOTE_BODY_LIMIT },
      async (request, reply) => {
        try {
          const note = updateNote(app.db, request.params.noteId, request.body);
          if (!note) {
            return reply.code(404).send({
              error: 'Not Found',
              message: 'Note not found.',
            });
          }
          app.embeddings.enqueue(note.id);
          return note;
        } catch (error) {
          if (error instanceof EmsError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.delete<{ Params: { noteId: string } }>(
      '/notes/:noteId',
      async (request, reply) => {
        if (!deleteNote(app.db, request.params.noteId)) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Note not found.',
          });
        }
        return reply.code(204).send();
      },
    );

    app.post<{ Params: { noteId: string } }>(
      '/notes/:noteId/retry',
      async (request, reply) => {
        if (!markNoteForRetry(app.db, request.params.noteId)) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Note not found.',
          });
        }
        app.embeddings.enqueue(request.params.noteId);
        return getNote(app.db, request.params.noteId);
      },
    );

    app.get<{ Params: { noteId: string; attachmentId: string } }>(
      '/notes/:noteId/attachments/:attachmentId',
      async (request, reply) => {
        const found = getNoteAttachment(
          app.db,
          request.params.noteId,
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

    // --- Departments & teams ----------------------------------------------
    app.get('/departments', async (): Promise<EmsDepartment[]> =>
      listDepartments(app.db),
    );

    app.post('/departments', async (request, reply) => {
      try {
        return reply.code(201).send(createDepartment(app.db, request.body));
      } catch (error) {
        if (error instanceof EmsError) {
          return reply.code(error.status).send(errorBody(error));
        }
        throw error;
      }
    });

    app.patch<{ Params: { id: string } }>(
      '/departments/:id',
      async (request, reply) => {
        try {
          const department = renameDepartment(
            app.db,
            request.params.id,
            request.body,
          );
          if (!department) {
            return reply.code(404).send({
              error: 'Not Found',
              message: 'Department not found.',
            });
          }
          return department;
        } catch (error) {
          if (error instanceof EmsError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.delete<{ Params: { id: string } }>(
      '/departments/:id',
      async (request, reply) => {
        try {
          if (!deleteDepartment(app.db, request.params.id)) {
            return reply.code(404).send({
              error: 'Not Found',
              message: 'Department not found.',
            });
          }
          return reply.code(204).send();
        } catch (error) {
          if (error instanceof EmsError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.post<{ Params: { id: string } }>(
      '/departments/:id/teams',
      async (request, reply) => {
        try {
          return reply
            .code(201)
            .send(createTeam(app.db, request.params.id, request.body));
        } catch (error) {
          if (error instanceof EmsError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.get<{ Params: { id: string } }>(
      '/departments/:id',
      async (request, reply) => {
        const department = getDepartment(app.db, request.params.id);
        if (!department) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Department not found.',
          });
        }
        return department;
      },
    );

    app.patch<{ Params: { id: string } }>(
      '/teams/:id',
      async (request, reply) => {
        try {
          const team = renameTeam(app.db, request.params.id, request.body);
          if (!team) {
            return reply.code(404).send({
              error: 'Not Found',
              message: 'Team not found.',
            });
          }
          return team;
        } catch (error) {
          if (error instanceof EmsError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.delete<{ Params: { id: string } }>(
      '/teams/:id',
      async (request, reply) => {
        try {
          if (!deleteTeam(app.db, request.params.id)) {
            return reply.code(404).send({
              error: 'Not Found',
              message: 'Team not found.',
            });
          }
          return reply.code(204).send();
        } catch (error) {
          if (error instanceof EmsError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.get<{ Params: { id: string } }>('/teams/:id', async (request, reply) => {
      const team: EmsTeam | undefined = getTeam(app.db, request.params.id);
      if (!team) {
        return reply.code(404).send({
          error: 'Not Found',
          message: 'Team not found.',
        });
      }
      return team;
    });
  },
};

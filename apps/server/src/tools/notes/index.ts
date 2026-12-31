import type {
  CreateNoteRequest,
  ExportNoteRequest,
  Note,
  UpdateNoteRequest,
} from '@supertools/shared';
import type { ToolModule } from '../registry.ts';
import {
  NoteError,
  createNote,
  deleteNote,
  listNotes,
  updateNote,
} from './repository.ts';
import { attachmentContentDisposition, exportNote } from './export.ts';

function errorBody(error: NoteError): { error: string; message: string } {
  return {
    error: error.status === 404 ? 'Not Found' : 'Bad Request',
    message: error.message,
  };
}

export const notesTool: ToolModule = {
  id: 'notes',
  name: 'Notes',
  description: 'Write and organize Markdown notes.',
  register(app) {
    app.get('/', async (): Promise<Note[]> => listNotes(app.db));

    app.post<{ Body: CreateNoteRequest }>('/', async (request, reply) => {
      try {
        return reply.code(201).send(createNote(app.db, request.body));
      } catch (error) {
        if (error instanceof NoteError) {
          return reply.code(error.status).send(errorBody(error));
        }
        throw error;
      }
    });

    app.patch<{ Params: { id: string }; Body: UpdateNoteRequest }>(
      '/:id',
      async (request, reply) => {
        try {
          const note = updateNote(app.db, request.params.id, request.body);
          if (!note) {
            return reply.code(404).send({
              error: 'Not Found',
              message: 'Note not found.',
            });
          }
          return note;
        } catch (error) {
          if (error instanceof NoteError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.post<{ Params: { id: string }; Body: ExportNoteRequest }>(
      '/:id/export',
      async (request, reply) => {
        try {
          const result = await exportNote(app.db, request.params.id, request.body);
          return reply
            .header('Content-Type', result.contentType)
            .header(
              'Content-Disposition',
              attachmentContentDisposition(result.fileName),
            )
            .send(result.body);
        } catch (error) {
          if (error instanceof NoteError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.delete<{ Params: { id: string } }>('/:id', async (request, reply) => {
      if (!deleteNote(app.db, request.params.id)) {
        return reply.code(404).send({
          error: 'Not Found',
          message: 'Note not found.',
        });
      }
      return reply.code(204).send();
    });
  },
};

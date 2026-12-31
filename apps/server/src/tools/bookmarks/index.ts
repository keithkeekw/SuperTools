import type {
  Bookmark,
  BookmarkCategory,
  BookmarkType,
  CreateBookmarkCategoryRequest,
  CreateBookmarkRequest,
  CreateBookmarkTypeRequest,
  UpdateBookmarkRequest,
} from '@supertools/shared';
import type { ToolModule } from '../registry.ts';
import { BookmarkFaviconCache } from './favicon.ts';
import {
  BookmarkError,
  createBookmark,
  createCategory,
  createType,
  deleteBookmark,
  deleteCategory,
  deleteType,
  listBookmarks,
  listCategories,
  listTypes,
  updateBookmark,
} from './repository.ts';

function errorBody(error: BookmarkError): { error: string; message: string } {
  return {
    error:
      error.status === 409
        ? 'Conflict'
        : error.status === 404
          ? 'Not Found'
          : 'Bad Request',
    message: error.message,
  };
}

export const bookmarksTool: ToolModule = {
  id: 'bookmarks',
  name: 'Bookmarks',
  description: 'Consolidate links to tools, Confluence articles, and websites.',
  register(app) {
    const faviconCache = new BookmarkFaviconCache(app.db);

    app.get<{ Querystring: { url?: string } }>(
      '/favicon',
      async (request, reply) => {
        const result = await faviconCache.get(request.query?.url);
        if (result.status === 'missing') {
          return reply
            .code(404)
            .header('Cache-Control', 'private, max-age=300')
            .send({
              error: 'Not Found',
              message: 'Favicon not available.',
            });
        }
        return reply
          .header('Content-Type', result.mimeType)
          .header('Content-Length', String(result.data.length))
          .header('Cache-Control', 'private, max-age=86400')
          .send(result.data);
      },
    );

    app.get('/', async (): Promise<Bookmark[]> => listBookmarks(app.db));

    app.post<{ Body: CreateBookmarkRequest }>(
      '/',
      async (request, reply) => {
        try {
          return reply.code(201).send(createBookmark(app.db, request.body));
        } catch (error) {
          if (error instanceof BookmarkError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.get(
      '/categories',
      async (): Promise<BookmarkCategory[]> => listCategories(app.db),
    );

    app.post<{ Body: CreateBookmarkCategoryRequest }>(
      '/categories',
      async (request, reply) => {
        try {
          return reply
            .code(201)
            .send(createCategory(app.db, request.body));
        } catch (error) {
          if (error instanceof BookmarkError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.delete<{ Params: { id: string } }>(
      '/categories/:id',
      async (request, reply) => {
        try {
          if (!deleteCategory(app.db, request.params.id)) {
            return reply.code(404).send({
              error: 'Not Found',
              message: 'Bookmark category not found.',
            });
          }
          return reply.code(204).send();
        } catch (error) {
          if (error instanceof BookmarkError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.get('/types', async (): Promise<BookmarkType[]> => listTypes(app.db));

    app.post<{ Body: CreateBookmarkTypeRequest }>(
      '/types',
      async (request, reply) => {
        try {
          return reply.code(201).send(createType(app.db, request.body));
        } catch (error) {
          if (error instanceof BookmarkError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.delete<{ Params: { id: string } }>(
      '/types/:id',
      async (request, reply) => {
        try {
          if (!deleteType(app.db, request.params.id)) {
            return reply.code(404).send({
              error: 'Not Found',
              message: 'Bookmark type not found.',
            });
          }
          return reply.code(204).send();
        } catch (error) {
          if (error instanceof BookmarkError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.put<{ Params: { id: string }; Body: UpdateBookmarkRequest }>(
      '/:id',
      async (request, reply) => {
        try {
          const bookmark = updateBookmark(
            app.db,
            request.params.id,
            request.body,
          );
          if (!bookmark) {
            return reply.code(404).send({
              error: 'Not Found',
              message: 'Bookmark not found.',
            });
          }
          return bookmark;
        } catch (error) {
          if (error instanceof BookmarkError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.delete<{ Params: { id: string } }>('/:id', async (request, reply) => {
      if (!deleteBookmark(app.db, request.params.id)) {
        return reply.code(404).send({
          error: 'Not Found',
          message: 'Bookmark not found.',
        });
      }
      return reply.code(204).send();
    });
  },
};

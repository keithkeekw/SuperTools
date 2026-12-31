import type {
  CreateVaultFolderRequest,
  RenameVaultTagRequest,
  UpdateVaultFileRequest,
  UpdateVaultFolderRequest,
  UploadVaultFileRequest,
  VaultFile,
  VaultFolder,
  VaultTag,
} from '@supertools/shared';
import type { ToolModule } from '../registry.ts';
import {
  VAULT_FILE_BODY_LIMIT,
  VaultError,
  createVaultFolder,
  deleteVaultFile,
  deleteVaultFolder,
  deleteVaultTag,
  getVaultFileStorage,
  isPreviewableMimeType,
  listVaultFiles,
  listVaultFolders,
  listVaultTags,
  readVaultFileContent,
  renameVaultTag,
  updateVaultFile,
  updateVaultFolder,
  uploadVaultFile,
} from './repository.ts';

function errorBody(error: VaultError): { error: string; message: string } {
  return {
    error:
      error.status === 404
        ? 'Not Found'
        : error.status === 409
          ? 'Conflict'
          : error.status === 500
            ? 'Internal Server Error'
            : 'Bad Request',
    message: error.message,
  };
}

function safeHeaderFilename(name: string): string {
  return Array.from(name)
    .map((char) => (char === '"' || char.charCodeAt(0) < 32 ? '_' : char))
    .join('');
}

export const vaultTool: ToolModule = {
  id: 'vault',
  name: 'Vault',
  description: 'Store and organize files locally with folders and tags.',
  register(app) {
    app.get('/files', async (): Promise<VaultFile[]> =>
      listVaultFiles(app.db),
    );

    app.post<{ Body: UploadVaultFileRequest }>(
      '/files',
      { bodyLimit: VAULT_FILE_BODY_LIMIT },
      async (request, reply) => {
        try {
          const file = uploadVaultFile(
            app.db,
            app.dataDir,
            request.body,
          );
          return reply.code(201).send(file);
        } catch (error) {
          if (error instanceof VaultError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.patch<{ Params: { id: string }; Body: UpdateVaultFileRequest }>(
      '/files/:id',
      async (request, reply) => {
        try {
          const file = updateVaultFile(
            app.db,
            request.params.id,
            request.body,
          );
          if (!file) {
            return reply.code(404).send({
              error: 'Not Found',
              message: 'Vault file not found.',
            });
          }
          return file;
        } catch (error) {
          if (error instanceof VaultError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.delete<{ Params: { id: string } }>(
      '/files/:id',
      async (request, reply) => {
        try {
          if (!deleteVaultFile(app.db, app.dataDir, request.params.id)) {
            return reply.code(404).send({
              error: 'Not Found',
              message: 'Vault file not found.',
            });
          }
          return reply.code(204).send();
        } catch (error) {
          if (error instanceof VaultError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.get<{ Params: { id: string } }>(
      '/files/:id/content',
      async (request, reply) => {
        const storage = getVaultFileStorage(app.db, request.params.id);
        if (!storage) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Vault file not found.',
          });
        }
        try {
          const data = readVaultFileContent(app.dataDir, storage.storedName);
          return reply
            .header('Content-Type', storage.mimeType)
            .header('Content-Length', String(data.length))
            .header(
              'Content-Disposition',
              `attachment; filename="${safeHeaderFilename(storage.originalName)}"`,
            )
            .header('Cache-Control', 'no-store')
            .header('X-Content-Type-Options', 'nosniff')
            .send(data);
        } catch (error) {
          if (error instanceof VaultError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.get<{ Params: { id: string } }>(
      '/files/:id/preview',
      async (request, reply) => {
        const storage = getVaultFileStorage(app.db, request.params.id);
        if (!storage) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Vault file not found.',
          });
        }
        if (!isPreviewableMimeType(storage.mimeType)) {
          return reply.code(415).send({
            error: 'Unsupported Media Type',
            message: 'Preview is not available for this file type.',
          });
        }
        try {
          const data = readVaultFileContent(app.dataDir, storage.storedName);
          return reply
            .header('Content-Type', storage.mimeType)
            .header('Content-Length', String(data.length))
            .header(
              'Content-Disposition',
              `inline; filename="${safeHeaderFilename(storage.originalName)}"`,
            )
            .header('Cache-Control', 'no-store')
            .header('X-Content-Type-Options', 'nosniff')
            .send(data);
        } catch (error) {
          if (error instanceof VaultError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.get('/folders', async (): Promise<VaultFolder[]> =>
      listVaultFolders(app.db),
    );

    app.post<{ Body: CreateVaultFolderRequest }>(
      '/folders',
      async (request, reply) => {
        try {
          return reply
            .code(201)
            .send(createVaultFolder(app.db, request.body));
        } catch (error) {
          if (error instanceof VaultError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.patch<{ Params: { id: string }; Body: UpdateVaultFolderRequest }>(
      '/folders/:id',
      async (request, reply) => {
        try {
          const folder = updateVaultFolder(
            app.db,
            request.params.id,
            request.body,
          );
          if (!folder) {
            return reply.code(404).send({
              error: 'Not Found',
              message: 'Vault folder not found.',
            });
          }
          return folder;
        } catch (error) {
          if (error instanceof VaultError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.delete<{ Params: { id: string } }>(
      '/folders/:id',
      async (request, reply) => {
        if (!deleteVaultFolder(app.db, request.params.id)) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Vault folder not found.',
          });
        }
        return reply.code(204).send();
      },
    );

    app.get('/tags', async (): Promise<VaultTag[]> =>
      listVaultTags(app.db),
    );

    app.patch<{ Params: { id: string }; Body: RenameVaultTagRequest }>(
      '/tags/:id',
      async (request, reply) => {
        try {
          const tag = renameVaultTag(app.db, request.params.id, request.body);
          if (!tag) {
            return reply.code(404).send({
              error: 'Not Found',
              message: 'Vault tag not found.',
            });
          }
          return tag;
        } catch (error) {
          if (error instanceof VaultError) {
            return reply.code(error.status).send(errorBody(error));
          }
          throw error;
        }
      },
    );

    app.delete<{ Params: { id: string } }>(
      '/tags/:id',
      async (request, reply) => {
        if (!deleteVaultTag(app.db, request.params.id)) {
          return reply.code(404).send({
            error: 'Not Found',
            message: 'Vault tag not found.',
          });
        }
        return reply.code(204).send();
      },
    );
  },
};

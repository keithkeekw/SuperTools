import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import type { DatabaseSync } from 'node:sqlite';
import type {
  AppSetting,
  AppSettingsResponse,
  ChangePasswordRequest,
  ChangePasswordResponse,
  HealthResponse,
  ReembedAllResponse,
  ReorderAppSettingsRequest,
  RestoreBackupResponse,
  RetrieveAiModelsRequest,
  UpdateCheckResponse,
  UpdateInstallRequest,
  UpdateLoginBackgroundRequest,
  TestWebSearchSettingsRequest,
  TestWebSearchSettingsResponse,
  UpdateShortcutSettingsRequest,
  UpdateWebSearchSettingsRequest,
  UpdateWorldClockSettingsRequest,
  TestAiChatSettingsRequest,
  TestAiChatSettingsResponse,
  TestAiSettingsRequest,
  TestAiSettingsResponse,
  TestDeepSeekSettingsRequest,
  TestDeepSeekSettingsResponse,
  UpdateAiChatSettingsRequest,
  UpdateDeepSeekSettingsRequest,
  ToolSummary,
  UpdateAiSettingsRequest,
  UpdateAppSettingRequest,
  VerifyCredentialsRequest,
  VerifyCredentialsResponse,
} from '@supertools/shared';
import { AiError, getStoredAiSettings, resolveTestSettings, saveAiSettings, toAiSettings } from './ai/settings.ts';
import { testEmbeddingConnection } from './ai/provider.ts';
import {
  getStoredDeepSeekSettings,
  resolveDeepSeekTestSettings,
  saveDeepSeekSettings,
  toDeepSeekSettings,
} from './ai/deepseek.ts';
import { testDeepSeekConnection } from './ai/deepseek-provider.ts';
import {
  getStoredAiChatSettings,
  resolveOpenAiChatTestSettings,
  saveAiChatSettings,
  toAiChatSettings,
} from './ai/chat-settings.ts';
import { testChatConnection } from './ai/chat-provider.ts';
import {
  getStoredWebSearchSettings,
  resolveWebSearchTestSettings,
  saveWebSearchSettings,
  toWebSearchSettings,
} from './ai/web-search-settings.ts';
import { testWebSearchConnection } from './ai/web-search.ts';
import { retrieveAiModels } from './ai/models.ts';
import { EmbeddingService } from './ai/service.ts';
import {
  DEFAULT_ADMIN_USERNAME,
  storeAdminPassword,
  validateNewPassword,
  verifyAdminCredentials,
} from './auth/password.ts';
import { openDatabase } from './db/open.ts';
import {
  BackupError,
  MAX_BACKUP_BYTES,
  buildBackupFilename,
  createBackupBuffer,
  restoreBackupFromBuffer,
} from './backup.ts';
import {
  isToolEnabled,
  orderToolsBySetting,
  setToolEnabled,
  setToolOrder,
} from './settings/app-settings.ts';
import {
  ShortcutSettingsError,
  getShortcutSettings,
  saveShortcutSettings,
} from './settings/shortcuts.ts';
import {
  WorldClockSettingsError,
  getWorldClockSettings,
  saveWorldClockSettings,
} from './settings/world-clocks.ts';
import {
  LOGIN_BACKGROUND_BODY_LIMIT,
  LoginBackgroundError,
  deleteLoginBackground,
  getLoginBackgroundImage,
  getLoginBackgroundSettings,
  saveLoginBackground,
} from './settings/login-background.ts';
import { UpdateError } from './update/github.ts';
import {
  UpdateService,
  type PendingRestartPayload,
} from './update/service.ts';
import { listTools, registerTools } from './tools/registry.ts';

declare module 'fastify' {
  interface FastifyInstance {
    db: DatabaseSync;
    dataDir: string;
    embeddings: EmbeddingService;
  }
}

function aiErrorBody(error: AiError): { error: string; message: string } {
  return {
    error:
      error.status === 404
        ? 'Not Found'
        : error.status === 409
          ? 'Conflict'
          : error.status === 401 || error.status === 403
            ? 'Unauthorized'
            : error.status === 502
              ? 'Bad Gateway'
              : 'Bad Request',
    message: error.message,
  };
}

const pkg = JSON.parse(
  readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
) as { version: string };

export const APP_VERSION = pkg.version;

function updateErrorBody(error: UpdateError): {
  error: string;
  message: string;
} {
  return {
    error:
      error.status === 404
        ? 'Not Found'
        : error.status === 409
          ? 'Conflict'
          : error.status === 502
            ? 'Bad Gateway'
            : error.status === 500
              ? 'Internal Server Error'
              : 'Bad Request',
    message: error.message,
  };
}

export interface BuildAppOptions {
  /** Path to the SQLite database file. Tests pass a temp file; `:memory:` works too. */
  dbPath: string;
  /** Enable Fastify request logging (default: true). Tests pass false. */
  logger?: boolean;
  /** Directory with the built web app (`index.html` + assets). Omit in dev. */
  webDistDir?: string | null;
  /** App data directory; defaults to the directory containing dbPath. */
  dataDir?: string;
  /** Bind host used for post-update health checks (default: 127.0.0.1). */
  host?: string;
  /** Bind port used for post-update health checks (default: 4310). */
  port?: number;
  /** Called after an update has been staged and the restart helper is running. */
  onRestart?: () => void;
  /** Test/advanced overrides for the GitHub release updater. */
  update?: {
    repo?: string;
    apiBaseUrl?: string;
    fetchImpl?: typeof fetch;
    installDependencies?: (stagingDir: string) => Promise<void>;
    restartApp?: (
      pendingPath: string,
      payload: PendingRestartPayload,
    ) => void | Promise<void>;
  };
}

function isApiPath(pathname: string): boolean {
  return pathname === '/api' || pathname.startsWith('/api/');
}

function notFoundBody(url: string): { error: string; message: string } {
  return { error: 'Not Found', message: `Route ${url} not found` };
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? true });
  app.addContentTypeParser(
    'application/octet-stream',
    { parseAs: 'buffer', bodyLimit: MAX_BACKUP_BYTES },
    (_request, body, done) => {
      done(null, body);
    },
  );

  const db = openDatabase({ dbPath: options.dbPath });
  app.decorate('db', db);
  const embeddings = new EmbeddingService(db);
  app.decorate('embeddings', embeddings);
  app.addHook('preClose', async () => {
    await app.embeddings.close();
  });
  app.addHook('onClose', async () => {
    if (app.db.isOpen) {
      app.db.close();
    }
  });
  embeddings.start();

  const dataDir =
    options.dataDir ??
    (options.dbPath === ':memory:'
      ? process.cwd()
      : dirname(options.dbPath));
  app.decorate('dataDir', dataDir);
  const updateService = new UpdateService({
    db,
    dbPath: options.dbPath,
    dataDir,
    currentVersion: APP_VERSION,
    host: options.host ?? process.env.HOST ?? '127.0.0.1',
    port:
      options.port ??
      (Number.isInteger(Number(process.env.PORT)) && Number(process.env.PORT) > 0
        ? Number(process.env.PORT)
        : 4310),
    repo: options.update?.repo,
    apiBaseUrl:
      options.update?.apiBaseUrl ??
      process.env.SUPERTOOLS_UPDATE_API_BASE_URL,
    fetchImpl: options.update?.fetchImpl,
    installDependencies: options.update?.installDependencies,
    restartApp: options.update?.restartApp,
    onRestart: options.onRestart,
  });

  // --- API routes -----------------------------------------------------------
  app.get('/api/health', async (): Promise<HealthResponse> => ({
    status: 'ok',
    version: APP_VERSION,
  }));

  app.get('/api/tools', async (): Promise<ToolSummary[]> => listTools());

  app.post<{ Body: VerifyCredentialsRequest }>(
    '/api/auth/verify',
    async (request, reply) => {
      const body = request.body;
      if (
        !body ||
        typeof body.username !== 'string' ||
        typeof body.password !== 'string'
      ) {
        return reply.code(400).send({
          error: 'Bad Request',
          message: 'Username and password are required.',
        });
      }

      if (
        !verifyAdminCredentials(app.db, body.username.trim(), body.password)
      ) {
        return reply.code(401).send({
          error: 'Unauthorized',
          message: 'Invalid username or password.',
        });
      }

      return { ok: true } satisfies VerifyCredentialsResponse;
    },
  );

  app.post<{ Body: ChangePasswordRequest }>(
    '/api/settings/password',
    async (request, reply) => {
      const body = request.body;
      if (
        !body ||
        typeof body.currentPassword !== 'string' ||
        typeof body.newPassword !== 'string'
      ) {
        return reply.code(400).send({
          error: 'Bad Request',
          message: 'Current and new passwords are required.',
        });
      }

      if (body.currentPassword.length === 0) {
        return reply.code(400).send({
          error: 'Bad Request',
          message: 'Enter your current password.',
        });
      }

      const validationError = validateNewPassword(body.newPassword);
      if (validationError) {
        return reply.code(400).send({
          error: 'Bad Request',
          message: validationError,
        });
      }

      if (
        !verifyAdminCredentials(
          app.db,
          DEFAULT_ADMIN_USERNAME,
          body.currentPassword,
        )
      ) {
        return reply.code(401).send({
          error: 'Unauthorized',
          message: 'Current password is incorrect.',
        });
      }

      storeAdminPassword(app.db, body.newPassword);
      return { ok: true } satisfies ChangePasswordResponse;
    },
  );

  app.get('/api/settings/shortcuts', async () =>
    getShortcutSettings(app.db),
  );

  app.put<{ Body: UpdateShortcutSettingsRequest }>(
    '/api/settings/shortcuts',
    async (request, reply) => {
      try {
        return saveShortcutSettings(app.db, request.body);
      } catch (error) {
        if (error instanceof ShortcutSettingsError) {
          return reply.code(error.status).send({
            error: 'Bad Request',
            message: error.message,
          });
        }
        throw error;
      }
    },
  );

  app.get('/api/settings/world-clocks', async () =>
    getWorldClockSettings(app.db),
  );

  app.put<{ Body: UpdateWorldClockSettingsRequest }>(
    '/api/settings/world-clocks',
    async (request, reply) => {
      try {
        return saveWorldClockSettings(app.db, request.body);
      } catch (error) {
        if (error instanceof WorldClockSettingsError) {
          return reply.code(error.status).send({
            error: 'Bad Request',
            message: error.message,
          });
        }
        throw error;
      }
    },
  );

  app.get('/api/settings/login-background', async () =>
    getLoginBackgroundSettings(app.db),
  );

  app.put<{ Body: UpdateLoginBackgroundRequest }>(
    '/api/settings/login-background',
    { bodyLimit: LOGIN_BACKGROUND_BODY_LIMIT },
    async (request, reply) => {
      try {
        return saveLoginBackground(app.db, request.body);
      } catch (error) {
        if (error instanceof LoginBackgroundError) {
          return reply.code(error.status).send({
            error: 'Bad Request',
            message: error.message,
          });
        }
        throw error;
      }
    },
  );

  app.delete('/api/settings/login-background', async () =>
    deleteLoginBackground(app.db),
  );

  app.get('/api/login/background', async (_request, reply) => {
    const image = getLoginBackgroundImage(app.db);
    if (!image) {
      return reply.code(404).send({
        error: 'Not Found',
        message: 'No custom login image is configured.',
      });
    }
    return reply
      .header('Content-Type', image.mimeType)
      .header('Content-Length', String(image.data.length))
      .header('Cache-Control', 'no-cache')
      .header('X-Content-Type-Options', 'nosniff')
      .send(image.data);
  });

  app.get<{ Querystring: { force?: string } }>(
    '/api/updates/check',
    async (request, reply): Promise<UpdateCheckResponse | { error: string; message: string }> => {
      try {
        const force =
          request.query.force === '1' || request.query.force === 'true';
        return await updateService.check(force);
      } catch (error) {
        if (error instanceof UpdateError) {
          return reply.code(error.status).send(updateErrorBody(error));
        }
        throw error;
      }
    },
  );

  app.post<{ Body: UpdateInstallRequest }>(
    '/api/updates/install',
    async (request, reply) => {
      const version = request.body?.version;
      if (typeof version !== 'string' || version.trim().length === 0) {
        return reply.code(400).send({
          error: 'Bad Request',
          message: 'A release version is required.',
        });
      }
      try {
        const result = await updateService.startInstall(version.trim());
        return reply.code(202).send(result);
      } catch (error) {
        if (error instanceof UpdateError) {
          return reply.code(error.status).send(updateErrorBody(error));
        }
        throw error;
      }
    },
  );

  app.get('/api/updates/status', async () => updateService.getStatus());

  app.get('/api/settings/backup', async (_request, reply) => {
    const filename = buildBackupFilename();
    const buffer = await createBackupBuffer(app.db, dataDir);
    return reply
      .header('Content-Type', 'application/vnd.sqlite3')
      .header('Content-Disposition', `attachment; filename="${filename}"`)
      .header('Content-Length', String(buffer.length))
      .header('Cache-Control', 'no-store')
      .send(buffer);
  });

  app.post<{ Body: Buffer }>(
    '/api/settings/restore',
    { bodyLimit: MAX_BACKUP_BYTES },
    async (request, reply) => {
      try {
        const body = request.body;
        if (!Buffer.isBuffer(body) || body.length === 0) {
          return reply.code(400).send({
            error: 'Bad Request',
            message: 'Choose a non-empty SQLite backup file.',
          });
        }
        const result = await restoreBackupFromBuffer({
          db: app.db,
          dbPath: options.dbPath,
          dataDir,
          buffer: body,
          stopService: async () => {
            await app.embeddings.close();
          },
          startService: () => {
            const nextEmbeddings = new EmbeddingService(app.db);
            app.embeddings = nextEmbeddings;
            nextEmbeddings.start();
          },
        });
        return { ok: true, ...result } satisfies RestoreBackupResponse;
      } catch (error) {
        if (error instanceof BackupError) {
          return reply.code(error.status).send({
            error:
              error.status === 413
                ? 'Payload Too Large'
                : error.status === 500
                  ? 'Internal Server Error'
                  : 'Bad Request',
            message: error.message,
          });
        }
        throw error;
      }
    },
  );

  app.get('/api/settings/apps', async (): Promise<AppSettingsResponse> => ({
    apps: orderToolsBySetting(app.db, listTools()).map((tool) => ({
      id: tool.id,
      enabled: isToolEnabled(app.db, tool.id),
    })),
  }));

  app.put<{ Body: ReorderAppSettingsRequest }>(
    '/api/settings/apps/order',
    async (request, reply): Promise<AppSettingsResponse | { error: string; message: string }> => {
      const ids = request.body?.ids;
      const knownIds = listTools().map((tool) => tool.id);
      if (
        !Array.isArray(ids) ||
        ids.some((id) => typeof id !== 'string') ||
        ids.length !== knownIds.length ||
        new Set(ids).size !== ids.length ||
        ids.some((id) => !knownIds.includes(id))
      ) {
        return reply.code(400).send({
          error: 'Bad Request',
          message: 'The ids field must list every app exactly once.',
        });
      }
      setToolOrder(app.db, ids);
      return {
        apps: orderToolsBySetting(app.db, listTools()).map((tool) => ({
          id: tool.id,
          enabled: isToolEnabled(app.db, tool.id),
        })),
      };
    },
  );

  app.put<{
    Params: { toolId: string };
    Body: UpdateAppSettingRequest;
  }>('/api/settings/apps/:toolId', async (request, reply) => {
    const { toolId } = request.params;
    if (!listTools().some((tool) => tool.id === toolId)) {
      return reply.code(404).send({
        error: 'Not Found',
        message: `Tool ${toolId} not found`,
      });
    }

    const enabled = request.body?.enabled;
    if (typeof enabled !== 'boolean') {
      return reply.code(400).send({
        error: 'Bad Request',
        message: 'The enabled field must be a boolean.',
      });
    }

    setToolEnabled(app.db, toolId, enabled);
    return { id: toolId, enabled } satisfies AppSetting;
  });

  // --- AI settings ----------------------------------------------------------
  app.get('/api/ai/settings', async () =>
    toAiSettings(
      getStoredAiSettings(app.db),
      getStoredAiChatSettings(app.db)?.openaiChatModel,
    ),
  );

  app.put<{ Body: UpdateAiSettingsRequest }>(
    '/api/ai/settings',
    async (request, reply) => {
      try {
        const saved = saveAiSettings(app.db, request.body);
        app.embeddings.enqueueAllProjects();
        return toAiSettings(
          saved,
          getStoredAiChatSettings(app.db)?.openaiChatModel,
        );
      } catch (error) {
        if (error instanceof AiError) {
          return reply.code(error.status).send(aiErrorBody(error));
        }
        throw error;
      }
    },
  );

  app.post<{ Body: TestAiSettingsRequest }>(
    '/api/ai/test',
    async (request, reply) => {
      try {
        const settings = resolveTestSettings(app.db, request.body);
        const result = await testEmbeddingConnection(settings);
        return { ok: true, dimensions: result.dimensions } satisfies TestAiSettingsResponse;
      } catch (error) {
        if (error instanceof AiError) {
          return reply.code(error.status).send(aiErrorBody(error));
        }
        throw error;
      }
    },
  );

  app.post('/api/ai/reembed', async (): Promise<ReembedAllResponse> => {
    return app.embeddings.reembedAll();
  });

  // --- DeepSeek settings -----------------------------------------------------
  app.get('/api/ai/deepseek/settings', async () =>
    toDeepSeekSettings(getStoredDeepSeekSettings(app.db)),
  );

  app.put<{ Body: UpdateDeepSeekSettingsRequest }>(
    '/api/ai/deepseek/settings',
    async (request, reply) => {
      try {
        const saved = saveDeepSeekSettings(app.db, request.body);
        return toDeepSeekSettings(saved);
      } catch (error) {
        if (error instanceof AiError) {
          return reply.code(error.status).send(aiErrorBody(error));
        }
        throw error;
      }
    },
  );

  app.post<{ Body: TestDeepSeekSettingsRequest }>(
    '/api/ai/deepseek/test',
    async (request, reply) => {
      try {
        const settings = resolveDeepSeekTestSettings(app.db, request.body);
        const result = await testDeepSeekConnection(settings);
        return {
          ok: true,
          model: result.model,
        } satisfies TestDeepSeekSettingsResponse;
      } catch (error) {
        if (error instanceof AiError) {
          return reply.code(error.status).send(aiErrorBody(error));
        }
        throw error;
      }
    },
  );

  app.post<{ Body: RetrieveAiModelsRequest }>(
    '/api/ai/models',
    async (request, reply) => {
      try {
        const models = await retrieveAiModels(app.db, request.body);
        return { models };
      } catch (error) {
        if (error instanceof AiError) {
          return reply.code(error.status).send(aiErrorBody(error));
        }
        throw error;
      }
    },
  );

  // --- AI chat provider settings --------------------------------------------
  app.get('/api/ai/chat/settings', async () =>
    toAiChatSettings(app.db, getStoredAiChatSettings(app.db)),
  );

  app.put<{ Body: UpdateAiChatSettingsRequest }>(
    '/api/ai/chat/settings',
    async (request, reply) => {
      try {
        const saved = saveAiChatSettings(app.db, request.body);
        return toAiChatSettings(app.db, saved);
      } catch (error) {
        if (error instanceof AiError) {
          return reply.code(error.status).send(aiErrorBody(error));
        }
        throw error;
      }
    },
  );

  app.get('/api/ai/web-search/settings', async () =>
    toWebSearchSettings(getStoredWebSearchSettings(app.db)),
  );

  app.put<{ Body: UpdateWebSearchSettingsRequest }>(
    '/api/ai/web-search/settings',
    async (request, reply) => {
      try {
        const saved = saveWebSearchSettings(app.db, request.body);
        return toWebSearchSettings(saved);
      } catch (error) {
        if (error instanceof AiError) {
          return reply.code(error.status).send(aiErrorBody(error));
        }
        throw error;
      }
    },
  );

  app.post<{ Body: TestWebSearchSettingsRequest }>(
    '/api/ai/web-search/test',
    async (request, reply) => {
      try {
        const settings = resolveWebSearchTestSettings(app.db, request.body);
        const result = await testWebSearchConnection(settings);
        return {
          ok: true,
          provider: result.provider,
        } satisfies TestWebSearchSettingsResponse;
      } catch (error) {
        if (error instanceof AiError) {
          return reply.code(error.status).send(aiErrorBody(error));
        }
        throw error;
      }
    },
  );

  app.post<{ Body: TestAiChatSettingsRequest }>(
    '/api/ai/chat/test',
    async (request, reply) => {
      try {
        const settings = resolveOpenAiChatTestSettings(
          app.db,
          request.body,
        );
        const result = await testChatConnection(settings);
        return {
          ok: true,
          provider: 'openai_compatible',
          model: result.model,
        } satisfies TestAiChatSettingsResponse;
      } catch (error) {
        if (error instanceof AiError) {
          return reply.code(error.status).send(aiErrorBody(error));
        }
        throw error;
      }
    },
  );

  await registerTools(app);

  // --- Static web app (production build) -------------------------------------
  const webDistDir =
    options.webDistDir && existsSync(join(options.webDistDir, 'index.html'))
      ? options.webDistDir
      : null;

  if (webDistDir) {
    await app.register(fastifyStatic, { root: webDistDir });

    // SPA fallback: unknown GET routes render index.html so client-side routing
    // works on refresh/deep links. Unknown /api routes stay JSON 404s.
    app.setNotFoundHandler((request, reply) => {
      const pathname = request.url.split('?')[0] ?? '/';

      if (isApiPath(pathname) || (request.method !== 'GET' && request.method !== 'HEAD')) {
        return reply.code(404).send(notFoundBody(pathname));
      }

      return reply.type('text/html').sendFile('index.html');
    });
  } else {
    app.get('/', async (_request, reply) => {
      return reply
        .type('text/plain; charset=utf-8')
        .send(
          'SuperTools API is running. The web UI has not been built: run "npm run build" and restart, or use the Vite dev server at http://localhost:5173.',
        );
    });

    app.setNotFoundHandler((request, reply) => {
      const pathname = request.url.split('?')[0] ?? '/';
      return reply.code(404).send(notFoundBody(pathname));
    });
  }

  return app;
}

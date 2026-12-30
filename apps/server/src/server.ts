import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { buildApp } from './app.ts';
import { getDataDir } from './paths.ts';

const DEFAULT_PORT = 4310;
const HOST = process.env.HOST ?? '127.0.0.1';
const PORT = process.env.PORT === undefined ? DEFAULT_PORT : Number(process.env.PORT);

if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  console.error(`Invalid PORT "${process.env.PORT}". Expected an integer between 1 and 65535.`);
  process.exit(1);
}

const dataDir = getDataDir();
const dbPath = join(dataDir, 'supertools.db');

// apps/server/src/server.ts -> apps/web/dist
const webDistCandidate = resolve(import.meta.dirname, '..', '..', 'web', 'dist');
const webDistDir = existsSync(join(webDistCandidate, 'index.html')) ? webDistCandidate : null;

const app = await buildApp({
  dbPath,
  webDistDir,
  dataDir,
  host: HOST,
  port: PORT,
  onRestart: () => {
    app.log.info('Restarting SuperTools after applying update...');
    setTimeout(() => {
      app.close().then(
        () => process.exit(0),
        (error: unknown) => {
          app.log.error(error);
          process.exit(1);
        },
      );
    }, 400);
  },
});

try {
  await app.listen({ host: HOST, port: PORT });
  app.log.info(`Database: ${dbPath}`);
  app.log.info(`Web UI:   ${webDistDir ?? 'not built (use the Vite dev server on http://localhost:5173)'}`);
  app.log.info(`SuperTools is running at http://${HOST}:${PORT}`);
} catch (error) {
  const code = (error as NodeJS.ErrnoException).code;

  if (code === 'EADDRINUSE') {
    app.log.error(
      `Port ${PORT} is already in use. Stop the process using it, or start with a different port: PORT=4311 npm start`,
    );
  } else {
    app.log.error(error);
  }

  await app.close();
  process.exit(1);
}

let shuttingDown = false;

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    app.log.info(`Received ${signal}, shutting down...`);
    app.close().then(
      () => process.exit(0),
      (error: unknown) => {
        app.log.error(error);
        process.exit(1);
      },
    );
  });
}

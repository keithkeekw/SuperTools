import {
  appendFileSync,
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { spawn } from 'node:child_process';

const pendingPath = process.argv[2];
if (!pendingPath) {
  process.exit(1);
}

const updatesDir = dirname(pendingPath);
let payload;
try {
  payload = JSON.parse(readFileSync(pendingPath, 'utf8'));
} catch {
  process.exit(1);
}

const dataDir =
  typeof payload.dataDir === 'string' && payload.dataDir
    ? payload.dataDir
    : dirname(updatesDir);
const logsDir = join(updatesDir, 'logs');
mkdirSync(logsDir, { recursive: true });
const logPath = join(logsDir, `restart-${payload.version ?? 'update'}.log`);
let updatedChild = null;
let updatedChildExited = false;

function log(message) {
  try {
    appendFileSync(
      logPath,
      `[${new Date().toISOString()}] ${message}\n`,
    );
  } catch {
    // Ignore logging failures; the update still proceeds.
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

function removeIfExists(path) {
  try {
    if (existsSync(path)) {
      unlinkSync(path);
    }
  } catch {
    // Best effort cleanup.
  }
}

function serviceUrl() {
  let host =
    typeof payload.host === 'string' && payload.host
      ? payload.host
      : '127.0.0.1';
  if (host === '0.0.0.0' || host === '::') {
    host = '127.0.0.1';
  }
  if (host.includes(':') && !host.startsWith('[')) {
    host = `[${host}]`;
  }
  const port =
    Number.isInteger(payload.port) && payload.port > 0
      ? payload.port
      : 4310;
  return `http://${host}:${port}`;
}

function spawnServer(entry, cwd, logFile) {
  const logFd = openSync(logFile, 'a');
  try {
    const child = spawn(process.execPath, [entry], {
      cwd,
      detached: true,
      windowsHide: true,
      stdio: ['ignore', logFd, logFd],
      env: {
        ...process.env,
        SUPERTOOLS_DATA_DIR: dataDir,
        HOST:
          typeof payload.host === 'string' && payload.host
            ? payload.host
            : '127.0.0.1',
        PORT: String(
          Number.isInteger(payload.port) && payload.port > 0
            ? payload.port
            : 4310,
        ),
      },
    });
    child.unref();
    return child;
  } finally {
    closeSync(logFd);
  }
}

async function waitForExit(pid, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isAlive(pid)) {
      return true;
    }
    await sleep(150);
  }
  return !isAlive(pid);
}

async function waitForHealth(child, version, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (updatedChildExited || !child.pid || !isAlive(child.pid)) {
      return false;
    }
    try {
      const response = await fetch(`${serviceUrl()}/api/health`, {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(2000),
      });
      if (response.ok) {
        const body = await response.json().catch(() => null);
        if (
          body &&
          body.status === 'ok' &&
          typeof body.version === 'string' &&
          body.version === version
        ) {
          return true;
        }
      }
    } catch {
      // Server is still starting.
    }
    await sleep(500);
  }
  return false;
}

function restoreCurrentJson() {
  const currentPath = join(updatesDir, 'current.json');
  if (
    payload.previousCurrentJson === null ||
    payload.previousCurrentJson === undefined
  ) {
    removeIfExists(currentPath);
    return;
  }
  writeFileSync(currentPath, String(payload.previousCurrentJson), 'utf8');
}

function restoreDatabaseBackup() {
  if (
    !updatedChild ||
    typeof payload.backupPath !== 'string' ||
    !payload.backupPath ||
    !existsSync(payload.backupPath) ||
    typeof payload.dbPath !== 'string' ||
    !payload.dbPath ||
    payload.dbPath === ':memory:'
  ) {
    return;
  }
  try {
    removeIfExists(`${payload.dbPath}-wal`);
    removeIfExists(`${payload.dbPath}-shm`);
    copyFileSync(payload.backupPath, payload.dbPath);
    log('Restored the database from the pre-update backup.');
  } catch (error) {
    log(
      `Unable to restore the database backup: ${
        error?.message ?? String(error)
      }`,
    );
  }
}

async function rollback(reason) {
  log(`Update failed: ${reason}`);
  try {
    if (updatedChild && updatedChild.pid) {
      if (isAlive(updatedChild.pid)) {
        try {
          updatedChild.kill('SIGTERM');
        } catch {
          // Ignore and try again below.
        }
        if (!(await waitForExit(updatedChild.pid, 5000))) {
          try {
            updatedChild.kill('SIGKILL');
          } catch {
            // Ignore kill errors.
          }
          await sleep(500);
        }
      }
      await sleep(250);
    }

    restoreCurrentJson();
    restoreDatabaseBackup();

    if (
      typeof payload.previousEntry === 'string' &&
      existsSync(payload.previousEntry)
    ) {
      const previousLog = join(
        logsDir,
        `server-${payload.previousVersion ?? 'previous'}.log`,
      );
      const previousCwd =
        typeof payload.previousCwd === 'string' && payload.previousCwd
          ? payload.previousCwd
          : dataDir;
      const previousChild = spawnServer(
        payload.previousEntry,
        previousCwd,
        previousLog,
      );
      log(
        `Restarted previous version ${
          payload.previousVersion ?? ''
        } (pid ${previousChild.pid ?? 'unknown'}).`,
      );
    } else {
      log('No previous server entry was found to restart.');
    }
  } catch (error) {
    log(`Rollback error: ${error?.message ?? String(error)}`);
  } finally {
    removeIfExists(pendingPath);
  }
}

async function main() {
  const oldPid = Number(payload.oldPid);
  if (Number.isInteger(oldPid) && oldPid > 0 && oldPid !== process.pid) {
    const exited = await waitForExit(oldPid, 45_000);
    if (!exited) {
      log(
        `Warning: previous server process ${oldPid} was still running after 45 seconds.`,
      );
    }
  }

  if (typeof payload.activeDir !== 'string' || !payload.activeDir) {
    throw new Error('The update payload is missing the active version directory.');
  }
  const targetDir = join(updatesDir, payload.activeDir);
  const entry = join(targetDir, 'apps', 'server', 'src', 'server.ts');
  if (!existsSync(entry)) {
    throw new Error(`The updated server entry was not found at ${entry}.`);
  }

  const currentPath = join(updatesDir, 'current.json');
  writeFileSync(
    currentPath,
    `${JSON.stringify(
      {
        version: payload.version,
        activeDir: payload.activeDir,
        updatedAt: new Date().toISOString(),
      },
      null,
      2,
    )}\n`,
    'utf8',
  );
  log(`Activated version ${payload.version} (${payload.activeDir}).`);

  const serverLog = join(logsDir, `server-${payload.version}.log`);
  try {
    updatedChild = spawnServer(entry, targetDir, serverLog);
  } catch (error) {
    throw new Error(
      `Unable to start the updated server: ${
        error?.message ?? String(error)
      }`,
    );
  }
  updatedChild.once('exit', () => {
    updatedChildExited = true;
  });
  log(
    `Started updated server version ${payload.version} (pid ${
      updatedChild.pid ?? 'unknown'
    }, log ${serverLog}).`,
  );

  const healthy = await waitForHealth(updatedChild, payload.version, 45_000);
  if (!healthy) {
    throw new Error('The updated server did not become healthy in time.');
  }

  log(`Update to ${payload.version} completed successfully.`);
  removeIfExists(pendingPath);
  process.exit(0);
}

main().catch(async (error) => {
  await rollback(error?.message ?? String(error));
  process.exit(1);
});

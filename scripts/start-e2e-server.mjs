import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const port = process.env.PORT ?? '4399';
const host = '127.0.0.1';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const entry = join(root, 'apps', 'server', 'src', 'server.ts');
const webDist = join(root, 'apps', 'web', 'dist', 'index.html');

if (!existsSync(webDist)) {
  console.error(
    'The web build is missing. Run "npm run build" before the Playwright smoke tests.',
  );
  process.exit(1);
}

const dataDir = mkdtempSync(join(tmpdir(), 'supertools-e2e-'));
const child = spawn(process.execPath, [entry], {
  cwd: root,
  env: {
    ...process.env,
    HOST: host,
    PORT: port,
    SUPERTOOLS_DATA_DIR: dataDir,
    SUPERTOOLS_UPDATE_API_BASE_URL:
      process.env.SUPERTOOLS_UPDATE_API_BASE_URL ?? 'http://127.0.0.1:1',
  },
  stdio: 'inherit',
  windowsHide: true,
});

let stopping = false;
function shutdown(signal = 'SIGTERM') {
  if (stopping) {
    return;
  }
  stopping = true;
  try {
    child.kill(signal);
  } catch {
    // Child may already have exited.
  }
  setTimeout(() => {
    rmSync(dataDir, { recursive: true, force: true });
    process.exit(0);
  }, 300);
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => shutdown(signal));
}

child.on('error', (error) => {
  console.error(`Unable to start the e2e server: ${error.message}`);
  rmSync(dataDir, { recursive: true, force: true });
  process.exit(1);
});

child.on('exit', (code) => {
  if (!stopping) {
    rmSync(dataDir, { recursive: true, force: true });
    process.exit(code ?? 1);
  }
});

import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getDataDir } from '../apps/server/src/paths.ts';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const localRoot = resolve(scriptDir, '..');
const localEntry = join(localRoot, 'apps', 'server', 'src', 'server.ts');
const dataDir = getDataDir();
const updatesDir = join(dataDir, 'updates');
const currentPath = join(updatesDir, 'current.json');

let entry = localEntry;
let cwd = localRoot;

if (existsSync(currentPath)) {
  try {
    const current = JSON.parse(readFileSync(currentPath, 'utf8'));
    if (typeof current?.activeDir === 'string' && current.activeDir.length > 0) {
      const versionsRoot = resolve(updatesDir, 'versions');
      const candidateDir = resolve(updatesDir, current.activeDir);
      if (candidateDir.startsWith(`${versionsRoot}${sep}`)) {
        const candidateEntry = join(
          candidateDir,
          'apps',
          'server',
          'src',
          'server.ts',
        );
        if (existsSync(candidateEntry)) {
          entry = candidateEntry;
          cwd = candidateDir;
          console.log(
            `[SuperTools] Starting installed version ${
              current.version ?? 'unknown'
            } from ${candidateDir}`,
          );
        } else {
          console.warn(
            `[SuperTools] Installed version at ${candidateDir} is missing its server entry; starting the local checkout instead.`,
          );
        }
      } else {
        console.warn(
          '[SuperTools] Ignoring an invalid installed-version path; starting the local checkout instead.',
        );
      }
    }
  } catch (error) {
    console.warn(
      `[SuperTools] Unable to read installed version info: ${
        error?.message ?? String(error)
      }. Starting the local checkout instead.`,
    );
  }
}

if (!existsSync(entry)) {
  console.error(`SuperTools server entry not found at ${entry}`);
  process.exit(1);
}

const child = spawn(process.execPath, [entry], {
  cwd,
  env: process.env,
  stdio: 'inherit',
});

child.on('error', (error) => {
  console.error(`Unable to start SuperTools: ${error.message}`);
  process.exit(1);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (!child.killed) {
      try {
        child.kill(signal);
      } catch {
        // Child may already be exiting.
      }
    }
  });
}

child.on('exit', (code, signal) => {
  process.exit(signal ? 0 : (code ?? 1));
});

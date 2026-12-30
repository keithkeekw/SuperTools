import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { backup as sqliteBackup, type DatabaseSync } from 'node:sqlite';
import type {
  UpdateCheckResponse,
  UpdateInstallStartResponse,
  UpdateInstallPhase,
  UpdateStatusResponse,
} from '@supertools/shared';
import { extractReleaseZip, MAX_RELEASE_BYTES } from './archive.ts';
import {
  DEFAULT_GITHUB_API_BASE_URL,
  DEFAULT_GITHUB_REPO,
  UpdateError,
  compareVersions,
  fetchLatestRelease,
  publicRelease,
  type ResolvedRelease,
} from './github.ts';

const CHECK_CACHE_MS = 10 * 60 * 1000;
const DEPENDENCY_INSTALL_TIMEOUT_MS = 5 * 60 * 1000;

export interface PendingRestartPayload {
  version: string;
  activeDir: string;
  dataDir: string;
  dbPath: string;
  host: string;
  port: number;
  oldPid: number;
  previousVersion: string;
  previousEntry: string;
  previousCwd: string;
  previousCurrentJson: string | null;
  backupPath: string | null;
  requestedAt: string;
}

export interface UpdateServiceOptions {
  db: DatabaseSync;
  dbPath: string;
  dataDir: string;
  currentVersion: string;
  host: string;
  port: number;
  repo?: string;
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
  installDependencies?: (stagingDir: string) => Promise<void>;
  restartApp?: (
    pendingPath: string,
    payload: PendingRestartPayload,
  ) => void | Promise<void>;
  onRestart?: () => void;
}

interface CachedCheck {
  response: UpdateCheckResponse;
  resolved: ResolvedRelease | null;
  expiresAt: number;
}

function resolveNpmInvocation(): { command: string; args: string[]; shell: boolean } {
  const execPath = process.env.npm_execpath;
  if (execPath && existsSync(execPath)) {
    return {
      command: process.execPath,
      args: [execPath],
      shell: false,
    };
  }
  if (process.platform === 'win32') {
    return {
      command: 'npm.cmd',
      args: [],
      shell: true,
    };
  }
  return {
    command: 'npm',
    args: [],
    shell: false,
  };
}

function defaultInstallDependencies(stagingDir: string): Promise<void> {
  return new Promise((resolvePromise, rejectPromise) => {
    const npm = resolveNpmInvocation();
    const child = spawn(
      npm.command,
      [
        ...npm.args,
        'ci',
        '--omit=dev',
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
      ],
      {
        cwd: stagingDir,
        env: {
          ...process.env,
          npm_config_update_notifier: 'false',
        },
        shell: npm.shell,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      },
    );

    let output = '';
    let timedOut = false;
    const appendOutput = (chunk: Buffer) => {
      output = `${output}${chunk.toString('utf8')}`.slice(-6000);
    };
    child.stdout?.on('data', appendOutput);
    child.stderr?.on('data', appendOutput);

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, DEPENDENCY_INSTALL_TIMEOUT_MS);
    timer.unref?.();

    child.on('error', (error) => {
      clearTimeout(timer);
      rejectPromise(
        new UpdateError(
          500,
          `Unable to install update dependencies: ${error.message}`,
        ),
      );
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) {
        resolvePromise();
        return;
      }
      const tail = output.trim().split(/\r?\n/).slice(-3).join(' ');
      const reason = timedOut
        ? 'Installing dependencies timed out.'
        : `Installing dependencies failed (exit code ${code ?? 'unknown'}).`;
      rejectPromise(
        new UpdateError(500, tail ? `${reason} ${tail}` : reason),
      );
    });
  });
}

async function spawnRestartHelper(pendingPath: string): Promise<void> {
  const helperPath = join(import.meta.dirname, 'restart-helper.mjs');
  if (!existsSync(helperPath)) {
    throw new UpdateError(500, 'The update restart helper is missing.');
  }
  await new Promise<void>((resolvePromise, rejectPromise) => {
    const child = spawn(process.execPath, [helperPath, pendingPath], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: process.env,
    });
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) {
        return;
      }
      settled = true;
      if (error) {
        rejectPromise(error);
      } else {
        child.unref();
        resolvePromise();
      }
    };
    child.once('error', (error) => finish(error));
    child.once('spawn', () => finish());
  });
}

export class UpdateService {
  private readonly options: UpdateServiceOptions;
  private readonly updatesDir: string;
  private cached: CachedCheck | null = null;
  private installing = false;
  private status: UpdateStatusResponse = {
    phase: 'idle',
    version: null,
    message: 'No update in progress.',
    error: null,
    backupFile: null,
    updatedAt: null,
  };

  constructor(options: UpdateServiceOptions) {
    this.options = options;
    this.updatesDir = join(options.dataDir, 'updates');
  }

  getStatus(): UpdateStatusResponse {
    return { ...this.status };
  }

  private setPhase(
    phase: UpdateInstallPhase,
    version: string,
    message: string,
    extra: Partial<UpdateStatusResponse> = {},
  ): void {
    this.status = {
      phase,
      version,
      message,
      error: null,
      backupFile: this.status.backupFile,
      updatedAt: new Date().toISOString(),
      ...extra,
    };
  }

  private async resolveLatest(force: boolean): Promise<{
    response: UpdateCheckResponse;
    resolved: ResolvedRelease | null;
  }> {
    if (!force && this.cached && this.cached.expiresAt > Date.now()) {
      return {
        response: { ...this.cached.response, cached: true },
        resolved: this.cached.resolved,
      };
    }

    const resolved = await fetchLatestRelease({
      repo: this.options.repo ?? DEFAULT_GITHUB_REPO,
      apiBaseUrl:
        this.options.apiBaseUrl ?? DEFAULT_GITHUB_API_BASE_URL,
      fetchImpl: this.options.fetchImpl,
      currentVersion: this.options.currentVersion,
    });
    const updateAvailable = resolved
      ? compareVersions(resolved.version, this.options.currentVersion) > 0
      : false;
    const response: UpdateCheckResponse = {
      currentVersion: this.options.currentVersion,
      latestVersion: resolved?.version ?? null,
      updateAvailable,
      release: resolved ? publicRelease(resolved) : null,
      checkedAt: new Date().toISOString(),
      cached: false,
    };
    this.cached = {
      response,
      resolved,
      expiresAt: Date.now() + CHECK_CACHE_MS,
    };
    return { response, resolved };
  }

  async check(force = false): Promise<UpdateCheckResponse> {
    const { response } = await this.resolveLatest(force);
    return response;
  }

  async startInstall(version: string): Promise<UpdateInstallStartResponse> {
    if (this.installing) {
      throw new UpdateError(409, 'An update is already in progress.');
    }
    this.installing = true;
    try {
      const { response, resolved } = await this.resolveLatest(true);
      if (!resolved || !response.updateAvailable) {
        throw new UpdateError(400, 'No update is available.');
      }
      if (resolved.version !== version) {
        throw new UpdateError(
          409,
          `The latest available version is ${resolved.version}. Refresh and confirm the new version.`,
        );
      }
      if (!resolved.assetName || !resolved.assetUrl) {
        throw new UpdateError(
          502,
          `Release v${resolved.version} does not include the downloadable ${`supertools-${resolved.version}.zip`} asset.`,
        );
      }
      this.status = {
        phase: 'downloading',
        version,
        message: `Downloading SuperTools v${version}…`,
        error: null,
        backupFile: null,
        updatedAt: new Date().toISOString(),
      };
      void this.runInstall(resolved);
      return { started: true, version };
    } catch (error) {
      this.installing = false;
      throw error;
    }
  }

  private async downloadRelease(release: ResolvedRelease): Promise<Buffer> {
    if (!release.assetUrl) {
      throw new UpdateError(502, 'The release does not include a download URL.');
    }
    let response: Response;
    try {
      response = await fetchReleaseAsset(
        this.options.fetchImpl ?? fetch,
        release.assetUrl,
        this.options.currentVersion,
      );
    } catch (error) {
      if (error instanceof UpdateError) {
        throw error;
      }
      const message = error instanceof Error ? error.message : String(error);
      throw new UpdateError(
        502,
        `Unable to download the update package: ${message}`,
      );
    }
    if (!response.ok) {
      throw new UpdateError(
        502,
        `Unable to download the update package (HTTP ${response.status}).`,
      );
    }
    const contentLength = Number(response.headers.get('content-length') ?? '');
    if (Number.isFinite(contentLength) && contentLength > MAX_RELEASE_BYTES) {
      throw new UpdateError(502, 'The update package is too large.');
    }
    let buffer: Buffer;
    try {
      buffer = Buffer.from(await response.arrayBuffer());
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new UpdateError(
        502,
        `Unable to download the update package: ${message}`,
      );
    }
    if (buffer.length === 0) {
      throw new UpdateError(502, 'The update package is empty.');
    }
    if (buffer.length > MAX_RELEASE_BYTES) {
      throw new UpdateError(502, 'The update package is too large.');
    }
    return buffer;
  }

  private async resolveChecksum(release: ResolvedRelease): Promise<string> {
    if (release.checksumUrl) {
      let response: Response;
      try {
        response = await fetchChecksum(
          this.options.fetchImpl ?? fetch,
          release.checksumUrl,
          this.options.currentVersion,
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new UpdateError(
          502,
          `Unable to download the release checksum: ${message}`,
        );
      }
      if (!response.ok) {
        throw new UpdateError(
          502,
          `Unable to download the release checksum (HTTP ${response.status}).`,
        );
      }
      const text = await response.text();
      const match = /\b([a-fA-F0-9]{64})\b/.exec(text);
      const checksum = match?.[1];
      if (!checksum) {
        throw new UpdateError(
          502,
          'The release checksum file is not a valid SHA-256 checksum.',
        );
      }
      return checksum.toLowerCase();
    }
    if (release.checksumSha256) {
      return release.checksumSha256.toLowerCase();
    }
    throw new UpdateError(
      502,
      'The release does not include a SHA-256 checksum.',
    );
  }

  private async createBackup(
    version: string,
  ): Promise<{ path: string; filename: string }> {
    if (this.options.dbPath === ':memory:') {
      throw new UpdateError(
        400,
        'Updating is not supported for in-memory databases.',
      );
    }
    const backupsDir = join(dirname(this.options.dbPath), 'backups');
    mkdirSync(backupsDir, { recursive: true });
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `pre-update-${version}-${timestamp}.db`;
    const path = join(backupsDir, filename);
    await sqliteBackup(this.options.db, path);
    return { path, filename: `backups/${filename}` };
  }

  private async restartApp(
    pendingPath: string,
    payload: PendingRestartPayload,
  ): Promise<void> {
    if (this.options.restartApp) {
      await this.options.restartApp(pendingPath, payload);
      return;
    }
    try {
      await spawnRestartHelper(pendingPath);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new UpdateError(
        500,
        `Unable to start the update restart helper: ${message}`,
      );
    }
    try {
      this.options.onRestart?.();
    } catch {
      // The helper is already running; a shutdown-hook error must not roll
      // back the pending update.
    }
  }

  private async runInstall(release: ResolvedRelease): Promise<void> {
    const version = release.version;
    let stagingDir: string | null = null;
    let pendingPath: string | null = null;
    let pendingWritten = false;
    let scheduled = false;
    let backupFile: string | null = null;
    try {
      this.setPhase(
        'downloading',
        version,
        `Downloading SuperTools v${version}…`,
      );
      const archive = await this.downloadRelease(release);

      this.setPhase(
        'verifying',
        version,
        'Verifying the release SHA-256 checksum…',
      );
      const expectedChecksum = await this.resolveChecksum(release);
      const actualChecksum = createHash('sha256')
        .update(archive)
        .digest('hex');
      if (actualChecksum !== expectedChecksum) {
        throw new UpdateError(
          502,
          'The update package failed SHA-256 checksum verification.',
        );
      }

      this.setPhase('extracting', version, 'Extracting update files…');
      const tmpDir = join(this.updatesDir, 'tmp');
      mkdirSync(tmpDir, { recursive: true });
      stagingDir = join(
        tmpDir,
        `${version}-${Date.now()}-${process.pid}`,
      );
      extractReleaseZip(archive, version, stagingDir);

      this.setPhase(
        'installing_dependencies',
        version,
        'Installing production dependencies…',
      );
      const installDependencies =
        this.options.installDependencies ?? defaultInstallDependencies;
      await installDependencies(stagingDir);

      this.setPhase('backing_up', version, 'Backing up the database…');
      const backup =
        this.options.dbPath === ':memory:'
          ? null
          : await this.createBackup(version);
      backupFile = backup?.filename ?? null;
      if (backupFile) {
        this.status = { ...this.status, backupFile };
      }

      this.setPhase('activating', version, 'Preparing the update…');
      const versionsDir = join(this.updatesDir, 'versions');
      mkdirSync(versionsDir, { recursive: true });
      const activeDir = `versions/${version}`;
      const finalDir = join(versionsDir, version);
      if (existsSync(finalDir)) {
        rmSync(finalDir, { recursive: true, force: true });
      }
      renameSync(stagingDir, finalDir);
      stagingDir = null;

      const currentJsonPath = join(this.updatesDir, 'current.json');
      const previousCurrentJson = existsSync(currentJsonPath)
        ? readFileSync(currentJsonPath, 'utf8')
        : null;
      const serverRoot = resolve(import.meta.dirname, '..', '..', '..', '..');
      const payload: PendingRestartPayload = {
        version,
        activeDir,
        dataDir: this.options.dataDir,
        dbPath: this.options.dbPath,
        host: this.options.host,
        port: this.options.port,
        oldPid: process.pid,
        previousVersion: this.options.currentVersion,
        previousEntry: resolve(import.meta.dirname, '..', 'server.ts'),
        previousCwd: serverRoot,
        previousCurrentJson,
        backupPath: backup?.path ?? null,
        requestedAt: new Date().toISOString(),
      };
      pendingPath = join(this.updatesDir, 'pending.json');
      writeFileSync(
        pendingPath,
        `${JSON.stringify(payload, null, 2)}\n`,
        'utf8',
      );
      pendingWritten = true;

      this.status = {
        phase: 'restarting',
        version,
        message: 'Restarting SuperTools…',
        error: null,
        backupFile,
        updatedAt: new Date().toISOString(),
      };
      await this.restartApp(pendingPath, payload);
      scheduled = true;
    } catch (error) {
      if (stagingDir && existsSync(stagingDir)) {
        rmSync(stagingDir, { recursive: true, force: true });
      }
      if (pendingWritten && !scheduled && pendingPath) {
        rmSync(pendingPath, { force: true });
      }
      const message = error instanceof Error ? error.message : String(error);
      this.status = {
        phase: 'error',
        version,
        message: 'Update failed.',
        error: message,
        backupFile,
        updatedAt: new Date().toISOString(),
      };
      this.installing = false;
    }
  }
}

function fetchReleaseAsset(
  fetchImpl: typeof fetch,
  url: string,
  currentVersion: string,
): Promise<Response> {
  return fetchImpl(url, {
    headers: {
      Accept: 'application/octet-stream',
      'User-Agent': `SuperTools/${currentVersion}`,
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(120_000),
  });
}

function fetchChecksum(
  fetchImpl: typeof fetch,
  url: string,
  currentVersion: string,
): Promise<Response> {
  return fetchImpl(url, {
    headers: {
      Accept: 'text/plain',
      'User-Agent': `SuperTools/${currentVersion}`,
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(15_000),
  });
}

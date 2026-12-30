import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { unzipSync } from 'fflate';
import { UpdateError } from './github.ts';

export const MAX_RELEASE_BYTES = 200 * 1024 * 1024;
const MAX_EXTRACTED_BYTES = 400 * 1024 * 1024;
const MAX_EXTRACTED_FILES = 10_000;

const REQUIRED_RELEASE_FILES = [
  'package.json',
  'package-lock.json',
  'apps/server/package.json',
  'apps/server/src/server.ts',
  'apps/server/src/update/restart-helper.mjs',
  'apps/web/package.json',
  'apps/web/dist/index.html',
  'packages/shared/package.json',
  'packages/shared/src/index.ts',
];

function normalizedEntryName(name: string): string {
  return name.replace(/\\/g, '/');
}

function commonPrefix(names: string[]): string {
  const first = names.find((name) => normalizedEntryName(name).length > 0);
  if (!first) {
    return '';
  }
  const normalized = normalizedEntryName(first);
  const trimmed = normalized.replace(/\/+$/, '');
  const slashIndex = trimmed.indexOf('/');
  let candidate = '';
  if (slashIndex >= 0) {
    candidate = trimmed.slice(0, slashIndex);
  } else if (normalized.endsWith('/')) {
    candidate = trimmed;
  }
  if (!candidate) {
    return '';
  }
  const prefix = `${candidate}/`;
  if (
    names.every((name) => {
      const entry = normalizedEntryName(name);
      return (
        entry === candidate ||
        entry === prefix ||
        entry.startsWith(prefix)
      );
    })
  ) {
    return prefix;
  }
  return '';
}

function relativeEntryPath(name: string, prefix: string): string {
  const normalized = normalizedEntryName(name);
  return prefix && normalized.startsWith(prefix)
    ? normalized.slice(prefix.length)
    : normalized;
}

function validateRelativePath(relativePath: string): void {
  if (
    relativePath.length === 0 ||
    relativePath.startsWith('/') ||
    relativePath.includes('\u0000') ||
    /^[A-Za-z]:/.test(relativePath)
  ) {
    throw new UpdateError(
      502,
      'The update package contains an unsafe file path.',
    );
  }
  const segments = relativePath.split('/');
  if (
    segments.some(
      (segment) =>
        segment.length === 0 || segment === '.' || segment === '..',
    )
  ) {
    throw new UpdateError(
      502,
      'The update package contains an unsafe file path.',
    );
  }
}

function readPackageVersion(stagingDir: string, file: string): string | null {
  try {
    const parsed = JSON.parse(
      readFileSync(resolve(stagingDir, file), 'utf8'),
    ) as { version?: unknown };
    return typeof parsed.version === 'string' ? parsed.version : null;
  } catch {
    return null;
  }
}

export function extractReleaseZip(
  buffer: Buffer,
  expectedVersion: string,
  stagingDir: string,
): void {
  if (buffer.length === 0) {
    throw new UpdateError(502, 'The update package is empty.');
  }
  if (buffer.length > MAX_RELEASE_BYTES) {
    throw new UpdateError(502, 'The update package is too large.');
  }

  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(buffer));
  } catch {
    throw new UpdateError(
      502,
      'The update package is not a valid zip archive.',
    );
  }

  const names = Object.keys(files);
  if (names.length === 0) {
    throw new UpdateError(502, 'The update package is empty.');
  }
  if (names.length > MAX_EXTRACTED_FILES) {
    throw new UpdateError(
      502,
      'The update package contains too many files.',
    );
  }

  const prefix = commonPrefix(names);
  let totalBytes = 0;
  mkdirSync(stagingDir, { recursive: true });
  const stagingRoot = resolve(stagingDir);

  for (const name of names) {
    const relativePath = relativeEntryPath(name, prefix);
    if (relativePath.length === 0 || relativePath.endsWith('/')) {
      continue;
    }
    validateRelativePath(relativePath);

    const data = files[name];
    if (!data) {
      continue;
    }
    totalBytes += data.byteLength;
    if (totalBytes > MAX_EXTRACTED_BYTES) {
      throw new UpdateError(
        502,
        'The update package expands to an unsafe size.',
      );
    }

    const target = resolve(stagingRoot, relativePath);
    if (target !== stagingRoot && !target.startsWith(`${stagingRoot}${sep}`)) {
      throw new UpdateError(
        502,
        'The update package contains an unsafe file path.',
      );
    }
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, data);
  }

  for (const required of REQUIRED_RELEASE_FILES) {
    if (!existsSync(resolve(stagingRoot, required))) {
      throw new UpdateError(
        502,
        `The update package is incomplete (missing ${required}).`,
      );
    }
  }

  for (const packageFile of ['package.json', 'apps/server/package.json']) {
    const version = readPackageVersion(stagingRoot, packageFile);
    if (version !== expectedVersion) {
      throw new UpdateError(
        502,
        `The update package version does not match ${expectedVersion}.`,
      );
    }
  }
}

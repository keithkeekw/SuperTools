import type { UpdateReleaseInfo } from '@supertools/shared';
import { HTTP_BODY_LIMITS, readResponseTextLimited } from '../http.ts';

export const DEFAULT_GITHUB_REPO = 'keithkeekw/SuperTools';
export const DEFAULT_GITHUB_API_BASE_URL = 'https://api.github.com';

export class UpdateError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'UpdateError';
    this.status = status;
  }
}

export interface ResolvedRelease extends UpdateReleaseInfo {
  assetUrl: string | null;
  checksumUrl: string | null;
  checksumSha256: string | null;
}

interface GithubReleaseAsset {
  name?: unknown;
  size?: unknown;
  browser_download_url?: unknown;
  digest?: unknown;
}

interface GithubRelease {
  tag_name?: unknown;
  name?: unknown;
  body?: unknown;
  html_url?: unknown;
  published_at?: unknown;
  assets?: unknown;
}

export interface FetchLatestReleaseOptions {
  repo?: string;
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
  currentVersion: string;
}

interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

export function parseReleaseVersion(tag: string): string | null {
  const trimmed = tag.trim();
  const withoutPrefix = /^v/i.test(trimmed) ? trimmed.slice(1) : trimmed;
  const match =
    /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(
      withoutPrefix,
    );
  if (!match) {
    return null;
  }
  return withoutPrefix;
}

function parseVersionParts(version: string): ParsedVersion | null {
  const normalized = version.trim().replace(/^v/i, '');
  const match =
    /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(
      normalized,
    );
  if (!match) {
    return null;
  }
  const [, major, minor, patch, prerelease] = match;
  return {
    major: Number(major),
    minor: Number(minor),
    patch: Number(patch),
    prerelease: prerelease ? prerelease.split('.') : [],
  };
}

function comparePrerelease(left: string[], right: string[]): number {
  if (left.length === 0 && right.length === 0) {
    return 0;
  }
  if (left.length === 0) {
    return 1;
  }
  if (right.length === 0) {
    return -1;
  }
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const leftPart = left[index];
    const rightPart = right[index];
    if (leftPart === undefined) {
      return -1;
    }
    if (rightPart === undefined) {
      return 1;
    }
    const leftNumeric = /^\d+$/.test(leftPart);
    const rightNumeric = /^\d+$/.test(rightPart);
    if (leftNumeric && rightNumeric) {
      const difference = Number(leftPart) - Number(rightPart);
      if (difference !== 0) {
        return difference > 0 ? 1 : -1;
      }
      continue;
    }
    if (leftNumeric !== rightNumeric) {
      return leftNumeric ? -1 : 1;
    }
    if (leftPart !== rightPart) {
      return leftPart > rightPart ? 1 : -1;
    }
  }
  return 0;
}

export function compareVersions(left: string, right: string): number {
  const leftParts = parseVersionParts(left);
  const rightParts = parseVersionParts(right);
  if (!leftParts || !rightParts) {
    throw new UpdateError(500, 'Unable to compare invalid version numbers.');
  }
  for (const key of ['major', 'minor', 'patch'] as const) {
    const difference = leftParts[key] - rightParts[key];
    if (difference !== 0) {
      return difference > 0 ? 1 : -1;
    }
  }
  return comparePrerelease(leftParts.prerelease, rightParts.prerelease);
}

function isHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  try {
    const url = new URL(value);
    if (url.protocol === 'https:') {
      return true;
    }
    if (url.protocol !== 'http:') {
      return false;
    }
    return (
      url.hostname === 'localhost' ||
      url.hostname === '127.0.0.1' ||
      url.hostname === '::1' ||
      url.hostname === '[::1]'
    );
  } catch {
    return false;
  }
}

function parseAssets(value: unknown): GithubReleaseAsset[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(
    (asset): asset is GithubReleaseAsset =>
      typeof asset === 'object' && asset !== null,
  );
}

function publicRelease(resolved: ResolvedRelease): UpdateReleaseInfo {
  return {
    version: resolved.version,
    tag: resolved.tag,
    name: resolved.name,
    notes: resolved.notes,
    htmlUrl: resolved.htmlUrl,
    publishedAt: resolved.publishedAt,
    assetName: resolved.assetName,
    assetSize: resolved.assetSize,
  };
}

export { publicRelease };

export async function fetchLatestRelease({
  repo = DEFAULT_GITHUB_REPO,
  apiBaseUrl = DEFAULT_GITHUB_API_BASE_URL,
  fetchImpl = fetch,
  currentVersion,
}: FetchLatestReleaseOptions): Promise<ResolvedRelease | null> {
  const base = apiBaseUrl.replace(/\/+$/, '');
  const url = `${base}/repos/${repo}/releases/latest`;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `SuperTools/${currentVersion}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new UpdateError(
      502,
      `Unable to reach GitHub Releases: ${message}`,
    );
  }

  if (response.status === 404) {
    return null;
  }
  if (!response.ok) {
    let detail = '';
    try {
      const text =
        (await readResponseTextLimited(
          response,
          HTTP_BODY_LIMITS.updateJson,
        )) ?? '';
      const body = JSON.parse(text) as { message?: unknown };
      if (typeof body.message === 'string') {
        detail = body.message;
      }
    } catch {
      detail = '';
    }
    const reason =
      response.status === 403 || response.status === 429
        ? 'GitHub API rate limit reached. Try again later.'
        : `GitHub returned HTTP ${response.status}${detail ? `: ${detail}` : ''}.`;
    throw new UpdateError(502, `Unable to check GitHub Releases. ${reason}`);
  }

  let body: GithubRelease;
  try {
    const text = await readResponseTextLimited(
      response,
      HTTP_BODY_LIMITS.updateJson,
    );
    if (text === null) {
      throw new Error('Response too large');
    }
    body = JSON.parse(text) as GithubRelease;
  } catch {
    throw new UpdateError(
      502,
      'GitHub Releases returned an invalid response.',
    );
  }

  if (typeof body.tag_name !== 'string') {
    throw new UpdateError(
      502,
      'The latest GitHub release does not include a tag.',
    );
  }
  const version = parseReleaseVersion(body.tag_name);
  if (!version) {
    throw new UpdateError(
      502,
      `Latest GitHub release tag "${body.tag_name}" is not a valid version tag (expected vX.Y.Z).`,
    );
  }

  const assets = parseAssets(body.assets);
  const assetName = `supertools-${version}.zip`;
  const asset = assets.find((item) => item.name === assetName);
  const checksumAsset =
    assets.find((item) => item.name === `${assetName}.sha256`) ??
    assets.find((item) => item.name === 'SHA256SUMS');
  const assetUrl = isHttpUrl(asset?.browser_download_url)
    ? asset.browser_download_url
    : null;
  const checksumUrl = isHttpUrl(checksumAsset?.browser_download_url)
    ? checksumAsset.browser_download_url
    : null;
  const digestValue =
    typeof asset?.digest === 'string' ? asset.digest : null;
  const digestMatch = digestValue
    ? /^sha256:([a-fA-F0-9]{64})$/.exec(digestValue)
    : null;
  const assetSize =
    asset && typeof asset.size === 'number' && Number.isFinite(asset.size)
      ? asset.size
      : null;

  return {
    version,
    tag: body.tag_name,
    name:
      typeof body.name === 'string' && body.name.trim().length > 0
        ? body.name.trim()
        : body.tag_name,
    notes: typeof body.body === 'string' ? body.body : '',
    htmlUrl: isHttpUrl(body.html_url)
      ? body.html_url
      : `https://github.com/${repo}/releases`,
    publishedAt:
      typeof body.published_at === 'string' ? body.published_at : null,
    assetName: asset ? assetName : null,
    assetSize,
    assetUrl: asset ? assetUrl : null,
    checksumUrl: asset ? checksumUrl : null,
    checksumSha256:
      digestMatch && digestMatch[1]
        ? digestMatch[1].toLowerCase()
        : null,
  };
}

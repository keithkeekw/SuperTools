import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { HTTP_BODY_LIMITS, readResponseTextLimited } from '../http.ts';
import { AiError } from './settings.ts';
import type { StoredWebSearchSettings } from './web-search-settings.ts';

const REQUEST_TIMEOUT_MS = 20_000;
const MAX_FETCH_BYTES = 2 * 1024 * 1024;
const MAX_FETCH_TEXT_CHARS = 12_000;
const MAX_REDIRECTS = 4;

export interface WebSearchResult {
  title: string;
  url: string;
  content: string;
  score: number | null;
}

export interface WebFetchResult {
  url: string;
  title: string;
  contentType: string;
  text: string;
  truncated: boolean;
}

function sanitizeMessage(message: string, apiKey: string | null): string {
  let result = message;
  if (apiKey && apiKey.length > 0) {
    result = result.split(apiKey).join('[redacted]');
  }
  result = result.replace(/\s+/g, ' ').trim();
  if (result.length > 300) {
    result = `${result.slice(0, 300)}…`;
  }
  return result;
}

function isPrivateIPv4(address: string): boolean {
  const parts = address.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) {
    return true;
  }
  const [a, b] = parts as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 192 && b === 0 && parts[2] === 2) return true;
  if (a === 198 && b === 51 && parts[2] === 100) return true;
  if (a === 203 && b === 0 && parts[2] === 113) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIPv6(rawAddress: string): boolean {
  const address = rawAddress.replace(/^\[|\]$/g, '').toLowerCase();
  if (address === '::' || address === '::1') return true;
  if (address.startsWith('::ffff:')) {
    const mapped = address.slice('::ffff:'.length);
    if (isIP(mapped) === 4) {
      return isPrivateIPv4(mapped);
    }
  }
  const firstGroup = address.split(':')[0] ?? '';
  const first = Number.parseInt(firstGroup || '0', 16);
  if (!Number.isNaN(first)) {
    if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7
    if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10
    if ((first & 0xff00) === 0xff00) return true; // ff00::/8
  }
  return false;
}

function isPrivateAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return isPrivateIPv4(address);
  if (family === 6) return isPrivateIPv6(address);
  return true;
}

async function assertSafeHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AiError(400, 'Enter a valid http:// or https:// URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AiError(400, 'Only http:// and https:// URLs are allowed.');
  }
  if (parsed.username || parsed.password) {
    throw new AiError(400, 'URLs with embedded credentials are not allowed.');
  }
  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (
    hostname.length === 0 ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new AiError(400, 'URL points to a blocked private address.');
  }
  if (isIP(hostname) !== 0) {
    if (isPrivateAddress(hostname)) {
      throw new AiError(400, 'URL points to a blocked private address.');
    }
    return parsed;
  }
  let addresses: { address: string; family: number }[];
  try {
    addresses = await lookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new AiError(400, 'Unable to resolve the URL hostname.');
  }
  if (addresses.length === 0) {
    throw new AiError(400, 'Unable to resolve the URL hostname.');
  }
  for (const entry of addresses) {
    if (isPrivateAddress(entry.address)) {
      throw new AiError(400, 'URL points to a blocked private address.');
    }
  }
  return parsed;
}

export async function tavilySearch(
  settings: StoredWebSearchSettings,
  query: string,
  options: { maxResults?: number; signal?: AbortSignal } = {},
): Promise<{ query: string; results: WebSearchResult[] }> {
  const trimmed = query.trim();
  if (trimmed.length === 0) {
    throw new AiError(400, 'Search query is required.');
  }
  if (trimmed.length > 500) {
    throw new AiError(400, 'Search query must be 500 characters or fewer.');
  }
  if (!settings.apiKey) {
    throw new AiError(400, 'Tavily API key is not configured.');
  }
  const maxResults = Math.min(
    10,
    Math.max(1, Math.floor(options.maxResults ?? 5)),
  );
  const url = `${settings.baseUrl.replace(/\/+$/, '')}/search`;
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeout])
    : timeout;
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        api_key: settings.apiKey,
        query: trimmed,
        max_results: maxResults,
        search_depth: 'basic',
        include_answer: false,
        include_raw_content: false,
      }),
      signal,
    });
  } catch (error) {
    if (options.signal?.aborted) {
      throw new AiError(502, 'Web search was cancelled.');
    }
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new AiError(502, 'Web search timed out.');
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new AiError(
      502,
      `Unable to reach Tavily: ${sanitizeMessage(message, settings.apiKey)}`,
    );
  }
  let body: unknown = null;
  const text =
    (await readResponseTextLimited(
      response,
      HTTP_BODY_LIMITS.providerJson,
    )) ?? '';
  if (text.length > 0) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }
  if (!response.ok) {
    const record =
      typeof body === 'object' && body !== null
        ? (body as Record<string, unknown>)
        : null;
    const detail =
      (typeof record?.detail === 'string' && record.detail) ||
      (typeof record?.message === 'string' && record.message) ||
      response.statusText ||
      '';
    throw new AiError(
      502,
      `Tavily returned HTTP ${response.status}${
        detail ? `: ${sanitizeMessage(detail, settings.apiKey)}` : ''
      }`,
    );
  }
  const rawResults =
    typeof body === 'object' &&
    body !== null &&
    Array.isArray((body as { results?: unknown }).results)
      ? ((body as { results: unknown[] }).results)
      : [];
  const results: WebSearchResult[] = [];
  for (const raw of rawResults) {
    if (typeof raw !== 'object' || raw === null) continue;
    const item = raw as Record<string, unknown>;
    const urlValue = typeof item.url === 'string' ? item.url : '';
    const title =
      typeof item.title === 'string' && item.title.trim().length > 0
        ? item.title.trim()
        : urlValue;
    const content = typeof item.content === 'string' ? item.content.trim() : '';
    if (urlValue.length === 0) continue;
    results.push({
      title,
      url: urlValue,
      content,
      score: typeof item.score === 'number' ? item.score : null,
    });
  }
  return { query: trimmed, results };
}

export async function firecrawlSearch(
  settings: StoredWebSearchSettings,
  query: string,
  options: { maxResults?: number; signal?: AbortSignal } = {},
): Promise<{ query: string; results: WebSearchResult[] }> {
  const trimmed = query.trim();
  if (trimmed.length === 0) {
    throw new AiError(400, 'Search query is required.');
  }
  if (trimmed.length > 500) {
    throw new AiError(400, 'Search query must be 500 characters or fewer.');
  }
  if (!settings.apiKey) {
    throw new AiError(400, 'Firecrawl API key is not configured.');
  }
  const maxResults = Math.min(
    10,
    Math.max(1, Math.floor(options.maxResults ?? 5)),
  );
  const url = `${settings.baseUrl.replace(/\/+$/, '')}/v2/search`;
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeout])
    : timeout;
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${settings.apiKey}`,
      },
      body: JSON.stringify({
        query: trimmed,
        limit: maxResults,
        sources: ['web'],
      }),
      signal,
    });
  } catch (error) {
    if (options.signal?.aborted) {
      throw new AiError(502, 'Web search was cancelled.');
    }
    if (error instanceof Error && error.name === 'TimeoutError') {
      throw new AiError(502, 'Web search timed out.');
    }
    const message = error instanceof Error ? error.message : String(error);
    throw new AiError(
      502,
      `Unable to reach Firecrawl: ${sanitizeMessage(message, settings.apiKey)}`,
    );
  }
  let body: unknown = null;
  const text =
    (await readResponseTextLimited(
      response,
      HTTP_BODY_LIMITS.providerJson,
    )) ?? '';
  if (text.length > 0) {
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
  }
  if (!response.ok) {
    const record =
      typeof body === 'object' && body !== null
        ? (body as Record<string, unknown>)
        : null;
    const detail =
      (typeof record?.error === 'string' && record.error) ||
      (typeof record?.message === 'string' && record.message) ||
      response.statusText ||
      '';
    throw new AiError(
      502,
      `Firecrawl returned HTTP ${response.status}${
        detail ? `: ${sanitizeMessage(detail, settings.apiKey)}` : ''
      }`,
    );
  }
  const data =
    typeof body === 'object' &&
    body !== null &&
    typeof (body as { data?: unknown }).data === 'object' &&
    (body as { data?: unknown }).data !== null
      ? ((body as { data: Record<string, unknown> }).data)
      : null;
  const rawResults =
    data && Array.isArray(data.web) ? (data.web as unknown[]) : [];
  const results: WebSearchResult[] = [];
  for (const raw of rawResults) {
    if (typeof raw !== 'object' || raw === null) continue;
    const item = raw as Record<string, unknown>;
    const urlValue = typeof item.url === 'string' ? item.url : '';
    if (urlValue.length === 0) continue;
    const title =
      typeof item.title === 'string' && item.title.trim().length > 0
        ? item.title.trim()
        : urlValue;
    const contentCandidate =
      typeof item.description === 'string'
        ? item.description
        : typeof item.snippet === 'string'
          ? item.snippet
          : typeof item.content === 'string'
            ? item.content
            : '';
    results.push({
      title,
      url: urlValue,
      content: contentCandidate.trim(),
      score: typeof item.score === 'number' ? item.score : null,
    });
  }
  return { query: trimmed, results };
}

export async function webSearch(
  settings: StoredWebSearchSettings,
  query: string,
  options: { maxResults?: number; signal?: AbortSignal } = {},
): Promise<{ query: string; results: WebSearchResult[] }> {
  if (settings.provider === 'firecrawl') {
    return firecrawlSearch(settings, query, options);
  }
  return tavilySearch(settings, query, options);
}

export async function testWebSearchConnection(
  settings: StoredWebSearchSettings,
): Promise<{ provider: StoredWebSearchSettings['provider'] }> {
  await webSearch(settings, 'SuperTools', { maxResults: 1 });
  return { provider: settings.provider };
}

function decodeHtmlEntities(value: string): string {
  const named: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
  };
  return value
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
      if (entity.startsWith('#x') || entity.startsWith('#X')) {
        const code = Number.parseInt(entity.slice(2), 16);
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      if (entity.startsWith('#')) {
        const code = Number.parseInt(entity.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      return named[entity.toLowerCase()] ?? match;
    });
}

function htmlToText(html: string): { title: string; text: string } {
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch
    ? decodeHtmlEntities(titleMatch[1] ?? '').replace(/\s+/g, ' ').trim()
    : '';
  let body = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<head[\s\S]*?<\/head>/gi, ' ');
  body = body
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|li|h[1-6]|tr|blockquote|pre)>/gi, '\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, ' ');
  body = decodeHtmlEntities(body)
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { title, text: body };
}

export async function webFetchUrl(
  rawUrl: string,
  options: { signal?: AbortSignal } = {},
): Promise<WebFetchResult> {
  let currentUrl = await assertSafeHttpUrl(rawUrl.trim());
  let response: Response | null = null;
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const signal = options.signal
    ? AbortSignal.any([options.signal, timeout])
    : timeout;
  for (let redirect = 0; redirect <= MAX_REDIRECTS; redirect += 1) {
    try {
      response = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: {
          Accept:
            'text/html, text/plain;q=0.9, application/json;q=0.8, text/markdown;q=0.7',
          'User-Agent': 'SuperTools-Chat/1.0',
        },
        signal,
      });
    } catch (error) {
      if (options.signal?.aborted) {
        throw new AiError(502, 'Web fetch was cancelled.');
      }
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new AiError(502, 'Web fetch timed out.');
      }
      const message = error instanceof Error ? error.message : String(error);
      throw new AiError(502, `Unable to fetch URL: ${sanitizeMessage(message, null)}`);
    }
    if (
      response.status >= 300 &&
      response.status < 400 &&
      response.headers.get('location')
    ) {
      if (redirect === MAX_REDIRECTS) {
        throw new AiError(400, 'Too many redirects.');
      }
      const next = new URL(response.headers.get('location')!, currentUrl);
      currentUrl = await assertSafeHttpUrl(next.toString());
      await response.body?.cancel().catch(() => undefined);
      continue;
    }
    break;
  }
  if (!response) {
    throw new AiError(502, 'Unable to fetch URL.');
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new AiError(502, `URL returned HTTP ${response.status}.`);
  }
  const contentType = ((response.headers.get('content-type') ?? '').split(';')[0] ?? '')
    .trim()
    .toLowerCase();
  const allowed = [
    'text/html',
    'application/xhtml+xml',
    'text/plain',
    'text/markdown',
    'text/csv',
    'application/json',
    'application/xml',
    'text/xml',
  ];
  if (contentType && !allowed.includes(contentType)) {
    await response.body?.cancel().catch(() => undefined);
    throw new AiError(
      400,
      `Unsupported content type for web fetch: ${contentType}.`,
    );
  }
  const contentLength = Number(response.headers.get('content-length') ?? '0');
  if (Number.isFinite(contentLength) && contentLength > MAX_FETCH_BYTES) {
    await response.body?.cancel().catch(() => undefined);
    throw new AiError(400, 'Web page is too large to fetch.');
  }
  const reader = response.body?.getReader();
  let bytes = Buffer.alloc(0);
  let truncated = false;
  if (reader) {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        if (bytes.length + value.length > MAX_FETCH_BYTES) {
          const remaining = MAX_FETCH_BYTES - bytes.length;
          if (remaining > 0) {
            bytes = Buffer.concat([bytes, Buffer.from(value).subarray(0, remaining)]);
          }
          truncated = true;
          await reader.cancel().catch(() => undefined);
          break;
        }
        bytes = Buffer.concat([bytes, Buffer.from(value)]);
      }
    } catch (error) {
      if (options.signal?.aborted) {
        throw new AiError(502, 'Web fetch was cancelled.');
      }
      throw new AiError(502, 'Unable to read the fetched page.');
    }
  }
  const rawText = bytes.toString('utf8');
  const isHtml =
    contentType === 'text/html' || contentType === 'application/xhtml+xml';
  const parsed = isHtml
    ? htmlToText(rawText)
    : { title: '', text: rawText.trim() };
  let text = parsed.text;
  if (text.length > MAX_FETCH_TEXT_CHARS) {
    text = `${text.slice(0, MAX_FETCH_TEXT_CHARS)}…`;
    truncated = true;
  }
  return {
    url: currentUrl.toString(),
    title: parsed.title || currentUrl.hostname,
    contentType: contentType || 'text/plain',
    text,
    truncated,
  };
}

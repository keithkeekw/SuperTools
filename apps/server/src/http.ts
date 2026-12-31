const MAX_PROVIDER_JSON_BYTES = 4 * 1024 * 1024;
const MAX_PROVIDER_ERROR_BYTES = 128 * 1024;
const MAX_CHAT_JSON_BYTES = 8 * 1024 * 1024;
const MAX_UPDATE_JSON_BYTES = 1024 * 1024;
const MAX_CHECKSUM_BYTES = 64 * 1024;

export const HTTP_BODY_LIMITS = {
  providerJson: MAX_PROVIDER_JSON_BYTES,
  providerError: MAX_PROVIDER_ERROR_BYTES,
  chatJson: MAX_CHAT_JSON_BYTES,
  updateJson: MAX_UPDATE_JSON_BYTES,
  checksum: MAX_CHECKSUM_BYTES,
} as const;

export async function readResponseBytesLimited(
  response: Response,
  maxBytes: number,
): Promise<Buffer | null> {
  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }
  }

  if (!response.body) {
    try {
      const buffer = Buffer.from(await response.arrayBuffer());
      return buffer.length > maxBytes ? null : buffer;
    } catch {
      return null;
    }
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value) {
        continue;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
  } catch {
    await reader.cancel().catch(() => undefined);
    return null;
  }

  const output = Buffer.allocUnsafe(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

export async function readResponseTextLimited(
  response: Response,
  maxBytes: number,
): Promise<string | null> {
  const bytes = await readResponseBytesLimited(response, maxBytes);
  return bytes === null ? null : bytes.toString('utf8');
}

import { describe, expect, it } from 'vitest';
import {
  readResponseBytesLimited,
  readResponseTextLimited,
} from '../src/http.ts';

describe('bounded response readers', () => {
  it('reads bodies at or below the byte limit', async () => {
    const response = new Response('hello world', { status: 200 });
    expect(await readResponseTextLimited(response, 11)).toBe('hello world');

    const binary = new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 });
    const bytes = await readResponseBytesLimited(binary, 4);
    expect(bytes && Buffer.from(bytes)).toEqual(Buffer.from([1, 2, 3, 4]));
  });

  it('rejects bodies larger than the content-length limit', async () => {
    const response = new Response('hello world', {
      status: 200,
      headers: { 'content-length': '11' },
    });
    expect(await readResponseTextLimited(response, 5)).toBeNull();
  });

  it('stops reading streamed bodies once they exceed the limit', async () => {
    let pulled = 0;
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array([1, 2, 3, 4]));
      },
      cancel() {
        cancelled = true;
      },
    });
    const response = new Response(stream, { status: 200 });
    expect(await readResponseBytesLimited(response, 8)).toBeNull();
    expect(cancelled).toBe(true);
    expect(pulled).toBeLessThan(5);
  });

  it('returns null for a response with a null body', async () => {
    const response = new Response(null, { status: 204 });
    expect(await readResponseBytesLimited(response, 10)).toEqual(
      Buffer.alloc(0),
    );
  });
});

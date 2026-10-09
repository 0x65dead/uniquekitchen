import { describe, expect, it } from 'vitest';

import {
  InvalidContentLengthError,
  RequestBodyTooLargeError,
  readBodyAtMost,
} from '@/server/request-body';

describe('readBodyAtMost', () => {
  it('rejects a declared body over the limit before consuming it', async () => {
    const request = new Request('https://shop.test/upload', {
      method: 'POST',
      headers: { 'content-length': '100', 'content-type': 'application/octet-stream' },
      body: 'small',
    });

    await expect(readBodyAtMost(request, 10)).rejects.toBeInstanceOf(RequestBodyTooLargeError);
  });

  it('rejects invalid Content-Length values', async () => {
    const request = new Request('https://shop.test/upload', {
      method: 'POST',
      headers: { 'content-length': '10x', 'content-type': 'application/octet-stream' },
      body: 'small',
    });

    await expect(readBodyAtMost(request, 100)).rejects.toBeInstanceOf(InvalidContentLengthError);
  });

  it('counts streamed bytes even when Content-Length is absent', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(4));
        controller.enqueue(new Uint8Array(4));
        controller.close();
      },
    });
    const init = {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: stream,
      duplex: 'half',
    } as RequestInit & { duplex: 'half' };
    const request = new Request('https://shop.test/upload', init);

    await expect(readBodyAtMost(request, 7)).rejects.toBeInstanceOf(RequestBodyTooLargeError);
  });

  it('returns the exact bytes when a body fits within the limit', async () => {
    const request = new Request('https://shop.test/upload', {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: new Uint8Array([1, 2, 3, 4]),
    });

    expect(Array.from(await readBodyAtMost(request, 4))).toEqual([1, 2, 3, 4]);
  });
});

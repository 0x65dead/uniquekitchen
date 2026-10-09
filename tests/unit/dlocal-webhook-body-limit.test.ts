import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/server/payments', () => ({
  handleNotification: vi.fn(),
}));
vi.mock('@/server/email-drain', () => ({
  drainEmailsAfterResponse: vi.fn(),
}));

const { POST } = await import('@/app/api/webhooks/dlocal/route');
const { handleNotification } = await import('@/server/payments');
const { drainEmailsAfterResponse } = await import('@/server/email-drain');

const MAX_BYTES = 1024 * 1024;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(handleNotification).mockResolvedValue({
    ok: false,
    status: 401,
    note: 'Signature verification failed.',
  });
});

describe('dLocal webhook request-body ceiling', () => {
  it('rejects a declared body above one MiB before signature verification', async () => {
    const request = new Request('https://shop.test/api/webhooks/dlocal', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': String(MAX_BYTES + 1),
      },
      body: '{}',
    });

    const response = await POST(request);

    expect(response.status).toBe(413);
    expect(handleNotification).not.toHaveBeenCalled();
    expect(drainEmailsAfterResponse).not.toHaveBeenCalled();
  });

  it('enforces the byte ceiling when Content-Length is absent', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(MAX_BYTES));
        controller.enqueue(new Uint8Array(1));
        controller.close();
      },
    });
    const request = new Request('https://shop.test/api/webhooks/dlocal', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: stream,
      duplex: 'half',
    } as RequestInit & { duplex: 'half' });

    const response = await POST(request);

    expect(response.status).toBe(413);
    expect(handleNotification).not.toHaveBeenCalled();
  });

  it('passes the bounded original JSON text to signature verification unchanged', async () => {
    const body = '{ "id": "payment-123", "amount": 168000.00 }';
    const request = new Request('https://shop.test/api/webhooks/dlocal', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'V2-HMAC-SHA256, Signature: invalid',
        'x-date': '2026-10-09T07:00:00.000Z',
      },
      body,
    });

    const response = await POST(request);

    expect(response.status).toBe(401);
    expect(handleNotification).toHaveBeenCalledWith({
      rawBody: body,
      authorization: 'V2-HMAC-SHA256, Signature: invalid',
      date: '2026-10-09T07:00:00.000Z',
    });
    expect(drainEmailsAfterResponse).not.toHaveBeenCalled();
  });
});

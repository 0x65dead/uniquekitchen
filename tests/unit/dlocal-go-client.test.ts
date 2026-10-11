/**
 * The dLocal Go HTTP layer: authentication, retry policy and error typing.
 *
 * `fetch` is mocked, so nothing here touches the network or needs credentials
 * beyond the fake pair set in `beforeEach`. What is asserted is the set of
 * things that are expensive to get wrong and invisible when they are:
 *
 *  - the exact `Authorization` header, which is the whole authentication scheme;
 *  - that a creation POST is **never** retried, because a retry is how a
 *    customer gets charged twice;
 *  - that "the provider refused" and "the provider did not answer" arrive as
 *    different types, because the expiry sweep treats them differently;
 *  - that provider error codes observed in sandbox map to the right meaning.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  DLOCAL_GO_AMOUNT_TOO_LOW,
  DlocalGoApiError,
  DlocalGoNotConfiguredError,
  DlocalGoTransportError,
  dlocalGoAuthorizationHeader,
  dlocalGoAvailable,
  dlocalGoCall,
} from '@/server/dlocal/go-client';

const originalEnv = { ...process.env };
const API_KEY = 'zztest-go-api-key';
const SECRET = 'zztest-go-secret-key';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

beforeEach(() => {
  process.env.DLOCAL_GO_API_KEY = API_KEY;
  process.env.DLOCAL_GO_SECRET_KEY = SECRET;
  process.env.DLOCAL_GO_ENVIRONMENT = 'sandbox';
  delete process.env.PAYMENT_PROVIDER;
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key];
  }
  Object.assign(process.env, originalEnv);
});

describe('dlocalGoAuthorizationHeader', () => {
  it('is Bearer with the key and secret joined by a colon', () => {
    // Not a guess and not interchangeable: a swapped pair authenticates as
    // nothing and returns 403 code 3001.
    expect(dlocalGoAuthorizationHeader('KEY', 'SECRET')).toBe('Bearer KEY:SECRET');
  });
});

describe('dlocalGoCall', () => {
  it('refuses to call without credentials', async () => {
    delete process.env.DLOCAL_GO_API_KEY;
    delete process.env.DLOCAL_GO_SECRET_KEY;
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(dlocalGoCall({ method: 'GET', path: '/v1/payments/DP-1' })).rejects.toThrow(
      DlocalGoNotConfiguredError,
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(dlocalGoAvailable()).toBe(false);
  });

  it('sends the documented header set to the sandbox host', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { id: 'DP-1' }));
    vi.stubGlobal('fetch', fetchMock);

    await dlocalGoCall({ method: 'POST', path: '/v1/payments', body: { amount: 2000 } });

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api-sbx.dlocalgo.com/v1/payments');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe(
      `Bearer ${API_KEY}:${SECRET}`,
    );
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    expect(init.body).toBe('{"amount":2000}');
    // A payments API must not be followed through a redirect with a credential
    // attached, and must never be served from a cache.
    expect(init.redirect).toBe('error');
    expect(init.cache).toBe('no-store');
  });

  it('calls the production host when configured for production', async () => {
    process.env.DLOCAL_GO_ENVIRONMENT = 'production';
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse(200, { id: 'DP-1' }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await dlocalGoCall({ method: 'GET', path: '/v1/payments/DP-1' });

    expect(fetchMock.mock.calls[0]?.[0]).toBe('https://api.dlocalgo.com/v1/payments/DP-1');
    expect(result.environment).toBe('production');
  });

  it('never retries a non-retryable request after a transport failure', async () => {
    // The rule this file exists for. A timeout on POST /v1/payments does not
    // mean no payment was created; it means we do not know.
    const fetchMock = vi.fn().mockRejectedValue(new Error('socket hang up'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      dlocalGoCall({ method: 'POST', path: '/v1/payments', body: {} }),
    ).rejects.toThrow(DlocalGoTransportError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries a read, and succeeds on a later attempt', async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error('ETIMEDOUT'))
      .mockResolvedValue(jsonResponse(200, { id: 'DP-1' }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await dlocalGoCall<{ id: string }>({
      method: 'GET',
      path: '/v1/payments/DP-1',
      retryable: true,
    });

    expect(result.data.id).toBe('DP-1');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('gives up on a read after three attempts and reports how many', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('ECONNRESET'));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      dlocalGoCall({ method: 'GET', path: '/v1/payments/DP-1', retryable: true }),
    ).rejects.toMatchObject({ name: 'DlocalGoTransportError', attempts: 3 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('retries a read on 429 and 5xx but not on 4xx', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse(503, { code: 9000, message: 'Service Unavailable.' }))
      .mockResolvedValue(jsonResponse(200, { id: 'DP-1' }));
    vi.stubGlobal('fetch', fetchMock);

    await dlocalGoCall({ method: 'GET', path: '/v1/payments/DP-1', retryable: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const refusing = vi.fn().mockResolvedValue(jsonResponse(400, { code: 5016, message: 'Amount to low.' }));
    vi.stubGlobal('fetch', refusing);
    await expect(
      dlocalGoCall({ method: 'GET', path: '/v1/payments/DP-1', retryable: true }),
    ).rejects.toThrow(DlocalGoApiError);
    expect(refusing).toHaveBeenCalledTimes(1);
  });

  it('classifies the sandbox error codes it was built against', async () => {
    const cases = [
      { status: 403, body: { code: 3001, message: 'Invalid Credentials.' }, check: (e: DlocalGoApiError) => e.isAuthFailure },
      { status: 404, body: { code: 4000, message: 'Payment not found.' }, check: (e: DlocalGoApiError) => e.isNotFound },
      { status: 400, body: { code: 5009, message: 'Order id is duplicated.' }, check: (e: DlocalGoApiError) => e.isDuplicateOrderId },
    ];

    for (const { status, body, check } of cases) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(status, body)));
      const error = await dlocalGoCall({ method: 'POST', path: '/v1/payments', body: {} }).catch(
        (e: unknown) => e,
      );
      expect(error).toBeInstanceOf(DlocalGoApiError);
      expect(check(error as DlocalGoApiError)).toBe(true);
      expect((error as DlocalGoApiError).code).toBe(body.code);
      // The provider's own words reach the operator; they describe the request,
      // never the customer.
      expect((error as Error).message).toContain(body.message);
    }
  });

  it('keeps the amount-too-low code recognisable', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse(400, { code: DLOCAL_GO_AMOUNT_TOO_LOW, message: 'Amount to low.' })),
    );
    const error = await dlocalGoCall({ method: 'POST', path: '/v1/payments', body: {} }).catch(
      (e: unknown) => e,
    );
    expect((error as DlocalGoApiError).code).toBe(5016);
    expect((error as DlocalGoApiError).isDuplicateOrderId).toBe(false);
  });

  it('treats a non-JSON 200 as a provider error rather than as data', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>maintenance</html>', { status: 200 })));
    await expect(dlocalGoCall({ method: 'GET', path: '/v1/payments/DP-1' })).rejects.toThrow(
      DlocalGoApiError,
    );
  });

  it('does not put the request body in the error', async () => {
    // A create body carries the payer's name, email and NIN.
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(400, { code: 5000, message: 'Invalid request.' })));
    const error = await dlocalGoCall({
      method: 'POST',
      path: '/v1/payments',
      body: { payer: { document: '12345678901', email: 'buyer@example.ng' } },
    }).catch((e: unknown) => e);

    expect((error as Error).message).not.toContain('12345678901');
    expect((error as Error).message).not.toContain('buyer@example.ng');
  });

  it('does not put credentials in the error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse(403, { code: 3001, message: 'Invalid Credentials.' })));
    const error = await dlocalGoCall({ method: 'GET', path: '/v1/me' }).catch((e: unknown) => e);
    expect((error as Error).message).not.toContain(SECRET);
    expect((error as Error).message).not.toContain(API_KEY);
  });
});

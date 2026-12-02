import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/config')>()),
  isProduction: vi.fn(() => false),
}));
vi.mock('@/server/phone-otp', () => ({
  requestLoginCode: vi.fn(),
  verifyLoginCode: vi.fn(),
}));

const { requestLoginCode, verifyLoginCode } = await import('@/server/phone-otp');
const requestCodeRoute = await import('@/app/api/mobile/v1/auth/phone/request-code/route');
const verifyRoute = await import('@/app/api/mobile/v1/auth/phone/verify/route');

const PHONE = '+2348031234567';

function post(path: string, body: unknown): Request {
  return new Request(`https://shop.test${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('POST /api/mobile/v1/auth/phone/request-code', () => {
  it('answers identically for a known and an unknown number (no enumeration)', async () => {
    // The handler cannot distinguish the two cases — requestLoginCode does
    // not report account existence — so both calls return the same body.
    vi.mocked(requestLoginCode).mockResolvedValue({
      ok: true,
      delivery: 'sent',
      expiresAt: new Date(Date.now() + 600_000),
    });

    const known = await requestCodeRoute.POST(
      post('/api/mobile/v1/auth/phone/request-code', { phone: '0803 123 4567', channel: 'sms' }),
    );
    const unknown = await requestCodeRoute.POST(
      post('/api/mobile/v1/auth/phone/request-code', { phone: '0905 555 5555', channel: 'sms' }),
    );

    expect(known.status).toBe(200);
    expect(unknown.status).toBe(200);
    expect(await unknown.json()).toEqual(await known.json());
    expect(vi.mocked(requestLoginCode).mock.calls[0]![0]).toEqual({
      phone: PHONE,
      channel: 'sms',
    });
  });

  it('rejects a malformed number before any code is requested', async () => {
    const response = await requestCodeRoute.POST(
      post('/api/mobile/v1/auth/phone/request-code', { phone: '12345' }),
    );
    expect(response.status).toBe(400);
    expect(requestLoginCode).not.toHaveBeenCalled();
  });

  it('surfaces rate limiting as 429', async () => {
    vi.mocked(requestLoginCode).mockResolvedValue({
      ok: false,
      reason: 'rate-limited',
      message: 'Too many attempts. Wait fifteen minutes and try again.',
    });
    const response = await requestCodeRoute.POST(
      post('/api/mobile/v1/auth/phone/request-code', { phone: '08031234567' }),
    );
    expect(response.status).toBe(429);
    expect((await response.json()).error.code).toBe('RATE_LIMITED');
  });
});

describe('POST /api/mobile/v1/auth/phone/verify', () => {
  it('returns the sign-in shape on success', async () => {
    const expiresAt = new Date('2027-01-01T00:00:00.000Z');
    vi.mocked(verifyLoginCode).mockResolvedValue({
      ok: true,
      expiresAt,
      user: {
        id: 'user-1',
        email: 'phone-2348031234567@phone-login.uniquekitchen.invalid',
        fullName: 'Unique Kitchen customer',
        phone: PHONE,
        role: 'CUSTOMER',
        emailVerifiedAt: null,
      },
    });

    const response = await verifyRoute.POST(
      post('/api/mobile/v1/auth/phone/verify', { phone: '08031234567', code: '123456' }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      user: {
        id: 'user-1',
        email: 'phone-2348031234567@phone-login.uniquekitchen.invalid',
        fullName: 'Unique Kitchen customer',
        phone: PHONE,
        emailVerified: false,
      },
      expiresAt: expiresAt.toISOString(),
    });
    expect(verifyLoginCode).toHaveBeenCalledWith({ phone: PHONE, code: '123456', secure: false });
  });

  it('returns one generic 401 for a bad code', async () => {
    vi.mocked(verifyLoginCode).mockResolvedValue({
      ok: false,
      reason: 'invalid',
      message: 'That code is not valid. Request a new code and try again.',
    });

    const response = await verifyRoute.POST(
      post('/api/mobile/v1/auth/phone/verify', { phone: '08031234567', code: '000000' }),
    );

    expect(response.status).toBe(401);
    expect((await response.json()).error).toEqual({
      code: 'UNAUTHENTICATED',
      message: 'That code is not valid. Request a new code and try again.',
    });
  });

  it('rejects a malformed code before verification', async () => {
    const response = await verifyRoute.POST(
      post('/api/mobile/v1/auth/phone/verify', { phone: '08031234567', code: '123' }),
    );
    expect(response.status).toBe(400);
    expect(verifyLoginCode).not.toHaveBeenCalled();
  });
});

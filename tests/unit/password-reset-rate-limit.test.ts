import { beforeEach, describe, expect, it, vi } from 'vitest';

import { IDLE_ACTION_STATE } from '@/lib/action-state';

vi.mock('@/lib/config', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/config')>()),
  appConfig: vi.fn(() => ({ url: 'https://shop.test' })),
  brandConfig: vi.fn(() => ({ name: 'Unique Kitchen' })),
}));
vi.mock('@/server/session', () => ({
  clientContext: vi.fn(),
}));
vi.mock('@/server/rate-limit', () => ({
  hitRateLimit: vi.fn(),
}));
vi.mock('@/server/account', () => ({
  registerCustomer: vi.fn(),
  createPasswordReset: vi.fn(),
  consumePasswordReset: vi.fn(),
  verifyEmailToken: vi.fn(),
}));
vi.mock('@/lib/db', () => ({
  query: vi.fn(),
}));

const { requestResetAction } = await import('@/app/_actions/account');
const { clientContext } = await import('@/server/session');
const { hitRateLimit } = await import('@/server/rate-limit');
const { createPasswordReset } = await import('@/server/account');

const GENERIC_MESSAGE = 'If an account exists, a password reset email will be sent shortly.';
const IP = '203.0.113.25';
const EMAIL = 'customer@example.com';

function form(email = 'Customer@Example.com'): FormData {
  const data = new FormData();
  data.set('email', email);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(clientContext).mockResolvedValue({ ipAddress: IP, userAgent: 'unit-test' });
  vi.mocked(hitRateLimit).mockResolvedValue({ allowed: true, count: 1, remaining: 4 });
  vi.mocked(createPasswordReset).mockResolvedValue({ ok: true, token: null });
});

describe('password reset rate limits', () => {
  it('uses separate per-IP and per-email buckets', async () => {
    await requestResetAction(IDLE_ACTION_STATE, form());

    expect(hitRateLimit).toHaveBeenCalledTimes(2);
    expect(hitRateLimit).toHaveBeenNthCalledWith(1, 'password-reset-ip', IP, {
      limit: 20,
      windowSeconds: 3600,
    });
    expect(hitRateLimit).toHaveBeenNthCalledWith(2, 'password-reset-email', EMAIL, {
      limit: 5,
      windowSeconds: 3600,
    });
    expect(createPasswordReset).toHaveBeenCalledWith(EMAIL);
  });

  it('does not create reset tokens when the IP-wide limit is exceeded', async () => {
    vi.mocked(hitRateLimit)
      .mockResolvedValueOnce({ allowed: false, count: 21, remaining: 0 })
      .mockResolvedValueOnce({ allowed: true, count: 1, remaining: 4 });

    const result = await requestResetAction(IDLE_ACTION_STATE, form());

    expect(result.ok).toBe(true);
    expect(result.message).toBe(GENERIC_MESSAGE);
    expect(createPasswordReset).not.toHaveBeenCalled();
  });

  it('does not create reset tokens when the email-wide limit is exceeded', async () => {
    vi.mocked(hitRateLimit)
      .mockResolvedValueOnce({ allowed: true, count: 1, remaining: 19 })
      .mockResolvedValueOnce({ allowed: false, count: 6, remaining: 0 });

    const result = await requestResetAction(IDLE_ACTION_STATE, form());

    expect(result.ok).toBe(true);
    expect(result.message).toBe(GENERIC_MESSAGE);
    expect(createPasswordReset).not.toHaveBeenCalled();
  });

  it('keeps a generic response regardless of whether a request is throttled', async () => {
    const allowed = await requestResetAction(IDLE_ACTION_STATE, form());

    vi.mocked(hitRateLimit)
      .mockResolvedValueOnce({ allowed: false, count: 21, remaining: 0 })
      .mockResolvedValueOnce({ allowed: true, count: 1, remaining: 4 });
    const throttled = await requestResetAction(IDLE_ACTION_STATE, form());

    expect(allowed.message).toBe(GENERIC_MESSAGE);
    expect(throttled.message).toBe(allowed.message);
  });
});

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

const { resetPasswordAction } = await import('@/app/_actions/account');
const { clientContext } = await import('@/server/session');
const { hitRateLimit } = await import('@/server/rate-limit');
const { consumePasswordReset } = await import('@/server/account');

const IP = '203.0.113.25';
const TOKEN = 'valid-reset-token-1234567890';
const PASSWORD = 'a new secure password';

function form(): FormData {
  const data = new FormData();
  data.set('token', TOKEN);
  data.set('password', PASSWORD);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(clientContext).mockResolvedValue({ ipAddress: IP, userAgent: 'unit-test' });
  vi.mocked(hitRateLimit).mockResolvedValue({ allowed: true, count: 1, remaining: 19 });
  vi.mocked(consumePasswordReset).mockResolvedValue(true);
});

describe('password reset submission throttling', () => {
  it('limits token submissions independently by source IP', async () => {
    const result = await resetPasswordAction(IDLE_ACTION_STATE, form());

    expect(hitRateLimit).toHaveBeenCalledWith('password-reset-attempt-ip', IP, {
      limit: 20,
      windowSeconds: 3600,
    });
    expect(consumePasswordReset).toHaveBeenCalledWith(TOKEN, PASSWORD);
    expect(result.ok).toBe(true);
  });

  it('stops reset token processing after the source IP limit is exceeded', async () => {
    vi.mocked(hitRateLimit).mockResolvedValue({
      allowed: false,
      count: 21,
      remaining: 0,
    });

    const result = await resetPasswordAction(IDLE_ACTION_STATE, form());

    expect(result.ok).toBe(false);
    expect(result.message).toContain('Too many reset attempts');
    expect(consumePasswordReset).not.toHaveBeenCalled();
  });
});

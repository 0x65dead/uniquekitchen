import { beforeEach, describe, expect, it, vi } from 'vitest';

import { IDLE_ACTION_STATE } from '@/lib/action-state';
import type { SessionUser } from '@/server/session';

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

const { registerAction } = await import('@/app/_actions/account');
const { clientContext } = await import('@/server/session');
const { hitRateLimit } = await import('@/server/rate-limit');
const { registerCustomer } = await import('@/server/account');

const GENERIC_MESSAGE =
  'If an account can be created with this email, verification instructions will be sent shortly.';
const USER: SessionUser = {
  id: 'user-id',
  email: 'customer@example.com',
  fullName: 'Test Customer',
  phone: null,
  role: 'CUSTOMER',
  emailVerifiedAt: null,
};

function form(): FormData {
  const data = new FormData();
  data.set('fullName', 'Test Customer');
  data.set('email', 'Customer@Example.com');
  data.set('phone', '');
  data.set('password', 'a long test password');
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(clientContext).mockResolvedValue({ ipAddress: '203.0.113.25', userAgent: 'unit-test' });
  vi.mocked(hitRateLimit).mockResolvedValue({ allowed: true, count: 1, remaining: 9 });
  vi.mocked(registerCustomer).mockResolvedValue({
    ok: true,
    user: USER,
    verificationToken: 'verification-token-1234567890',
  });
});

describe('registration does not disclose whether an email exists', () => {
  it('returns a generic confirmation after creating a new account', async () => {
    const result = await registerAction(IDLE_ACTION_STATE, form());

    expect(result.ok).toBe(true);
    expect(result.message).toBe(GENERIC_MESSAGE);
    expect(registerCustomer).toHaveBeenCalledWith(expect.objectContaining({
      email: 'customer@example.com',
      fullName: 'Test Customer',
    }));
  });

  it('returns the same public confirmation for an existing address', async () => {
    vi.mocked(registerCustomer).mockResolvedValue({
      ok: false,
      message: 'An account with that email already exists.',
    });

    const result = await registerAction(IDLE_ACTION_STATE, form());

    expect(result.ok).toBe(true);
    expect(result.message).toBe(GENERIC_MESSAGE);
  });

  it('keeps the throttling boundary intact before registration work', async () => {
    vi.mocked(hitRateLimit).mockResolvedValue({ allowed: false, count: 11, remaining: 0 });

    const result = await registerAction(IDLE_ACTION_STATE, form());

    expect(result.ok).toBe(false);
    expect(registerCustomer).not.toHaveBeenCalled();
  });
});

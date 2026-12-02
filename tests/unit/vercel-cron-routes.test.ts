import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/config', () => ({
  tasksConfig: vi.fn(),
}));
vi.mock('@/server/health', () => ({
  isDatabaseConfigured: vi.fn(),
}));
vi.mock('@/server/payments', () => ({
  expireStalePayments: vi.fn(),
}));
vi.mock('@/server/cart', () => ({
  pruneExpiredCarts: vi.fn(),
}));
vi.mock('@/server/rate-limit', () => ({
  pruneExpiredRateLimits: vi.fn(),
}));
vi.mock('@/server/account', () => ({
  pruneExpiredAuthTokens: vi.fn(),
}));
vi.mock('@/server/session', () => ({
  pruneExpiredSessions: vi.fn(),
}));
vi.mock('@/server/mobile-auth', () => ({
  pruneExpiredHandoffs: vi.fn(),
}));
vi.mock('@/server/phone-otp', () => ({
  pruneExpiredLoginCodes: vi.fn(),
}));
vi.mock('@/server/refunds', () => ({
  reconcilePendingRefunds: vi.fn(),
}));
vi.mock('@/server/notifications', () => ({
  deliverPending: vi.fn(),
}));

const { tasksConfig } = await import('@/lib/config');
const { isDatabaseConfigured } = await import('@/server/health');
const { expireStalePayments } = await import('@/server/payments');
const { pruneExpiredCarts } = await import('@/server/cart');
const { pruneExpiredRateLimits } = await import('@/server/rate-limit');
const { pruneExpiredAuthTokens } = await import('@/server/account');
const { pruneExpiredSessions } = await import('@/server/session');
const { pruneExpiredHandoffs } = await import('@/server/mobile-auth');
const { pruneExpiredLoginCodes } = await import('@/server/phone-otp');
const { reconcilePendingRefunds } = await import('@/server/refunds');
const { deliverPending } = await import('@/server/notifications');

const expiry = await import('@/app/api/tasks/expire-orders/route');
const refunds = await import('@/app/api/tasks/reconcile-refunds/route');
const email = await import('@/app/api/tasks/send-emails/route');

const SECRET = 'unit-test-cron-secret-'.padEnd(40, 'x');

function cronRequest(authorization?: string): Request {
  return new Request('https://shop.test/api/tasks/test', {
    method: 'GET',
    headers: authorization ? { authorization } : {},
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(tasksConfig).mockReturnValue({ secret: SECRET, secretTooShort: false });
  vi.mocked(isDatabaseConfigured).mockReturnValue(true);
  vi.mocked(expireStalePayments).mockResolvedValue({
    scanned: 2, expired: 1, rescued: 0, skipped: 1, failed: 0,
  });
  vi.mocked(pruneExpiredCarts).mockResolvedValue(0);
  vi.mocked(pruneExpiredRateLimits).mockResolvedValue(12);
  vi.mocked(pruneExpiredAuthTokens).mockResolvedValue(3);
  vi.mocked(pruneExpiredSessions).mockResolvedValue(4);
  vi.mocked(pruneExpiredHandoffs).mockResolvedValue(0);
  vi.mocked(pruneExpiredLoginCodes).mockResolvedValue(0);
  vi.mocked(reconcilePendingRefunds).mockResolvedValue({
    checked: 1, settled: 1, stillPending: 0, unresolved: 0,
  });
  vi.mocked(deliverPending).mockResolvedValue({
    configured: true, claimed: 1, sent: 1, failed: 0, abandoned: 0,
  });
});

describe('Vercel Cron route method and authorization', () => {
  it('returns a closed response when CRON_SECRET is not configured', async () => {
    vi.mocked(tasksConfig).mockReturnValue({ secret: null, secretTooShort: false });

    const responses = await Promise.all([
      expiry.GET(cronRequest()),
      refunds.GET(cronRequest()),
      email.GET(cronRequest()),
    ]);

    expect(responses.map((response) => response.status)).toEqual([503, 503, 503]);
    expect(expireStalePayments).not.toHaveBeenCalled();
    expect(reconcilePendingRefunds).not.toHaveBeenCalled();
    expect(deliverPending).not.toHaveBeenCalled();
  });

  it('rejects an unauthenticated GET before running any maintenance job', async () => {
    const responses = await Promise.all([
      expiry.GET(cronRequest()),
      refunds.GET(cronRequest()),
      email.GET(cronRequest()),
    ]);

    expect(responses.map((response) => response.status)).toEqual([401, 401, 401]);
    expect(expireStalePayments).not.toHaveBeenCalled();
    expect(reconcilePendingRefunds).not.toHaveBeenCalled();
    expect(deliverPending).not.toHaveBeenCalled();
  });

  it('runs each task for the bearer-authenticated GET used by Vercel Cron', async () => {
    const authorization = `Bearer ${SECRET}`;
    const responses = await Promise.all([
      expiry.GET(cronRequest(authorization)),
      refunds.GET(cronRequest(authorization)),
      email.GET(cronRequest(authorization)),
    ]);

    expect(responses.map((response) => response.status)).toEqual([200, 200, 200]);
    expect(expireStalePayments).toHaveBeenCalledTimes(1);
    expect(pruneExpiredCarts).toHaveBeenCalledTimes(1);
    expect(pruneExpiredRateLimits).toHaveBeenCalledTimes(1);
    expect(pruneExpiredAuthTokens).toHaveBeenCalledTimes(1);
    expect(pruneExpiredSessions).toHaveBeenCalledTimes(1);
    expect(reconcilePendingRefunds).toHaveBeenCalledTimes(1);
    expect(deliverPending).toHaveBeenCalledWith(50);
  });
});

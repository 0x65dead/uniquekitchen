import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({
  query: vi.fn(),
  queryOne: vi.fn(),
}));

const { query } = await import('@/lib/db');
const { pruneExpiredRateLimits } = await import('@/server/rate-limit');
const { pruneExpiredAuthTokens } = await import('@/server/account');
const { pruneExpiredSessions } = await import('@/server/session');

beforeEach(() => {
  vi.clearAllMocks();
});

describe('pruneExpiredRateLimits', () => {
  it('deletes only old fixed-window rows in bounded SKIP LOCKED batches', async () => {
    vi.mocked(query).mockResolvedValue([
      { bucket: 'register-ip' },
      { bucket: 'password-reset-email' },
    ] as never);

    await expect(pruneExpiredRateLimits()).resolves.toBe(2);

    expect(query).toHaveBeenCalledOnce();
    const sql = String(vi.mocked(query).mock.calls[0]?.[0]);
    expect(sql).toContain("window_start < now() - interval '48 hours'");
    expect(sql).toContain('LIMIT 5000');
    expect(sql).toContain('FOR UPDATE SKIP LOCKED');
    expect(sql).toContain('RETURNING rate.bucket');
  });

  it('reports zero when there is no expired rate-limit history', async () => {
    vi.mocked(query).mockResolvedValue([] as never);

    await expect(pruneExpiredRateLimits()).resolves.toBe(0);
  });
});

describe('pruneExpiredAuthTokens', () => {
  it('removes old expired/used one-time tokens in a bounded batch', async () => {
    vi.mocked(query).mockResolvedValue([{ id: 'a' }, { id: 'b' }] as never);

    await expect(pruneExpiredAuthTokens()).resolves.toBe(2);

    const sql = String(vi.mocked(query).mock.calls[0]?.[0]);
    expect(sql).toContain("expires_at < now() - interval '7 days'");
    expect(sql).toContain("used_at < now() - interval '7 days'");
    expect(sql).toContain('LIMIT 5000');
    expect(sql).toContain('FOR UPDATE SKIP LOCKED');
  });
});

describe('pruneExpiredSessions', () => {
  it('removes old expired or revoked sessions while retaining recent history', async () => {
    vi.mocked(query).mockResolvedValue([{ id: 'session-id' }] as never);

    await expect(pruneExpiredSessions()).resolves.toBe(1);

    const sql = String(vi.mocked(query).mock.calls[0]?.[0]);
    expect(sql).toContain("revoked_at < now() - interval '90 days'");
    expect(sql).toContain("expires_at < now() - interval '90 days'");
    expect(sql).toContain('LIMIT 5000');
    expect(sql).toContain('FOR UPDATE SKIP LOCKED');
  });
});

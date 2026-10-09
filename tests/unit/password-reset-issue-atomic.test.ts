import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Tx } from '@/lib/db';

vi.mock('@/lib/db', () => ({
  query: vi.fn(),
  queryMaybe: vi.fn(),
  withTransaction: vi.fn(),
}));

const { withTransaction } = await import('@/lib/db');
const { createPasswordReset } = await import('@/server/account');

const EMAIL = 'customer@example.com';
const USER_ID = 'user-id';
const txMock = {
  query: vi.fn(),
  queryMaybe: vi.fn(),
  queryOne: vi.fn(),
};
const tx = txMock as unknown as Tx;

beforeEach(() => {
  vi.clearAllMocks();
  txMock.query.mockResolvedValue([]);
  txMock.queryMaybe.mockResolvedValue({ id: USER_ID, is_active: true });
  vi.mocked(withTransaction).mockImplementation(async (callback) => callback(tx));
});

describe('createPasswordReset', () => {
  it('locks the user and invalidates older tokens before inserting the replacement in one transaction', async () => {
    const result = await createPasswordReset(EMAIL);

    expect(result.ok).toBe(true);
    expect(result.token).toMatch(/^[A-Za-z0-9_-]{40,60}$/);
    expect(withTransaction).toHaveBeenCalledOnce();
    expect(txMock.queryMaybe).toHaveBeenCalledWith(
      'SELECT id, is_active FROM users WHERE email = $1 FOR UPDATE',
      [EMAIL],
    );
    expect(txMock.query).toHaveBeenCalledTimes(2);
    expect(txMock.query).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('UPDATE auth_tokens'),
      [USER_ID],
    );

    const insert = txMock.query.mock.calls[1];
    expect(insert?.[0]).toContain('INSERT INTO auth_tokens');
    expect(insert?.[1]?.[0]).toBe(USER_ID);
    expect(insert?.[1]?.[1]).toMatch(/^[0-9a-f]{64}$/);
    expect(insert?.[1]?.[1]).not.toBe(result.token);
  });

  it('does not invalidate an existing token for a missing or inactive account', async () => {
    txMock.queryMaybe.mockResolvedValueOnce(null);

    const missing = await createPasswordReset(EMAIL);

    expect(missing).toEqual({ ok: true, token: null });
    expect(txMock.query).not.toHaveBeenCalled();

    vi.clearAllMocks();
    txMock.query.mockResolvedValue([]);
    txMock.queryMaybe.mockResolvedValue({ id: USER_ID, is_active: false });
    vi.mocked(withTransaction).mockImplementation(async (callback) => callback(tx));

    const inactive = await createPasswordReset(EMAIL);

    expect(inactive).toEqual({ ok: true, token: null });
    expect(txMock.query).not.toHaveBeenCalled();
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Tx } from '@/lib/db';

vi.mock('@/lib/db', () => ({
  query: vi.fn(),
  queryMaybe: vi.fn(),
  withTransaction: vi.fn(),
}));
vi.mock('@/server/auth', () => ({
  hashPassword: vi.fn(),
}));

const { queryMaybe, withTransaction } = await import('@/lib/db');
const { hashPassword } = await import('@/server/auth');
const { consumePasswordReset } = await import('@/server/account');

const TOKEN = 'valid-reset-token-1234567890';
const PASSWORD = 'a new secure password';
const txMock = {
  query: vi.fn(),
  queryMaybe: vi.fn(),
  queryOne: vi.fn(),
};
const tx = txMock as unknown as Tx;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(queryMaybe).mockResolvedValue(null);
  vi.mocked(hashPassword).mockResolvedValue('new-password-hash');
  txMock.query.mockResolvedValue([]);
  txMock.queryMaybe.mockResolvedValue({ id: 'token-row', user_id: 'user-row' });
  vi.mocked(withTransaction).mockImplementation(async (callback) => callback(tx));
});

describe('consumePasswordReset', () => {
  it('rejects missing or expired reset tokens before running scrypt', async () => {
    vi.mocked(queryMaybe).mockResolvedValue(null);

    await expect(consumePasswordReset(TOKEN, PASSWORD)).resolves.toBe(false);

    expect(hashPassword).not.toHaveBeenCalled();
    expect(withTransaction).not.toHaveBeenCalled();
  });

  it('hashes only after a candidate token is found and re-checks it under a row lock', async () => {
    vi.mocked(queryMaybe).mockResolvedValue({ id: 'token-row' });

    await expect(consumePasswordReset(TOKEN, PASSWORD)).resolves.toBe(true);

    expect(hashPassword).toHaveBeenCalledWith(PASSWORD);
    expect(vi.mocked(hashPassword).mock.invocationCallOrder[0]).toBeGreaterThan(
      vi.mocked(queryMaybe).mock.invocationCallOrder[0] ?? 0,
    );
    expect(withTransaction).toHaveBeenCalledTimes(1);
    expect(txMock.queryMaybe).toHaveBeenCalledWith(
      expect.stringContaining('FOR UPDATE'),
      [expect.any(String)],
    );
    expect(txMock.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE users SET password_hash'),
      ['new-password-hash', 'user-row'],
    );
    expect(txMock.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE auth_tokens SET used_at'),
      ['token-row'],
    );
    expect(txMock.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE sessions SET revoked_at'),
      ['user-row'],
    );
  });

  it('does not update a password if a concurrent request consumes the token during hashing', async () => {
    vi.mocked(queryMaybe).mockResolvedValue({ id: 'token-row' });
    txMock.queryMaybe.mockResolvedValue(null);

    await expect(consumePasswordReset(TOKEN, PASSWORD)).resolves.toBe(false);

    expect(hashPassword).toHaveBeenCalledOnce();
    expect(txMock.query).not.toHaveBeenCalled();
  });
});

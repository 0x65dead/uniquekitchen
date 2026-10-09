import { beforeEach, describe, expect, it, vi } from 'vitest';

const { requestHeaders } = vi.hoisted(() => ({
  requestHeaders: new Map<string, string>(),
}));

vi.mock('next/headers', () => ({
  headers: async () => ({
    get: (name: string) => requestHeaders.get(name.toLowerCase()) ?? null,
  }),
  cookies: async () => ({
    get: () => undefined,
    set: vi.fn(),
    delete: vi.fn(),
  }),
}));

const { clientContext } = await import('@/server/session');

beforeEach(() => {
  requestHeaders.clear();
});

describe('clientContext forwarded IP parsing', () => {
  it('uses the nearest valid address rather than a spoofable leftmost prefix', async () => {
    requestHeaders.set('x-forwarded-for', '198.51.100.99, 203.0.113.45');
    requestHeaders.set('user-agent', 'test-agent');

    await expect(clientContext()).resolves.toEqual({
      ipAddress: '203.0.113.45',
      userAgent: 'test-agent',
    });
  });

  it('skips malformed forwarding entries and finds the nearest valid address', async () => {
    requestHeaders.set('x-forwarded-for', 'not-an-ip, 203.0.113.45, :::');
    requestHeaders.set('x-real-ip', '198.51.100.22');

    await expect(clientContext()).resolves.toMatchObject({
      ipAddress: '203.0.113.45',
    });
  });

  it('falls back to a valid x-real-ip when no forwarded address parses', async () => {
    requestHeaders.set('x-forwarded-for', 'garbage, :::');
    requestHeaders.set('x-real-ip', '198.51.100.22');

    await expect(clientContext()).resolves.toMatchObject({
      ipAddress: '198.51.100.22',
    });
  });

  it('returns null instead of passing malformed addresses to PostgreSQL', async () => {
    requestHeaders.set('x-forwarded-for', ':::, 999.999.999.999');
    requestHeaders.set('x-real-ip', 'not-an-ip');

    await expect(clientContext()).resolves.toMatchObject({
      ipAddress: null,
    });
  });
});

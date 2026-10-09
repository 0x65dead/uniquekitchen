import { beforeEach, describe, expect, it, vi } from 'vitest';

import { IDLE_ACTION_STATE } from '@/lib/action-state';
import type { SessionUser } from '@/server/session';

vi.mock('@/server/order-access', () => ({
  canViewOrder: vi.fn(),
  orderViewer: vi.fn(),
}));
vi.mock('@/server/order-view', () => ({
  findOrder: vi.fn(),
}));
vi.mock('@/server/payments', () => ({
  startPayment: vi.fn(),
}));
vi.mock('@/server/rate-limit', () => ({
  hitRateLimit: vi.fn(),
}));
vi.mock('@/server/session', () => ({
  clientContext: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

const { beginPayment } = await import('@/app/_actions/payment');
const { canViewOrder, orderViewer } = await import('@/server/order-access');
const { findOrder } = await import('@/server/order-view');
const { startPayment } = await import('@/server/payments');
const { hitRateLimit } = await import('@/server/rate-limit');
const { clientContext } = await import('@/server/session');

const ORDER_ID = 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e';
const ORDER_NUMBER = 'UK-09102026-1';
const IP = '203.0.113.7';
const USER: SessionUser = {
  id: 'user-id',
  email: 'customer@example.com',
  fullName: 'Test Customer',
  phone: null,
  role: 'CUSTOMER',
  emailVerifiedAt: null,
};

function paymentForm(overrides: Record<string, string> = {}): FormData {
  const data = new FormData();
  data.set('orderNumber', ORDER_NUMBER);
  data.set('paymentMethodId', 'CARD');
  data.set('nin', '12345678901');
  for (const [key, value] of Object.entries(overrides)) data.set(key, value);
  return data;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(findOrder).mockResolvedValue({ id: ORDER_ID, order_number: ORDER_NUMBER } as never);
  vi.mocked(orderViewer).mockResolvedValue({ kind: 'guest', token: 'guest-token' } as never);
  vi.mocked(canViewOrder).mockReturnValue(true);
  vi.mocked(clientContext).mockResolvedValue({ ipAddress: IP, userAgent: 'unit-test' });
  vi.mocked(hitRateLimit).mockResolvedValue({ allowed: true, count: 1, remaining: 9 });
  vi.mocked(startPayment).mockResolvedValue({
    ok: false,
    reason: 'NOT_CONFIGURED',
    message: 'not configured',
  } as never);
});

describe('beginPayment provider-call rate limits', () => {
  it('enforces separate per-order and per-IP windows after access is verified', async () => {
    await beginPayment(IDLE_ACTION_STATE, paymentForm());

    expect(canViewOrder).toHaveBeenCalledOnce();
    expect(hitRateLimit).toHaveBeenNthCalledWith(1, 'payment-start-order', ORDER_ID, {
      limit: 10,
      windowSeconds: 3600,
    });
    expect(hitRateLimit).toHaveBeenNthCalledWith(2, 'payment-start-ip', IP, {
      limit: 30,
      windowSeconds: 3600,
    });
    expect(startPayment).toHaveBeenCalledWith({
      orderNumber: ORDER_NUMBER,
      paymentMethodId: 'CARD',
      nin: '12345678901',
    });
  });

  it('does not call dLocal after the per-order limit is exceeded', async () => {
    vi.mocked(hitRateLimit)
      .mockResolvedValueOnce({ allowed: false, count: 11, remaining: 0 })
      .mockResolvedValueOnce({ allowed: true, count: 1, remaining: 29 });

    const result = await beginPayment(IDLE_ACTION_STATE, paymentForm());

    expect(result.ok).toBe(false);
    expect(result.message).toContain('Too many payment attempts');
    expect(startPayment).not.toHaveBeenCalled();
  });

  it('does not call dLocal after the source-IP limit is exceeded', async () => {
    vi.mocked(hitRateLimit)
      .mockResolvedValueOnce({ allowed: true, count: 1, remaining: 9 })
      .mockResolvedValueOnce({ allowed: false, count: 31, remaining: 0 });

    const result = await beginPayment(IDLE_ACTION_STATE, paymentForm());

    expect(result.ok).toBe(false);
    expect(result.message).toContain('Too many payment attempts');
    expect(startPayment).not.toHaveBeenCalled();
  });

  it('does not spend limiter buckets or contact the provider for an order the viewer cannot access', async () => {
    vi.mocked(canViewOrder).mockReturnValue(false);

    const result = await beginPayment(IDLE_ACTION_STATE, paymentForm());

    expect(result.ok).toBe(false);
    expect(hitRateLimit).not.toHaveBeenCalled();
    expect(startPayment).not.toHaveBeenCalled();
  });
});

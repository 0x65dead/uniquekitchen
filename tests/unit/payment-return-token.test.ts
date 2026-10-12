import { describe, expect, it } from 'vitest';

import {
  createPaymentReturnToken,
  PAYMENT_RETURN_TTL_SECONDS,
  paymentReturnCallbackUrl,
  singlePaymentReturnToken,
  verifyPaymentReturnToken,
} from '@/lib/payment-return-token';

const SECRET = 'payment-return-test-secret-that-is-at-least-32-characters';
const OTHER_SECRET = 'different-payment-return-secret-at-least-32-characters';
const ORDER_ID = '11111111-1111-4111-8111-111111111111';
const PAYMENT_ID = '22222222-2222-4222-8222-222222222222';
const NOW = new Date('2026-10-12T12:00:00.000Z');

describe('payment return capability', () => {
  it('grants access only to the exact order and payment attempt before expiry', () => {
    const token = createPaymentReturnToken(ORDER_ID, PAYMENT_ID, SECRET, NOW);

    expect(verifyPaymentReturnToken(token, ORDER_ID, PAYMENT_ID, SECRET, NOW)).toBe(true);
    expect(verifyPaymentReturnToken(token, ORDER_ID, PAYMENT_ID, SECRET, new Date(
      NOW.getTime() + (PAYMENT_RETURN_TTL_SECONDS - 1) * 1000,
    ))).toBe(true);
    expect(verifyPaymentReturnToken(token, ORDER_ID, PAYMENT_ID, SECRET, new Date(
      NOW.getTime() + PAYMENT_RETURN_TTL_SECONDS * 1000,
    ))).toBe(false);
    expect(verifyPaymentReturnToken(token, '33333333-3333-4333-8333-333333333333', PAYMENT_ID, SECRET, NOW)).toBe(false);
    expect(verifyPaymentReturnToken(token, ORDER_ID, '44444444-4444-4444-8444-444444444444', SECRET, NOW)).toBe(false);
    expect(verifyPaymentReturnToken(token, ORDER_ID, PAYMENT_ID, OTHER_SECRET, NOW)).toBe(false);
  });

  it('rejects missing, malformed, tampered, and repeated query tokens', () => {
    const token = createPaymentReturnToken(ORDER_ID, PAYMENT_ID, SECRET, NOW);
    const parts = token.split('.');
    const expiry = parts[0];
    const signature = parts[1];
    if (!expiry || !signature) throw new Error('Expected the generated token to have two parts');

    const replacement = signature[0] === 'A' ? 'B' : 'A';
    const tampered = `${expiry}.${replacement}${signature.slice(1)}`;

    expect(singlePaymentReturnToken(undefined)).toBeNull();
    expect(singlePaymentReturnToken(['one', 'two'])).toBeNull();
    expect(singlePaymentReturnToken('')).toBeNull();
    expect(singlePaymentReturnToken('x'.repeat(65))).toBeNull();
    expect(verifyPaymentReturnToken('not-a-token', ORDER_ID, PAYMENT_ID, SECRET, NOW)).toBe(false);
    expect(verifyPaymentReturnToken(tampered, ORDER_ID, PAYMENT_ID, SECRET, NOW)).toBe(false);
  });

  it('does not accept a forged far-future expiry', () => {
    const farFuture = new Date(NOW.getTime() + (PAYMENT_RETURN_TTL_SECONDS * 2) * 1000);
    const token = createPaymentReturnToken(ORDER_ID, PAYMENT_ID, SECRET, farFuture);

    expect(verifyPaymentReturnToken(token, ORDER_ID, PAYMENT_ID, SECRET, NOW)).toBe(false);
  });

  it('builds an encoded internal callback and keeps the capability opaque', () => {
    const url = new URL(
      paymentReturnCallbackUrl(
        'https://uniquekitchen-six.vercel.app/',
        'UK-12102026-4',
        ORDER_ID,
        PAYMENT_ID,
        SECRET,
        NOW,
      ),
    );
    const token = url.searchParams.get('rt');

    expect(url.origin).toBe('https://uniquekitchen-six.vercel.app');
    expect(url.pathname).toBe('/orders/UK-12102026-4/pay/return');
    expect(url.searchParams.size).toBe(1);
    expect(token).not.toBeNull();
    expect(token).not.toContain(ORDER_ID);
    expect(token).not.toContain(PAYMENT_ID);
    expect(verifyPaymentReturnToken(token!, ORDER_ID, PAYMENT_ID, SECRET, NOW)).toBe(true);
  });

  it('requires a strong signing secret when creating a capability', () => {
    expect(() => createPaymentReturnToken(ORDER_ID, PAYMENT_ID, 'short', NOW)).toThrow(
      /SESSION_SECRET/,
    );
    expect(verifyPaymentReturnToken('1.not-a-signature', ORDER_ID, PAYMENT_ID, 'short', NOW)).toBe(false);
  });
});

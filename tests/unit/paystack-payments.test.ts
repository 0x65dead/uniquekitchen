/**
 * Paystack transaction normalisation — the layer where provider facts
 * become the facts the payment state machine checks.
 *
 * The properties that matter: amounts stay in kobo (no conversion exists to
 * get wrong), the reference we chose is kept apart from Paystack's
 * transaction id, an unusable amount becomes null rather than a guess, and
 * every Paystack status lands in exactly one outcome bucket — a status the
 * classifier does not know must never read as "paid".
 */

import { describe, expect, it, vi } from 'vitest';

vi.mock('@/server/paystack/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/paystack/client')>();
  return { ...actual, paystackCall: vi.fn() };
});

const { paystackCall } = await import('@/server/paystack/client');
const { classifyPaystackStatus, normalisePaystackPayment, verifyTransaction } = await import(
  '@/server/paystack/payments'
);
const { classifyTransferStatus } = await import('@/server/paystack/transfers');

const call = vi.mocked(paystackCall);

function transaction(over: Record<string, unknown> = {}) {
  return {
    id: 409926,
    reference: 'UK-23092026-4',
    amount: 2_000_000,
    currency: 'NGN',
    status: 'success',
    gateway_response: 'Successful',
    channel: 'card',
    paid_at: '2026-09-23T10:15:30.000Z',
    ...over,
  };
}

describe('verifyTransaction + normalisePaystackPayment', () => {
  it('keeps the amount in kobo and the ids apart', async () => {
    call.mockResolvedValue({ data: transaction(), status: 200, environment: 'test' } as never);
    const tx = await verifyTransaction('UK-23092026-4');
    const payment = normalisePaystackPayment(tx);

    expect(payment.amountKobo).toBe(2_000_000);
    expect(payment.providerPaymentId).toBe('409926');
    expect(payment.merchantOrderId).toBe('UK-23092026-4');
    expect(payment.currency).toBe('NGN');
    expect(payment.outcome).toBe('paid');
    expect(payment.provider).toBe('paystack');
  });

  it('a different amount or currency survives normalisation untouched, for the mismatch check to catch', async () => {
    call.mockResolvedValue({
      data: transaction({ amount: 199_900, currency: 'USD' }),
      status: 200,
      environment: 'test',
    } as never);
    const payment = normalisePaystackPayment(await verifyTransaction('UK-23092026-4'));
    // The normaliser must not "helpfully" fix either value: payments.ts
    // compares them against the reservation and refuses on any difference.
    expect(payment.amountKobo).toBe(199_900);
    expect(payment.currency).toBe('USD');
  });

  it('an unusable amount is refused at the schema, never silently read', async () => {
    call.mockResolvedValue({
      data: transaction({ amount: 'lots' }),
      status: 200,
      environment: 'test',
    } as never);
    await expect(verifyTransaction('UK-23092026-4')).rejects.toThrow();
  });

  it('normalising a hand-built transaction with no usable amount yields null, not a guess', () => {
    const payment = normalisePaystackPayment(
      transaction({ amount: Number.NaN }) as never,
    );
    expect(payment.amountKobo).toBeNull();
  });
});

describe('classifyPaystackStatus', () => {
  it('maps the documented statuses', () => {
    expect(classifyPaystackStatus('success')).toBe('paid');
    expect(classifyPaystackStatus('failed')).toBe('failed');
    expect(classifyPaystackStatus('abandoned')).toBe('failed');
    expect(classifyPaystackStatus('reversed')).toBe('failed');
    expect(classifyPaystackStatus('pending')).toBe('pending');
    expect(classifyPaystackStatus('ongoing')).toBe('pending');
    expect(classifyPaystackStatus('processing')).toBe('pending');
    expect(classifyPaystackStatus('queued')).toBe('pending');
  });

  it('an unknown status is never paid', () => {
    expect(classifyPaystackStatus('surprise_status')).toBe('unknown');
    expect(classifyPaystackStatus('')).toBe('unknown');
  });
});

describe('classifyTransferStatus', () => {
  it('maps transfer outcomes onto the wallet states', () => {
    expect(classifyTransferStatus('success')).toBe('SUCCESS');
    expect(classifyTransferStatus('failed')).toBe('FAILED');
    expect(classifyTransferStatus('reversed')).toBe('REVERSED');
    expect(classifyTransferStatus('pending')).toBe('PENDING');
    expect(classifyTransferStatus('otp')).toBe('PENDING');
  });
});

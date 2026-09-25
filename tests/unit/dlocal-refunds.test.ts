/**
 * The dLocal refund surface: request construction, response validation, status
 * classification, the id swap, and telling a refund notification from a
 * payment one.
 *
 * Pure like its payin sibling, and for the same reason — these rules decide
 * whether we believe money went back out, and they should be provable without
 * a sandbox account.
 *
 * Every example body in this file is taken from the dLocal material in
 * `/root/unique/dlocal`, not invented. Where a field is absent from a real
 * example it is absent here too, because "the schema tolerates what the
 * provider actually sends" is the only property worth asserting.
 */

import { describe, expect, it } from 'vitest';

import {
  buildRefundBody,
  classifyRefundStatus,
  dlocalOrderRefundSchema,
  dlocalRefundSchema,
  isRefundNotification,
  parseRefundNotification,
  REFUND_STATUS,
  snapshotFromOrderRefund,
  snapshotFromRefund,
} from '@/server/dlocal/refunds';

/* ------------------------------------------------------- request body -- */

describe('buildRefundBody', () => {
  const INPUT = {
    paymentId: 'D-4-cf9c0d0b-e7e1-4b4c-bd3f-1e2b6b6f1a10',
    orderRefundId: 'UK-23092026-4-RF1',
    amountKobo: 16_800_000,
    currency: 'NGN',
    notificationUrl: 'https://uniquekitchen.ng/api/webhooks/dlocal',
  };

  it('sends the payment id, the amount in major units, and our own key', () => {
    expect(buildRefundBody(INPUT)).toEqual({
      payment_id: 'D-4-cf9c0d0b-e7e1-4b4c-bd3f-1e2b6b6f1a10',
      amount: 168_000,
      currency: 'NGN',
      notification_url: 'https://uniquekitchen.ng/api/webhooks/dlocal',
      order_refund_id: 'UK-23092026-4-RF1',
    });
  });

  it('sends no beneficiary or bank fields at all', () => {
    // dLocal's refund API accepts `beneficiary_name`, `bank`, `bank_account`
    // and friends for methods that need a destination. This application does
    // not hold the customer's bank details, and a field sent empty or guessed
    // is worse than a field absent: it would be sent *as* the destination.
    const body = buildRefundBody(INPUT) as unknown as Record<string, unknown>;
    for (const key of Object.keys(body)) {
      expect(key).not.toMatch(/beneficiary|bank|document|holder/i);
    }
  });
});

/* ------------------------------------------------------------ schemas -- */

describe('dlocalRefundSchema', () => {
  it('accepts the documented POST /refunds response', () => {
    const parsed = dlocalRefundSchema.parse({
      id: 'REF42342',
      payment_id: 'PAY4334547645',
      notification_url: 'http://merchant.com/notifications',
      amount: 1,
      currency: 'USD',
      status: 'SUCCESS',
      status_code: 200,
      status_detail: 'The refund was paid.',
      created_date: '2018-02-15T15:14:52-00:00',
      amount_refunded: 1,
      id_payment_refund: 'REF-4-8b885de9-4c9b-4d2e-b5a1-2c2f4f3a1b77',
    });
    expect(parsed.id).toBe('REF42342');
    expect(parsed.status).toBe('SUCCESS');
    // Numeric on refunds, a string on payments. Normalised either way.
    expect(parsed.status_code).toBe('200');
  });

  it('accepts a response carrying only an id and a status', () => {
    // dLocal's own documentation warns that "not all of them are necessarily
    // sent". A schema that required `amount` would throw inside the webhook
    // on the first notification that omitted it.
    const parsed = dlocalRefundSchema.parse({ id: 'REF42342', status: 'PENDING' });
    expect(parsed.status).toBe('PENDING');
    expect(parsed.amount).toBeUndefined();
    expect(parsed.status_code).toBeNull();
  });
});

describe('the two read endpoints swap the meaning of `id`', () => {
  it('reads dLocal’s id from `id` on GET /refunds/{id}', () => {
    const snapshot = snapshotFromRefund(
      dlocalRefundSchema.parse({
        id: 'REF42342',
        order_refund_id: 'UK-23092026-4-RF1',
        status: 'SUCCESS',
      }),
    );
    expect(snapshot.providerRefundId).toBe('REF42342');
    expect(snapshot.orderRefundId).toBe('UK-23092026-4-RF1');
  });

  it('reads dLocal’s id from `refund_id` on GET /orders/refunds/{order_refund_id}', () => {
    // Verified against the 200 example in `openapi-payins-2.1.json`, whose
    // path parameter is documented as "ID given by the merchant in their
    // system": `id` is ours there and `refund_id` is dLocal's — the reverse
    // of every other refund endpoint. `RefundSnapshot` exists so that this
    // reversal is handled in exactly one place.
    const snapshot = snapshotFromOrderRefund(
      dlocalOrderRefundSchema.parse({
        id: 'LDMYZ5mtmsRef',
        refund_id: 'REF-4-8b885de9-4c9b-4d2e-b5a1-2c2f4f3a1b77',
        status: 'SUCCESS',
        status_code: 200,
      }),
    );
    expect(snapshot.orderRefundId).toBe('LDMYZ5mtmsRef');
    expect(snapshot.providerRefundId).toBe('REF-4-8b885de9-4c9b-4d2e-b5a1-2c2f4f3a1b77');
  });
});

/* ----------------------------------------------------- classification -- */

describe('classifyRefundStatus', () => {
  it('maps the four documented statuses and nothing else', () => {
    expect(classifyRefundStatus(REFUND_STATUS.SUCCESS)).toBe('succeeded');
    expect(classifyRefundStatus(REFUND_STATUS.PENDING)).toBe('pending');
    expect(classifyRefundStatus(REFUND_STATUS.REJECTED)).toBe('failed');
    expect(classifyRefundStatus(REFUND_STATUS.CANCELLED)).toBe('failed');
  });

  it('calls an unfamiliar status unknown rather than guessing', () => {
    // `unknown` is treated as still-pending by the caller, which is the safe
    // direction: a refund we cannot classify must not close, and must
    // certainly not be read as money returned.
    expect(classifyRefundStatus('AUTHORIZED')).toBe('unknown');
    expect(classifyRefundStatus('')).toBe('unknown');
    expect(classifyRefundStatus('success')).toBe('unknown');
  });
});

/* ------------------------------------------------------ notifications -- */

describe('isRefundNotification', () => {
  it('recognises a refund notification by its payment_id', () => {
    expect(
      isRefundNotification({ id: 'REF42342', payment_id: 'PAY4334547645', status: 'SUCCESS' }),
    ).toBe(true);
  });

  it('does not recognise a payment notification as a refund', () => {
    // The discriminator matters more than it looks: a refund body satisfies
    // `dlocalPaymentSchema` cleanly, and a `SUCCESS` refund parsed as a
    // payment would be read as money *arriving*.
    expect(
      isRefundNotification({
        id: 'D-4-cf9c0d0b-e7e1-4b4c-bd3f-1e2b6b6f1a10',
        amount: 168_000,
        currency: 'NGN',
        status: 'PAID',
        status_code: '200',
        order_id: 'UK-23092026-1',
      }),
    ).toBe(false);
  });

  it('is not a prefix check on the refund id', () => {
    // Real dLocal refund ids in the supplied material include `REF42342`,
    // `R-462778-...`, `REF-4-8b885de9-...` and `LDMYZ5mtmsRef`. There is no
    // shared prefix to test, so the presence of `payment_id` is the signal.
    expect(isRefundNotification({ id: 'LDMYZ5mtmsRef', payment_id: 'PAY1', status: 'PENDING' })).toBe(
      true,
    );
  });

  it('rejects anything that is not an object with a usable payment_id', () => {
    expect(isRefundNotification(null)).toBe(false);
    expect(isRefundNotification('REF42342')).toBe(false);
    expect(isRefundNotification([])).toBe(false);
    expect(isRefundNotification({ payment_id: '' })).toBe(false);
    expect(isRefundNotification({ payment_id: 42 })).toBe(false);
  });
});

describe('parseRefundNotification', () => {
  it('parses the documented refund notification body', () => {
    const parsed = parseRefundNotification({
      id: 'R-462778-c8f5b1f5-3b0f-4a1c-9d2c-7b0a5e2d1c44',
      payment_id: 'D-4-cf9c0d0b-e7e1-4b4c-bd3f-1e2b6b6f1a10',
      amount: 168_000,
      currency: 'NGN',
      status: 'SUCCESS',
      status_code: 200,
      status_detail: 'The refund was paid.',
      order_refund_id: 'UK-23092026-4-RF1',
    });
    expect(parsed.status).toBe('SUCCESS');
    expect(parsed.order_refund_id).toBe('UK-23092026-4-RF1');
  });

  it('throws on a body that is not a refund at all', () => {
    expect(() => parseRefundNotification(null)).toThrow();
    expect(() => parseRefundNotification({ status: 'SUCCESS' })).toThrow();
  });
});

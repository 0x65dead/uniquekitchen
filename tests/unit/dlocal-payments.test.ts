/**
 * The dLocal payin surface: request construction, response validation, status
 * classification and payload sanitisation.
 *
 * Everything under test here is pure, so it runs with no credentials and no
 * network. That is deliberate — these are the rules that decide whether an
 * order is marked paid and what ends up in our database, and they should be
 * provable without a sandbox account.
 */

import { describe, expect, it } from 'vitest';

import {
  buildCreatePaymentBody,
  classifyDlocalStatus,
  dlocalOrderSchema,
  dlocalPaymentSchema,
  isFailedStatus,
  isPaidStatus,
  isPendingStatus,
  parseNotification,
  sanitiseProviderPayload,
  type CreatePaymentInput,
} from '@/server/dlocal/payments';

const PAYER = {
  name: 'Adaeze Nwosu',
  email: 'adaeze.nwosu@example.ng',
  document: '12345678901',
  phone: '08031234567',
};

const INPUT: CreatePaymentInput = {
  providerOrderId: 'UK-23092026-1',
  amountKobo: 16_800_000,
  payer: PAYER,
  notificationUrl: 'https://uniquekitchen.ng/api/webhooks/dlocal',
  callbackUrl: 'https://uniquekitchen.ng/orders/UK-23092026-1',
  description: 'Unique Kitchen order UK-23092026-1',
};

const NG = { country: 'NG', currency: 'NGN' } as const;
const PRODUCTION = { ...NG, environment: 'production' } as const;
const SANDBOX = { ...NG, environment: 'sandbox' } as const;

describe('buildCreatePaymentBody', () => {
  it('sends the amount in major units, not kobo', () => {
    // ₦168,000 is 16,800,000 kobo. Sending kobo would ask dLocal to charge
    // ₦16.8 million — the single most expensive units bug available here.
    expect(buildCreatePaymentBody(INPUT, PRODUCTION).amount).toBe(168_000);
  });

  it('keeps sub-naira precision at the boundary', () => {
    expect(buildCreatePaymentBody({ ...INPUT, amountKobo: 5_150 }, PRODUCTION).amount).toBe(51.5);
  });

  it('puts our order number in order_id', () => {
    // This is the field that ties a dLocal payment back to a Unique Kitchen
    // order, in their dashboard and in every notification they send.
    expect(buildCreatePaymentBody(INPUT, PRODUCTION).order_id).toBe('UK-23092026-1');
  });

  it('carries a retry suffix through unchanged', () => {
    const body = buildCreatePaymentBody({ ...INPUT, providerOrderId: 'UK-23092026-1-R2' }, PRODUCTION);
    expect(body.order_id).toBe('UK-23092026-1-R2');
  });

  it('defaults to the REDIRECT flow', () => {
    // REDIRECT keeps card entry on dLocal's page, which is what keeps card data
    // off this application's servers entirely.
    expect(buildCreatePaymentBody(INPUT, PRODUCTION).payment_method_flow).toBe('REDIRECT');
    expect(buildCreatePaymentBody({ ...INPUT, flow: 'DIRECT' }, PRODUCTION).payment_method_flow).toBe(
      'DIRECT',
    );
  });

  it('sends NG and NGN', () => {
    const body = buildCreatePaymentBody(INPUT, PRODUCTION);
    expect(body.country).toBe('NG');
    expect(body.currency).toBe('NGN');
  });

  it('omits payment_method_id when no method was chosen', () => {
    expect(buildCreatePaymentBody(INPUT, PRODUCTION)).not.toHaveProperty('payment_method_id');
    expect(
      buildCreatePaymentBody({ ...INPUT, paymentMethodId: 'IO' }, PRODUCTION).payment_method_id,
    ).toBe('IO');
  });

  it('always sends both URLs', () => {
    const body = buildCreatePaymentBody(INPUT, PRODUCTION);
    expect(body.notification_url).toBe('https://uniquekitchen.ng/api/webhooks/dlocal');
    expect(body.callback_url).toBe('https://uniquekitchen.ng/orders/UK-23092026-1');
  });

  describe('the sandbox description rule', () => {
    it('sends a human description in production', () => {
      expect(buildCreatePaymentBody(INPUT, PRODUCTION).description).toBe(
        'Unique Kitchen order UK-23092026-1',
      );
    });

    it('never sends a human description in sandbox', () => {
      // dLocal's sandbox reads `description` as "return this status code". A
      // human string there makes test payments settle unpredictably, and the
      // resulting bug reads as "the sandbox is flaky" rather than as our error.
      expect(buildCreatePaymentBody(INPUT, SANDBOX)).not.toHaveProperty('description');
    });

    it('sends an explicit sandbox status directive in sandbox', () => {
      expect(
        buildCreatePaymentBody({ ...INPUT, sandboxStatusCode: '300' }, SANDBOX).description,
      ).toBe('300');
    });

    it('ignores a sandbox status directive in production', () => {
      // A test directive that leaked into a production build must not become
      // the description on a real customer's payment.
      expect(
        buildCreatePaymentBody({ ...INPUT, sandboxStatusCode: '300' }, PRODUCTION).description,
      ).toBe('Unique Kitchen order UK-23092026-1');
    });
  });
});

describe('status classification', () => {
  it('treats only PAID as paid', () => {
    expect(isPaidStatus('PAID')).toBe(true);
    for (const status of ['PENDING', 'REJECTED', 'CANCELLED', 'AUTHORIZED', 'VERIFIED', 'paid']) {
      expect(isPaidStatus(status)).toBe(false);
    }
  });

  it('does not treat AUTHORIZED or VERIFIED as payment', () => {
    // AUTHORIZED is a hold and VERIFIED is a card check. Neither has captured
    // funds, so neither may confirm an order or trigger a receipt.
    for (const status of ['AUTHORIZED', 'VERIFIED']) {
      expect(isPaidStatus(status)).toBe(false);
      expect(isPendingStatus(status)).toBe(true);
      expect(classifyDlocalStatus(status)).toBe('pending');
    }
  });

  it('classifies the documented statuses', () => {
    expect(classifyDlocalStatus('PAID')).toBe('paid');
    expect(classifyDlocalStatus('PENDING')).toBe('pending');
    expect(classifyDlocalStatus('REJECTED')).toBe('failed');
    expect(classifyDlocalStatus('CANCELLED')).toBe('failed');
    expect(isFailedStatus('REJECTED')).toBe(true);
  });

  it('classifies an unrecognised status as unknown, never as paid', () => {
    // If dLocal introduces a status after this was written, the safe outcome is
    // "we do not know" — not an optimistic read that releases goods.
    for (const status of ['SETTLED', 'COMPLETE', 'SUCCESS', 'expired', '']) {
      expect(classifyDlocalStatus(status)).toBe('unknown');
      expect(isPaidStatus(status)).toBe(false);
    }
  });
});

describe('response validation', () => {
  const REDIRECT_RESPONSE = {
    id: 'D-4-75c7473a-ab86-4e43-bd39-c840268747d3',
    amount: 168000,
    currency: 'NGN',
    country: 'NG',
    payment_method_id: 'CARD',
    payment_method_type: 'CARD',
    payment_method_flow: 'REDIRECT',
    created_date: '2026-09-23T20:37:20.000+0000',
    status: 'PENDING',
    status_detail: 'The payment is pending',
    status_code: '100',
    order_id: 'UK-23092026-1',
    notification_url: 'https://uniquekitchen.ng/api/webhooks/dlocal',
    redirect_url: 'https://sandbox.dlocal.com/collect/pay/pay/M-0aa0cc00',
  };

  it('parses a REDIRECT payment', () => {
    const parsed = dlocalPaymentSchema.parse(REDIRECT_RESPONSE);
    expect(parsed.id).toBe('D-4-75c7473a-ab86-4e43-bd39-c840268747d3');
    expect(parsed.redirect_url).toBe('https://sandbox.dlocal.com/collect/pay/pay/M-0aa0cc00');
    expect(parsed.status_code).toBe('100');
  });

  it('parses a DIRECT bank transfer, keeping the account details as sent', () => {
    // Field names inside `bank_transfer` vary by country, so the object is
    // stored as received. What matters is that it is never invented by us.
    const parsed = dlocalPaymentSchema.parse({
      ...REDIRECT_RESPONSE,
      payment_method_id: 'IO',
      payment_method_type: 'BANK_TRANSFER',
      payment_method_flow: 'DIRECT',
      redirect_url: undefined,
      bank_transfer: {
        bank_name: 'Providus Bank',
        bank_account: '9901234567',
        beneficiary_name: 'dLocal Nigeria',
        reference: '1000000000013',
      },
    });
    expect(parsed.bank_transfer).toEqual({
      bank_name: 'Providus Bank',
      bank_account: '9901234567',
      beneficiary_name: 'dLocal Nigeria',
      reference: '1000000000013',
    });
  });

  it('accepts a numeric status_code and normalises it to a string', () => {
    // Payments return "200" as a string; refunds return 200 as a number. One
    // column holds both. The refund half of this is asserted in
    // tests/unit/dlocal-refunds.test.ts, where the schema now lives.
    expect(dlocalPaymentSchema.parse({ ...REDIRECT_RESPONSE, status_code: 200 }).status_code).toBe('200');
  });

  it('accepts the several date formats dLocal actually emits', () => {
    for (const created of ['2018-02-15T15:14:52-00:00', '2018-12-26T20:37:20.000+0000', '2026-09-23T10:15:30.123Z']) {
      expect(dlocalPaymentSchema.parse({ ...REDIRECT_RESPONSE, created_date: created }).created_date).toBe(created);
    }
  });

  it('keeps unknown fields rather than dropping them', () => {
    // An audit payload that silently discards a field dLocal added loses
    // evidence about a payment we may later have to explain.
    const parsed = dlocalPaymentSchema.parse({ ...REDIRECT_RESPONSE, some_new_field: 'x' });
    expect(parsed).toMatchObject({ some_new_field: 'x' });
  });

  it('rejects a response with no id or no status', () => {
    // Without these two there is nothing to reconcile against and no decision
    // to take. Better to fail loudly than to write an unusable row.
    expect(() => dlocalPaymentSchema.parse({ ...REDIRECT_RESPONSE, id: '' })).toThrow();
    expect(() => dlocalPaymentSchema.parse({ ...REDIRECT_RESPONSE, status: undefined })).toThrow();
  });

  it('parses the order lookup used for timeout recovery', () => {
    const parsed = dlocalOrderSchema.parse({
      payment_id: 'D-4-f77392b1',
      order_id: 'UK-23092026-1',
      amount: 168000,
      currency: 'NGN',
      status: 'PAID',
      status_code: '200',
      status_detail: 'The payment was paid.',
    });
    expect(parsed.payment_id).toBe('D-4-f77392b1');
    expect(classifyDlocalStatus(parsed.status)).toBe('paid');
  });
});

describe('parseNotification', () => {
  it('parses a genuine notification body', () => {
    const body = {
      id: 'D-4-abc',
      amount: 168000,
      currency: 'NGN',
      status: 'PAID',
      status_code: '200',
      status_detail: 'The payment was paid.',
      order_id: 'UK-23092026-1',
    };
    expect(parseNotification(body).order_id).toBe('UK-23092026-1');
  });

  it('throws on a body that is not a payment object', () => {
    // Malformed JSON never reaches here: `handleNotification` decodes the raw
    // bytes itself, because it must inspect the object to tell a payment
    // notification from a refund one. That 400 is asserted in
    // tests/integration/refunds.test.ts, alongside the fork it belongs to.
    expect(() => parseNotification({ hello: 'world' })).toThrow();
    expect(() => parseNotification('not json')).toThrow();
    expect(() => parseNotification(null)).toThrow();
  });
});

describe('sanitiseProviderPayload', () => {
  it('removes the card object entirely', () => {
    const clean = sanitiseProviderPayload({
      id: 'D-4-abc',
      status: 'PAID',
      card: { holder_name: 'ADAEZE NWOSU', last4: '4242', brand: 'VI', expiration_month: 12 },
    });
    expect(clean).not.toHaveProperty('card');
    expect(JSON.stringify(clean)).not.toContain('4242');
    expect(clean.id).toBe('D-4-abc');
  });

  it("removes the payer's national identity number", () => {
    const clean = sanitiseProviderPayload({
      id: 'D-4-abc',
      payer: { name: 'Adaeze Nwosu', email: 'a@example.ng', document: '12345678901', document_type: 'NIN' },
    });
    expect(clean.payer).toEqual({ name: 'Adaeze Nwosu', email: 'a@example.ng' });
    expect(JSON.stringify(clean)).not.toContain('12345678901');
  });

  it('leaves everything else intact', () => {
    const payload = {
      id: 'D-4-abc',
      amount: 168000,
      currency: 'NGN',
      status: 'PAID',
      status_code: '200',
      order_id: 'UK-23092026-1',
      bank_transfer: { bank_name: 'Providus Bank' },
    };
    expect(sanitiseProviderPayload(payload)).toEqual(payload);
  });

  it('does not mutate its input', () => {
    // The caller may still need the unsanitised object in memory — to read a
    // redirect URL, say. Sanitisation is for what gets persisted.
    const payload = { id: 'x', card: { last4: '4242' }, payer: { document: '12345678901' } };
    sanitiseProviderPayload(payload);
    expect(payload.card).toEqual({ last4: '4242' });
    expect(payload.payer.document).toBe('12345678901');
  });

  it('survives a payload that is not an object', () => {
    for (const value of [null, undefined, 'string', 42]) {
      expect(sanitiseProviderPayload(value)).toEqual({});
    }
  });
});

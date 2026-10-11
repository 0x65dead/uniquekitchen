/**
 * The dLocal Go payment surface: request construction, response validation,
 * status classification, redirect validation and normalisation.
 *
 * Everything under test here is pure, so it runs with no credentials and no
 * network. That is deliberate — these are the rules that decide whether an
 * order is marked paid, what we ask the provider to charge, and where a
 * customer's browser is sent, and they should be provable without a sandbox
 * account.
 *
 * The response fixture is the shape the sandbox actually returned on
 * 2026-10-11, recorded in `docs/DLOCAL-GO-VERIFIED.md` §3 — including the
 * fields this application does not act on, because a schema that quietly
 * dropped them would lose audit evidence.
 */

import { describe, expect, it } from 'vitest';

import { MoneyError } from '@/lib/money';
import {
  buildGoPaymentBody,
  classifyGoStatus,
  DlocalGoRequestError,
  GO_ORDER_ID_MAX_LENGTH,
  goNotificationSchema,
  goPaymentSchema,
  isGoCheckoutUrl,
  isGoFailedStatus,
  isGoPaidStatus,
  isGoPendingStatus,
  mentionsGoRefund,
  normaliseGoPayment,
  type CreateGoPaymentInput,
} from '@/server/dlocal/go-payments';
import { sanitiseProviderPayload } from '@/server/dlocal/payments';

const NG = { country: 'NG', currency: 'NGN' } as const;

const INPUT: CreateGoPaymentInput = {
  providerOrderId: 'UK-23092026-1',
  amountKobo: 2_000_000,
  payer: {
    name: 'Adaeze Nwosu',
    email: 'adaeze.nwosu@example.ng',
    phone: '08031234567',
    document: '12345678901',
    document_type: 'NIN',
    user_reference: 'UK-23092026-1',
  },
  notificationUrl: 'https://uniquekitchen.ng/api/webhooks/dlocal',
  successUrl: 'https://uniquekitchen.ng/orders/UK-23092026-1/pay/return',
  backUrl: 'https://uniquekitchen.ng/orders/UK-23092026-1/pay',
  description: 'Unique Kitchen order UK-23092026-1',
};

/**
 * The sandbox response for a freshly created payment, field for field.
 *
 * The field set and the checkout host are exactly what the sandbox returned on
 * 2026-10-11 (docs/DLOCAL-GO-VERIFIED.md §3). The token in the URL is a
 * placeholder: a real one is a working link to a real sandbox checkout, and
 * there is no reason for one to live in a test fixture.
 */
const SANDBOX_RESPONSE = {
  id: 'DP-271183',
  amount: 20000,
  currency: 'NGN',
  balance_currency: 'NGN',
  country: 'NG',
  description: 'Unique Kitchen order UK-23092026-1',
  created_date: '2026-10-11T11:18:31',
  status: 'PENDING',
  status_detail: 'CREATED',
  order_id: 'UK-23092026-1',
  notification_url: 'https://uniquekitchen.ng/api/webhooks/dlocal',
  success_url: 'https://uniquekitchen.ng/orders/UK-23092026-1/pay/return',
  back_url: 'https://uniquekitchen.ng/orders/UK-23092026-1/pay',
  redirect_url: 'https://checkout-sbx.dlocalgo.com/validate/zztestCHECKOUTTOKEN0000000000000',
  merchant_checkout_token: 'zztestCHECKOUTTOKEN0000000000000',
  direct: false,
  payer: { first_name: 'Adaeze', last_name: 'Nwosu', email: 'adaeze.nwosu@example.ng', document_country: 'NG' },
  taxes: [],
};

describe('buildGoPaymentBody', () => {
  it('sends the amount in major units, not kobo', () => {
    // ₦20,000 is 2,000,000 kobo. Sending kobo would ask the provider to charge
    // ₦2 million — the single most expensive units bug available here.
    expect(buildGoPaymentBody(INPUT, NG).amount).toBe(20_000);
  });

  it('keeps sub-naira precision at the boundary', () => {
    expect(buildGoPaymentBody({ ...INPUT, amountKobo: 205_050 }, NG).amount).toBe(2050.5);
  });

  it('sends NG and NGN', () => {
    const body = buildGoPaymentBody(INPUT, NG);
    expect(body.country).toBe('NG');
    expect(body.currency).toBe('NGN');
  });

  it('puts our order key in order_id, retry suffix and all', () => {
    expect(buildGoPaymentBody(INPUT, NG).order_id).toBe('UK-23092026-1');
    expect(
      buildGoPaymentBody({ ...INPUT, providerOrderId: 'UK-23092026-1-R2' }, NG).order_id,
    ).toBe('UK-23092026-1-R2');
  });

  it('sends the notification, success and back URLs we were given', () => {
    const body = buildGoPaymentBody(INPUT, NG);
    expect(body.notification_url).toBe('https://uniquekitchen.ng/api/webhooks/dlocal');
    expect(body.success_url).toBe('https://uniquekitchen.ng/orders/UK-23092026-1/pay/return');
    expect(body.back_url).toBe('https://uniquekitchen.ng/orders/UK-23092026-1/pay');
  });

  it("sends Nigeria's documented payer document type", () => {
    const body = buildGoPaymentBody(INPUT, NG);
    expect(body.payer.document).toBe('12345678901');
    expect(body.payer.document_type).toBe('NIN');
  });

  it('omits the document entirely when one half is missing', () => {
    // A document type with no document is not a documented combination, and a
    // placeholder document is worse than none: it is indistinguishable from a
    // real one in the provider's records.
    const withoutDocument = buildGoPaymentBody(
      { ...INPUT, payer: { ...INPUT.payer, document: undefined } },
      NG,
    );
    expect(withoutDocument.payer.document).toBeUndefined();
    expect(withoutDocument.payer.document_type).toBeUndefined();
  });

  it('sends no field it was not given', () => {
    const minimal = buildGoPaymentBody(
      {
        ...INPUT,
        description: undefined,
        payer: { name: 'A Buyer', email: 'buyer@example.ng' },
      },
      NG,
    );
    expect(Object.keys(minimal).sort()).toEqual(
      ['amount', 'back_url', 'country', 'currency', 'notification_url', 'order_id', 'payer', 'success_url'].sort(),
    );
    expect(Object.keys(minimal.payer).sort()).toEqual(['email', 'name']);
  });

  it('truncates an over-long description rather than failing a payment', () => {
    const body = buildGoPaymentBody({ ...INPUT, description: 'x'.repeat(300) }, NG);
    expect(body.description).toHaveLength(100);
  });

  it('refuses a non-positive amount', () => {
    // Zero reaches the provider as a confusing refusal; a negative one is a
    // bug in our own pricing. Neither is sent.
    expect(() => buildGoPaymentBody({ ...INPUT, amountKobo: 0 }, NG)).toThrow(DlocalGoRequestError);
    expect(() => buildGoPaymentBody({ ...INPUT, amountKobo: -2_000 }, NG)).toThrow(MoneyError);
  });

  it('refuses an amount that is not whole kobo', () => {
    expect(() => buildGoPaymentBody({ ...INPUT, amountKobo: 2_000.5 }, NG)).toThrow(MoneyError);
    expect(() => buildGoPaymentBody({ ...INPUT, amountKobo: Number.NaN }, NG)).toThrow(MoneyError);
  });

  it('refuses an order_id longer than the documented limit', () => {
    expect(() =>
      buildGoPaymentBody({ ...INPUT, providerOrderId: 'U'.repeat(GO_ORDER_ID_MAX_LENGTH + 1) }, NG),
    ).toThrow(DlocalGoRequestError);
    // Truncating would break the only link back to our reservation.
    expect(
      buildGoPaymentBody({ ...INPUT, providerOrderId: 'U'.repeat(GO_ORDER_ID_MAX_LENGTH) }, NG).order_id,
    ).toHaveLength(GO_ORDER_ID_MAX_LENGTH);
  });
});

describe('goPaymentSchema', () => {
  it('accepts the sandbox response and keeps fields we do not act on', () => {
    const parsed = goPaymentSchema.parse(SANDBOX_RESPONSE);
    expect(parsed.id).toBe('DP-271183');
    expect(parsed.status_detail).toBe('CREATED');
    expect(parsed.direct).toBe(false);
    // Passthrough: evidence we do not read is still evidence.
    expect((parsed as Record<string, unknown>).balance_currency).toBe('NGN');
  });

  it('rejects a response without the fields decisions are made from', () => {
    for (const missing of ['id', 'amount', 'currency', 'status', 'order_id']) {
      const body: Record<string, unknown> = { ...SANDBOX_RESPONSE };
      delete body[missing];
      expect(() => goPaymentSchema.parse(body)).toThrow();
    }
  });

  it('rejects an amount sent as a string', () => {
    // "20000" and 20000 are not the same evidence, and a coerced schema would
    // hide a provider change behind a successful parse.
    expect(() => goPaymentSchema.parse({ ...SANDBOX_RESPONSE, amount: '20000' })).toThrow();
  });

  it('rejects an empty id or order_id', () => {
    expect(() => goPaymentSchema.parse({ ...SANDBOX_RESPONSE, id: '' })).toThrow();
    expect(() => goPaymentSchema.parse({ ...SANDBOX_RESPONSE, order_id: '' })).toThrow();
  });
});

describe('goNotificationSchema', () => {
  it('accepts the documented body', () => {
    expect(goNotificationSchema.parse({ payment_id: 'DP-283' }).payment_id).toBe('DP-283');
  });

  it('rejects a body with no payment id, or a useless one', () => {
    for (const body of [{}, { payment_id: '' }, { payment_id: 42 }, { payment_id: null }, { id: 'DP-283' }]) {
      expect(goNotificationSchema.safeParse(body).success).toBe(false);
    }
  });

  it('rejects an absurdly long payment id', () => {
    expect(goNotificationSchema.safeParse({ payment_id: 'D'.repeat(201) }).success).toBe(false);
  });
});

describe('mentionsGoRefund', () => {
  it('spots a refund-shaped body before anything reads a payment id from it', () => {
    expect(mentionsGoRefund({ payment_id: 'DP-283', refund_id: 'RF-1' })).toBe(true);
    expect(mentionsGoRefund({ refund: { id: 'RF-1' } })).toBe(true);
    expect(mentionsGoRefund({ Refund_Id: 'RF-1' })).toBe(true);
  });

  it('leaves an ordinary payment notification alone', () => {
    expect(mentionsGoRefund({ payment_id: 'DP-283' })).toBe(false);
    expect(mentionsGoRefund(null)).toBe(false);
    expect(mentionsGoRefund('refund')).toBe(false);
  });
});

describe('isGoCheckoutUrl', () => {
  it('accepts the sandbox checkout host this integration was verified against', () => {
    expect(isGoCheckoutUrl(SANDBOX_RESPONSE.redirect_url)).toBe(true);
  });

  it('accepts the apex domain and other subdomains', () => {
    expect(isGoCheckoutUrl('https://dlocalgo.com/validate/abc')).toBe(true);
    expect(isGoCheckoutUrl('https://checkout.dlocalgo.com/validate/abc')).toBe(true);
  });

  it('rejects a lookalike domain', () => {
    // The whole reason this is a host check and not a substring check.
    for (const url of [
      'https://dlocalgo.com.evil.ng/validate/abc',
      'https://evil-dlocalgo.com/validate/abc',
      'https://dlocalgo.evil.ng/validate/abc',
      'https://notdlocalgo.com/validate/abc',
    ]) {
      expect(isGoCheckoutUrl(url)).toBe(false);
    }
  });

  it('rejects plain HTTP and non-HTTP schemes', () => {
    expect(isGoCheckoutUrl('http://checkout-sbx.dlocalgo.com/validate/abc')).toBe(false);
    expect(isGoCheckoutUrl('javascript:alert(1)')).toBe(false);
    expect(isGoCheckoutUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
  });

  it('rejects embedded credentials, whichever side of the @ the real host is', () => {
    // Browsers render these confusingly and parsers disagree about them, so
    // neither form is accepted — not even the one whose host is genuinely the
    // checkout domain.
    expect(isGoCheckoutUrl('https://evil.ng@checkout-sbx.dlocalgo.com/validate/abc')).toBe(false);
    expect(isGoCheckoutUrl('https://user:pass@checkout-sbx.dlocalgo.com/x')).toBe(false);
    // And the one that only looks like it: the host here is evil.ng.
    expect(isGoCheckoutUrl('https://checkout-sbx.dlocalgo.com@evil.ng/validate/abc')).toBe(false);
  });

  it('rejects nothing, empty strings and unparseable values', () => {
    for (const value of [null, undefined, '', '   ', 'not a url', '/validate/abc']) {
      expect(isGoCheckoutUrl(value)).toBe(false);
    }
  });

  it('accepts an operator-listed host, exactly', () => {
    expect(isGoCheckoutUrl('https://pay.example.ng/x', ['pay.example.ng'])).toBe(true);
    expect(isGoCheckoutUrl('https://PAY.example.ng/x', ['pay.example.ng'])).toBe(true);
    expect(isGoCheckoutUrl('https://other.example.ng/x', ['pay.example.ng'])).toBe(false);
    // A listed host does not loosen the scheme requirement.
    expect(isGoCheckoutUrl('http://pay.example.ng/x', ['pay.example.ng'])).toBe(false);
  });
});

describe('Go status classification', () => {
  it('treats only PAID as paid', () => {
    expect(isGoPaidStatus('PAID')).toBe(true);
    for (const status of ['PENDING', 'REJECTED', 'CANCELLED', 'EXPIRED', 'AUTHORIZED', 'paid', '']) {
      expect(isGoPaidStatus(status)).toBe(false);
    }
  });

  it('treats the documented terminal failures as failures', () => {
    for (const status of ['REJECTED', 'CANCELLED', 'EXPIRED']) {
      expect(isGoFailedStatus(status)).toBe(true);
      expect(classifyGoStatus(status)).toBe('failed');
    }
  });

  it('treats PENDING as still in flight', () => {
    expect(isGoPendingStatus('PENDING')).toBe(true);
    expect(classifyGoStatus('PENDING')).toBe('pending');
  });

  it('classifies anything else as unknown, never as paid', () => {
    // A status the provider adds after this was written must not release goods.
    for (const status of ['AUTHORIZED', 'VERIFIED', 'SETTLED', 'COMPLETED', 'paid', 'Paid']) {
      expect(classifyGoStatus(status)).toBe('unknown');
    }
  });
});

describe('normaliseGoPayment', () => {
  const normalised = normaliseGoPayment(goPaymentSchema.parse(SANDBOX_RESPONSE));

  it('keeps the provider id and our order key apart', () => {
    expect(normalised.providerPaymentId).toBe('DP-271183');
    expect(normalised.merchantOrderId).toBe('UK-23092026-1');
  });

  it('converts the amount to kobo exactly once', () => {
    expect(normalised.amountKobo).toBe(2_000_000);
    expect(normalised.providerAmount).toBe(20000);
  });

  it('invents none of the payins fields Go does not return', () => {
    expect(normalised.statusCode).toBeNull();
    expect(normalised.paymentMethodFlow).toBeNull();
    expect(normalised.paymentMethodId).toBeNull();
    expect(normalised.bankTransfer).toBeNull();
  });

  it('reports an unusable amount as null rather than throwing', () => {
    // This runs inside a webhook. An exception there becomes a four-day
    // provider retry loop over a payload we will never accept; a null is a
    // mismatch the caller records and refuses to act on.
    for (const amount of [-1, Number.POSITIVE_INFINITY, 1e15]) {
      const payment = normaliseGoPayment({ ...SANDBOX_RESPONSE, amount } as never);
      expect(payment.amountKobo).toBeNull();
    }
  });

  it('builds an event key that changes when the meaning changes', () => {
    const paid = normaliseGoPayment(
      goPaymentSchema.parse({ ...SANDBOX_RESPONSE, status: 'PAID', status_detail: 'APPROVED' }),
    );
    expect(normalised.eventKey).not.toBe(paid.eventKey);
    // And not when it does not: a redelivery is the same key.
    expect(normaliseGoPayment(goPaymentSchema.parse(SANDBOX_RESPONSE)).eventKey).toBe(
      normalised.eventKey,
    );
  });

  it('carries a payload the event writer can sanitise', () => {
    // The payer's NIN is never ours to keep, and the shared sanitiser is what
    // makes `payment_events`' own promise true for Go as well as for payins.
    const sanitised = sanitiseProviderPayload({
      ...SANDBOX_RESPONSE,
      payer: { ...SANDBOX_RESPONSE.payer, document: '12345678901', document_type: 'NIN' },
    });
    const payer = sanitised.payer as Record<string, unknown>;
    expect(payer.document).toBeUndefined();
    expect(payer.document_type).toBeUndefined();
    expect(payer.email).toBe('adaeze.nwosu@example.ng');
  });
});

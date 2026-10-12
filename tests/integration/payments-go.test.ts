/**
 * The dLocal Go payment lifecycle, against a real database.
 *
 * The mock sits at exactly one place: `dlocalGoCall`, the function that
 * performs the HTTP request. Everything above it is the real thing — the real
 * request builder, the real Zod validation of Go's response shape, the real
 * HMAC verification of notifications, the real redirect validation, the real
 * state machine, the real constraints. A test that stubbed `createGoPayment`
 * would prove only that the test can call its own stub.
 *
 * The payins client is mocked too, and asserted *never to be called*. That is
 * not paranoia: routing a Go payment through the payins API — for creation, for
 * a status read, or for a refund — is the specific failure this integration has
 * to make impossible, and the only way to prove a call did not happen is to
 * watch the seam it would have gone through.
 *
 * What is asserted here is what the business cannot survive getting wrong:
 * money recognised that did not arrive, money that arrived and was not
 * recognised, one customer charged twice, or stock sold twice.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { sessionSecret } from '@/lib/config';
import { query, queryMaybe, queryOne } from '@/lib/db';
import { verifyPaymentReturnToken } from '@/lib/payment-return-token';
import { EMAIL_TEMPLATE } from '@/lib/email';
import { addToCart, getOrCreateCartId } from '@/server/cart';
import { createOrder, type CreateOrderInput } from '@/server/orders';
import type { CartOwner } from '@/server/session';

vi.mock('@/server/dlocal/go-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/dlocal/go-client')>();
  return { ...actual, dlocalGoCall: vi.fn() };
});

vi.mock('@/server/dlocal/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/dlocal/client')>();
  return { ...actual, dlocalCall: vi.fn() };
});

const { dlocalGoCall, DlocalGoApiError, DlocalGoTransportError } = await import(
  '@/server/dlocal/go-client'
);
const { dlocalCall } = await import('@/server/dlocal/client');
const { dlocalGoAuthorization, dlocalGoSignature } = await import('@/server/dlocal/go-signature');
const {
  expireStalePayments,
  handleNotification,
  latestPayment,
  paymentRedirectTarget,
  providerOrderIdFor,
  refreshPaymentFromProvider,
  startPayment,
} = await import('@/server/payments');
const { startRefund } = await import('@/server/refunds');

const PREFIX = 'ZZTEST-GO';
const MARKER = 'ZZTEST-GO Buyer';
/** ₦20,000 — comfortably above the provider's NGN minimum (code 5016). */
const PRICE_KOBO = 2_000_000;

const API_KEY = 'zztest-go-api-key';
const SECRET = 'zztest-go-secret-key';
const NIN = '12345678901';

const CHECKOUT_URL = 'https://checkout-sbx.dlocalgo.com/validate/zztestTOKEN0000000000000000';

let categoryId: string;
let productId: string;

const call = vi.mocked(dlocalGoCall);
const payinsCall = vi.mocked(dlocalCall);

/**
 * The provider payment id the double will issue for a given order key.
 *
 * Derived rather than random so a test can name the id it is about to be given
 * without first fishing it out of the mock. Real `DP-…` ids are opaque, and
 * nothing in the application derives anything from their shape.
 */
function goPaymentId(orderId: string): string {
  return `DP-${orderId.replace(/[^A-Za-z0-9]/g, '')}`;
}

/** A Go payment object in the shape the sandbox actually returns. */
function goPayment(
  orderId: string,
  amountNaira: number,
  over: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: goPaymentId(orderId),
    amount: amountNaira,
    currency: 'NGN',
    balance_currency: 'NGN',
    country: 'NG',
    description: `Unique Kitchen order ${orderId}`,
    created_date: '2026-10-11T11:18:31',
    status: 'PENDING',
    status_detail: 'CREATED',
    order_id: orderId,
    notification_url: 'http://localhost:3000/api/webhooks/dlocal',
    success_url: `http://localhost:3000/orders/${orderId}/pay/return`,
    back_url: `http://localhost:3000/orders/${orderId}/pay`,
    redirect_url: CHECKOUT_URL,
    merchant_checkout_token: 'zztestTOKEN0000000000000000',
    direct: false,
    payer: { first_name: 'ZZTEST', last_name: 'Buyer', email: 'buyer@example.test', document_country: 'NG' },
    taxes: [],
    ...over,
  };
}

function respond(data: Record<string, unknown>) {
  return { data, status: 200, environment: 'sandbox' as const };
}

interface Provider {
  /** Every payment the double has created, oldest first. */
  created: Record<string, unknown>[];
  /** The payment the most recent creation issued. */
  latest(): Record<string, unknown>;
  /** Change what `GET /v1/payments/{id}` will say about a payment next. */
  put(paymentId: string, changes: Record<string, unknown>): void;
  /** Teach the double about a payment it did not create. */
  add(payment: Record<string, unknown>): void;
}

/**
 * A provider double that behaves like the API rather than like a fixture.
 *
 * Three real behaviours are modelled, and each one is load-bearing for a test
 * in this file:
 *
 *  - a creation **echoes the request**: the `order_id` and `amount` in the
 *    response are the ones that were sent. A double that returned a canned
 *    object would hide every id-mismatch check in `recordProviderPayment`,
 *    because the canned `order_id` would never match a retry's suffixed key.
 *  - a repeated `order_id` is refused with code 5009, as the sandbox does.
 *  - `GET /v1/payments/{id}` 404s with code 4000 for an id it has not issued,
 *    which is what makes the forged-notification test meaningful.
 */
function mockProvider(over: Record<string, unknown> = {}): Provider {
  const known = new Map<string, Record<string, unknown>>();
  const created: Record<string, unknown>[] = [];
  const createdOrderIds = new Set<string>();

  call.mockImplementation(async (options) => {
    if (options.method === 'POST' && options.path === '/v1/payments') {
      const body = options.body as { order_id: string; amount: number };
      if (createdOrderIds.has(body.order_id)) {
        // The provider's own duplicate guard, code 5009 — verified in sandbox.
        throw new DlocalGoApiError({
          status: 400,
          code: 5009,
          detail: 'dLocal Go responded 400 code 5009 Order id is duplicated.',
        });
      }
      createdOrderIds.add(body.order_id);
      const payment = goPayment(body.order_id, body.amount, over);
      known.set(String(payment.id), payment);
      created.push(payment);
      return respond(payment);
    }

    if (options.method === 'GET' && options.path.startsWith('/v1/payments/')) {
      const id = decodeURIComponent(options.path.slice('/v1/payments/'.length));
      const payment = known.get(id);
      if (!payment) {
        throw new DlocalGoApiError({
          status: 404,
          code: 4000,
          detail: 'dLocal Go responded 404 code 4000 Payment not found.',
        });
      }
      return respond(payment);
    }

    throw new Error(`unexpected provider call: ${options.method} ${options.path}`);
  });

  return {
    created,
    latest() {
      const payment = created[created.length - 1];
      if (!payment) throw new Error('mockProvider: no payment has been created');
      return payment;
    },
    put(paymentId, changes) {
      const payment = known.get(paymentId);
      if (!payment) throw new Error(`mockProvider: unknown payment ${paymentId}`);
      known.set(paymentId, { ...payment, ...changes });
    },
    add(payment) {
      known.set(String(payment.id), payment);
    },
  };
}

/** Sign a notification body the way dLocal Go does, so the real verifier runs. */
function signedNotification(rawBody: string) {
  return {
    rawBody,
    date: null,
    authorization: dlocalGoAuthorization(
      dlocalGoSignature({ apiKey: API_KEY, rawBody, secretKey: SECRET }),
    ),
  };
}

function notificationFor(paymentId: string) {
  return signedNotification(JSON.stringify({ payment_id: paymentId }));
}

async function makeOrder(): Promise<{ orderNumber: string; orderId: string; totalNaira: number }> {
  const owner: CartOwner = { kind: 'guest', cartToken: crypto.randomUUID() };
  const added = await addToCart(owner, { productId, variantId: null, quantity: 1 });
  if (!added.ok) throw new Error(`fixture setup failed: ${added.message}`);
  const cartId = await getOrCreateCartId(owner);

  const result = await createOrder({
    cartId,
    ownerKey: `guest:${owner.cartToken}`,
    userId: null,
    contactName: MARKER,
    contactEmail: `${crypto.randomUUID()}@example.test`,
    contactPhone: '+2348012345678',
    deliveryAddress: {
      fullName: MARKER,
      phone: '+2348012345678',
      street: '14 Adeola Odeku Street',
      area: 'Victoria Island',
      city: 'Lagos',
      state: 'Lagos',
      postalCode: '',
      country: 'NG',
    },
    saveAddress: false,
    idempotencyKey: crypto.randomUUID(),
  } as CreateOrderInput);

  if (!result.ok) throw new Error(`fixture setup failed: ${result.reason}`);
  return {
    orderNumber: result.order.orderNumber,
    orderId: result.order.id,
    totalNaira: result.order.totalKobo / 100,
  };
}

async function orderState(orderNumber: string) {
  return queryOne<{ payment_state: string; fulfilment_state: string; paid_at: Date | null }>(
    `SELECT payment_state, fulfilment_state, paid_at FROM orders WHERE order_number = $1`,
    [orderNumber],
  );
}

async function paymentRow(orderNumber: string) {
  return queryOne<{
    id: string;
    provider: string;
    provider_payment_id: string | null;
    provider_order_id: string;
    state: string;
    environment: string;
    redirect_url: string | null;
    provider_status: string | null;
    provider_status_code: string | null;
    provider_status_detail: string | null;
  }>(
    `SELECT p.id, p.provider, p.provider_payment_id, p.provider_order_id, p.state, p.environment,
            p.redirect_url, p.provider_status, p.provider_status_code, p.provider_status_detail
       FROM payments p JOIN orders o ON o.id = p.order_id
      WHERE o.order_number = $1
      ORDER BY p.attempt DESC LIMIT 1`,
    [orderNumber],
  );
}

async function stock(): Promise<{ quantity: number; reserved: number }> {
  return queryOne<{ quantity: number; reserved: number }>(
    `SELECT quantity, reserved FROM inventory WHERE product_id = $1`,
    [productId],
  );
}

async function eventTypes(paymentId: string): Promise<string[]> {
  const rows = await query<{ event_type: string }>(
    `SELECT event_type FROM payment_events WHERE payment_id = $1 ORDER BY processed_at`,
    [paymentId],
  );
  return rows.map((row) => row.event_type);
}

async function emailCount(template: string, orderNumber: string): Promise<number> {
  // `notifications` carries the order number in its payload rather than as a
  // column, so that a queued message survives an order being deleted.
  const rows = await query<{ count: string }>(
    `SELECT count(*)::text AS count FROM notifications
      WHERE template = $2 AND payload->>'orderNumber' = $1`,
    [orderNumber, template],
  );
  return Number(rows[0]?.count ?? '0');
}

/**
 * Open a Go payment for a fresh order.
 *
 * Almost every test below needs the same three steps — an order, a provider
 * double, a successful creation — and then needs to know which payment the
 * provider issued. Doing it in one place keeps each test's own setup down to
 * the thing it is actually testing.
 */
async function openPayment(over: Record<string, unknown> = {}): Promise<{
  orderNumber: string;
  orderId: string;
  totalNaira: number;
  provider: Provider;
  payment: Record<string, unknown>;
}> {
  const order = await makeOrder();
  const provider = mockProvider(over);
  const started = await startPayment({ orderNumber: order.orderNumber, nin: NIN });
  if (!started.ok) throw new Error(`fixture setup failed: ${started.reason} ${started.message}`);
  const payment = provider.created[provider.created.length - 1];
  if (!payment) throw new Error('fixture setup failed: the provider issued no payment');
  return { ...order, provider, payment };
}

/** Mark the provider's payment paid, as it would be once the customer pays. */
function markPaid(provider: Provider, payment: Record<string, unknown>): void {
  provider.put(String(payment.id), { status: 'PAID', status_detail: 'APPROVED' });
}

beforeAll(async () => {
  // An explicit selection, and a hermetic one: the payins credentials are
  // removed so that nothing in this file can reach them, and the Go
  // credentials are fakes so that nothing can reach the real sandbox.
  process.env.PAYMENT_PROVIDER = 'dlocal_go';
  process.env.DLOCAL_GO_API_KEY = API_KEY;
  process.env.DLOCAL_GO_SECRET_KEY = SECRET;
  process.env.DLOCAL_GO_ENVIRONMENT = 'sandbox';
  delete process.env.DLOCAL_GO_CHECKOUT_HOSTS;
  delete process.env.DLOCAL_X_LOGIN;
  delete process.env.DLOCAL_TRANS_KEY;
  delete process.env.DLOCAL_SECRET_KEY;

  await cleanup();

  const category = await queryOne<{ id: string }>(
    `INSERT INTO categories (name, slug) VALUES ($1, $2) RETURNING id`,
    [`Test ${PREFIX}`, PREFIX.toLowerCase()],
  );
  categoryId = category.id;

  const product = await queryOne<{ id: string }>(
    `INSERT INTO products (sku, name, slug, category_id, price_kobo, status, published_at)
     VALUES ($1, $2, $3, $4, $5, 'PUBLISHED', now()) RETURNING id`,
    [`${PREFIX}-ITEM`, 'Test Go payable item', `${PREFIX.toLowerCase()}-item`, categoryId, PRICE_KOBO],
  );
  productId = product.id;

  await query(
    `INSERT INTO inventory (product_id, variant_id, quantity, track_inventory)
     VALUES ($1, NULL, 500, true)`,
    [productId],
  );
});

beforeEach(() => {
  call.mockReset();
  payinsCall.mockReset();
});

async function cleanup(): Promise<void> {
  await query(
    `DELETE FROM refunds WHERE order_id IN (SELECT id FROM orders WHERE contact_name = $1)`,
    [MARKER],
  );
  await query(`DELETE FROM orders WHERE contact_name = $1`, [MARKER]);
  await query(
    `DELETE FROM carts WHERE id IN (
       SELECT ci.cart_id FROM cart_items ci JOIN products p ON p.id = ci.product_id
        WHERE p.sku LIKE $1)`,
    [`${PREFIX}%`],
  );
  await query(`DELETE FROM products WHERE sku LIKE $1`, [`${PREFIX}%`]);
  await query(`DELETE FROM categories WHERE slug = $1`, [PREFIX.toLowerCase()]);
}

afterAll(async () => {
  await cleanup();
  delete process.env.PAYMENT_PROVIDER;
  delete process.env.DLOCAL_GO_API_KEY;
  delete process.env.DLOCAL_GO_SECRET_KEY;
  delete process.env.DLOCAL_GO_ENVIRONMENT;
});

describe('startPayment through dLocal Go', () => {
  it('creates a Go payment and stores the provider it was opened with', async () => {
    const { orderNumber, totalNaira } = await makeOrder();
    mockProvider();

    const result = await startPayment({ orderNumber, nin: NIN });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.payment.provider).toBe('dlocal_go');
    expect(result.payment.attempt).toBe(1);
    expect(result.payment.providerOrderId).toBe(orderNumber);
    expect(result.payment.redirectUrl).toBe(CHECKOUT_URL);
    expect(result.payment.state).toBe('PROCESSING');

    const [sent] = call.mock.calls[0] ?? [];
    expect(sent?.method).toBe('POST');
    expect(sent?.path).toBe('/v1/payments');
    // A creation is never retried. See the go-client module header.
    expect(sent?.retryable ?? false).toBe(false);
    expect(sent?.body).toMatchObject({
      // The order's own total, in major units, from the reservation row.
      amount: totalNaira,
      currency: 'NGN',
      country: 'NG',
      order_id: orderNumber,
      notification_url: expect.stringContaining('/api/webhooks/dlocal'),
      success_url: expect.stringContaining(`/orders/${orderNumber}/pay/return`),
      back_url: expect.stringContaining(`/orders/${orderNumber}/pay`),
    });
    const sentBody = sent?.body as Record<string, unknown> | undefined;
    const successUrl = new URL(String(sentBody?.success_url ?? ''));
    const returnToken = successUrl.searchParams.get('rt');
    expect(successUrl.pathname).toBe(`/orders/${encodeURIComponent(orderNumber)}/pay/return`);
    expect(successUrl.searchParams.size).toBe(1);
    expect(returnToken).toBeTruthy();
    expect(
      verifyPaymentReturnToken(
        returnToken ?? '',
        result.payment.orderId,
        result.payment.id,
        sessionSecret(),
      ),
    ).toBe(true);

    // Nigeria's documented payer document type, and no payins-only fields.
    expect(sent?.body).toMatchObject({ payer: { document: NIN, document_type: 'NIN' } });
    expect(sent?.body).not.toHaveProperty('payment_method_flow');
    expect(sent?.body).not.toHaveProperty('payment_method_id');

    const row = await paymentRow(orderNumber);
    expect(row.provider).toBe('dlocal_go');
    expect(row.environment).toBe('sandbox');
    expect(row.provider_status).toBe('PENDING');
    expect(row.provider_status_detail).toBe('CREATED');
    // Go returns no status code, and we do not invent one.
    expect(row.provider_status_code).toBeNull();

    // The payins client was never touched.
    expect(payinsCall).not.toHaveBeenCalled();
    expect((await orderState(orderNumber)).payment_state).toBe('PROCESSING');
  });

  it('omits the payer document when no NIN is held', async () => {
    // A placeholder NIN is worse than none: in the provider's records it is
    // indistinguishable from a real one.
    const { orderNumber } = await makeOrder();
    mockProvider();

    await startPayment({ orderNumber });

    const body = (call.mock.calls[0]?.[0]?.body ?? {}) as { payer: Record<string, unknown> };
    expect(body.payer.document).toBeUndefined();
    expect(body.payer.document_type).toBeUndefined();
  });

  it('hands the checkout a redirect target it will accept', async () => {
    const { orderNumber } = await makeOrder();
    mockProvider();

    const result = await startPayment({ orderNumber, nin: NIN });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // What the server action actually redirects to.
    expect(paymentRedirectTarget(result.payment)).toBe(CHECKOUT_URL);
  });

  it('stores no redirect_url from outside the checkout domain', async () => {
    // The payment is real and is still recorded — it may yet be paid — but
    // nobody is sent to a host the provider's checkout does not live on, and
    // the attempt is auditable.
    const { orderNumber } = await makeOrder();
    mockProvider({ redirect_url: 'https://checkout.evil.ng/validate/abc' });

    const result = await startPayment({ orderNumber, nin: NIN });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.payment.redirectUrl).toBeNull();
    // Which is what the action refuses to redirect to.
    expect(paymentRedirectTarget(result.payment)).toBeNull();

    const row = await paymentRow(orderNumber);
    expect(row.redirect_url).toBeNull();
    expect(row.provider_payment_id).not.toBeNull();

    const audit = await queryMaybe<{ action: string }>(
      `SELECT action FROM audit_logs WHERE entity_id = $1 AND action = 'payment.redirect_rejected'`,
      [row.id],
    );
    expect(audit).not.toBeNull();
  });

  it('reuses the live payment instead of opening a second one', async () => {
    const { orderNumber, orderId } = await makeOrder();
    mockProvider();
    await startPayment({ orderNumber, nin: NIN });

    const second = await startPayment({ orderNumber, nin: NIN });

    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.reused).toBe(true);
    expect(call).toHaveBeenCalledTimes(1);

    const rows = await query(`SELECT id FROM payments WHERE order_id = $1`, [orderId]);
    expect(rows).toHaveLength(1);
  });

  it('never opens two payments for one order, even under a concurrent press', async () => {
    const { orderNumber, orderId } = await makeOrder();
    mockProvider();

    const results = await Promise.all([
      startPayment({ orderNumber, nin: NIN }),
      startPayment({ orderNumber, nin: NIN }),
      startPayment({ orderNumber, nin: NIN }),
    ]);

    // At least one press must succeed, and a press that loses the race is told
    // to look again rather than being handed a second payment. What must never
    // happen is two creations — that is one customer charged twice.
    expect(results.some((r) => r.ok)).toBe(true);
    const rows = await query<{ id: string }>(`SELECT id FROM payments WHERE order_id = $1`, [orderId]);
    expect(rows).toHaveLength(1);
    expect(call.mock.calls.filter(([o]) => o.method === 'POST')).toHaveLength(1);
  });

  it('suffixes the key on a retry after a terminal failure', async () => {
    const { orderNumber, orderId, provider, payment } = await openPayment();

    // The provider rejects it, and tells us so.
    provider.put(String(payment.id), { status: 'REJECTED', status_detail: 'REJECTED_BY_BANK' });
    await handleNotification(notificationFor(String(payment.id)));
    expect((await orderState(orderNumber)).payment_state).toBe('FAILED');

    const retry = await startPayment({ orderNumber, nin: NIN });
    expect(retry.ok).toBe(true);
    if (!retry.ok) return;
    expect(retry.payment.attempt).toBe(2);
    expect(retry.payment.providerOrderId).toBe(providerOrderIdFor(orderNumber, 2));
    // A fresh key, because the provider refuses a repeated one (code 5009).
    expect(retry.payment.providerOrderId).not.toBe(orderNumber);

    const rows = await query(`SELECT id FROM payments WHERE order_id = $1`, [orderId]);
    expect(rows).toHaveLength(2);
  });
});

describe('a creation whose outcome is unknown', () => {
  it('does not re-send the POST after a transport failure, now or later', async () => {
    // The rule that matters most in this file. Go documents no lookup by
    // merchant order_id, so a lost response cannot be resolved by asking —
    // and re-sending is how a customer gets charged twice.
    const { orderNumber } = await makeOrder();
    call.mockImplementation(async () => {
      throw new DlocalGoTransportError('dLocal Go POST /v1/payments did not complete', 1);
    });

    const first = await startPayment({ orderNumber, nin: NIN });
    expect(first.ok).toBe(false);
    if (first.ok) return;
    expect(first.reason).toBe('PROVIDER_AMBIGUOUS');
    // And it does not tell the customer to try again, because trying again
    // cannot help: the next press will not re-send either.
    expect(first.message).not.toContain('try again');

    const row = await paymentRow(orderNumber);
    expect(row.state).toBe('PENDING');
    expect(row.provider_payment_id).toBeNull();
    expect(await eventTypes(row.id)).toContain('payment.create_ambiguous');

    // A second press must not reach the provider at all.
    const second = await startPayment({ orderNumber, nin: NIN });
    expect(second.ok).toBe(false);
    if (second.ok) return;
    expect(second.reason).toBe('PROVIDER_AMBIGUOUS');
    expect(call.mock.calls.filter(([o]) => o.method === 'POST')).toHaveLength(1);
    expect((await orderState(orderNumber)).payment_state).toBe('PENDING');
  });

  it('treats a duplicated order id as evidence of a payment, not as a failure', async () => {
    const { orderNumber } = await makeOrder();
    call.mockImplementation(async () => {
      throw new DlocalGoApiError({
        status: 400,
        code: 5009,
        detail: 'dLocal Go responded 400 code 5009 Order id is duplicated.',
      });
    });

    const result = await startPayment({ orderNumber, nin: NIN });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('PROVIDER_AMBIGUOUS');

    const row = await paymentRow(orderNumber);
    // Not FAILED: a payment exists at the provider and may yet be paid.
    expect(row.state).toBe('PENDING');
    expect(await eventTypes(row.id)).toContain('payment.create_ambiguous');
  });

  it('treats a provider 5xx on creation as unknown, not as a refusal', async () => {
    // A server error in answer to a creation says nothing about whether the
    // payment was written before it failed to tell us.
    const { orderNumber } = await makeOrder();
    call.mockImplementation(async () => {
      throw new DlocalGoApiError({
        status: 502,
        code: null,
        detail: 'dLocal Go responded 502',
      });
    });

    const result = await startPayment({ orderNumber, nin: NIN });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('PROVIDER_AMBIGUOUS');

    const row = await paymentRow(orderNumber);
    expect(row.state).toBe('PENDING');
    expect(await eventTypes(row.id)).toContain('payment.create_ambiguous');
  });

  it('never fails a payment it merely could not read back', async () => {
    // The attempt already has a provider payment id — the customer closed the
    // tab and pressed Pay again. If the provider cannot answer, the attempt
    // must be left exactly as it is: there is no FAILED -> PAID edge in the
    // state machine, so closing it here would make a later payment
    // unrecordable.
    const { orderNumber } = await openPayment();
    await query(`UPDATE payments SET redirect_url = NULL WHERE provider_order_id = $1`, [
      orderNumber,
    ]);
    const before = await paymentRow(orderNumber);

    call.mockImplementation(async () => {
      throw new DlocalGoTransportError('unreachable', 3);
    });

    const result = await startPayment({ orderNumber, nin: NIN });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('PROVIDER_UNREACHABLE');

    const after = await paymentRow(orderNumber);
    expect(after.state).toBe(before.state);
    expect(after.provider_payment_id).toBe(before.provider_payment_id);
    expect(await eventTypes(after.id)).not.toContain('payment.create_failed');
  });

  it('closes the attempt when the provider refuses outright', async () => {
    const { orderNumber } = await makeOrder();
    call.mockImplementation(async () => {
      throw new DlocalGoApiError({
        status: 400,
        code: 5016,
        detail: 'dLocal Go responded 400 code 5016 Amount to low.',
      });
    });

    const result = await startPayment({ orderNumber, nin: NIN });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('PROVIDER_ERROR');
    expect(result.message).toContain('amount this small');

    const row = await paymentRow(orderNumber);
    // An answer, so the reservation closes and a retry may open a fresh one.
    expect(row.state).toBe('FAILED');
    expect(await eventTypes(row.id)).toContain('payment.create_failed');
  });
});

describe('handleNotification for dLocal Go', () => {
  it('asks the provider, then marks the order paid and commits the stock', async () => {
    const before = await stock();
    const { orderNumber, provider, payment } = await openPayment();
    expect((await stock()).reserved).toBe(before.reserved + 1);

    // The customer pays. The notification says only which payment to look at.
    markPaid(provider, payment);
    const outcome = await handleNotification(notificationFor(String(payment.id)));

    expect(outcome).toEqual({ ok: true, status: 200, note: expect.stringContaining('PAID') });

    const order = await orderState(orderNumber);
    expect(order.payment_state).toBe('PAID');
    expect(order.fulfilment_state).toBe('CONFIRMED');
    expect(order.paid_at).not.toBeNull();

    // Reservation became a sale: reserved released, quantity decremented.
    const after = await stock();
    expect(after.reserved).toBe(before.reserved);
    expect(after.quantity).toBe(before.quantity - 1);

    expect(await emailCount(EMAIL_TEMPLATE.PAYMENT_SUCCEEDED, orderNumber)).toBe(1);
    expect(payinsCall).not.toHaveBeenCalled();
  });

  it('is idempotent across redeliveries', async () => {
    const before = await stock();
    const { orderNumber, provider, payment } = await openPayment();

    markPaid(provider, payment);
    const notification = notificationFor(String(payment.id));

    await handleNotification(notification);
    await handleNotification(notification);
    await handleNotification(notification);

    expect((await orderState(orderNumber)).payment_state).toBe('PAID');
    // One stock movement, one email, one SALE row — whatever the provider does.
    expect((await stock()).quantity).toBe(before.quantity - 1);
    expect(await emailCount(EMAIL_TEMPLATE.PAYMENT_SUCCEEDED, orderNumber)).toBe(1);

    const movements = await query(
      `SELECT id FROM inventory_movements WHERE order_id = (
         SELECT id FROM orders WHERE order_number = $1) AND reason = 'SALE'`,
      [orderNumber],
    );
    expect(movements).toHaveLength(1);
  });

  it('refuses an unsigned, missigned or malformed notification without asking the provider', async () => {
    const { orderNumber, payment } = await openPayment();
    const callsBefore = call.mock.calls.length;

    const rawBody = JSON.stringify({ payment_id: String(payment.id) });
    const forged = [
      { rawBody, date: null, authorization: null },
      { rawBody, date: null, authorization: `V2-HMAC-SHA256, Signature: ${'a'.repeat(64)}` },
      { rawBody, date: null, authorization: 'Bearer whatever' },
      {
        rawBody,
        date: null,
        // Signed with the wrong secret.
        authorization: dlocalGoAuthorization(
          dlocalGoSignature({ apiKey: API_KEY, rawBody, secretKey: 'attacker-secret' }),
        ),
      },
      {
        rawBody,
        date: null,
        // Signed over a different body than the one sent.
        authorization: dlocalGoAuthorization(
          dlocalGoSignature({
            apiKey: API_KEY,
            rawBody: '{"payment_id":"DP-other"}',
            secretKey: SECRET,
          }),
        ),
      },
    ];

    for (const attempt of forged) {
      const outcome = await handleNotification(attempt);
      expect(outcome).toEqual({ ok: false, status: 401, note: 'Signature verification failed.' });
    }

    // Nothing was asked of the provider, and nothing moved.
    expect(call.mock.calls.length).toBe(callsBefore);
    expect((await orderState(orderNumber)).payment_state).toBe('PROCESSING');
  });

  it('verifies the exact bytes received, not a re-serialised equivalent', async () => {
    const { orderNumber, provider, payment } = await openPayment();
    markPaid(provider, payment);

    // Spacing a provider is free to use, and `JSON.stringify` never produces.
    const asSent = `{ "payment_id" : "${String(payment.id)}" }`;
    expect(JSON.stringify(JSON.parse(asSent))).not.toBe(asSent);

    const outcome = await handleNotification(signedNotification(asSent));
    expect(outcome.ok).toBe(true);
    expect((await orderState(orderNumber)).payment_state).toBe('PAID');
  });

  it('cannot be used to invent a payment with a forged id', async () => {
    const { orderNumber } = await openPayment();

    // Correctly signed — an attacker who held the secret would not need this —
    // but naming a payment the provider has never heard of.
    const outcome = await handleNotification(notificationFor('DP-000000000'));

    expect(outcome).toEqual({
      ok: false,
      status: 404,
      note: 'No such payment at the provider.',
    });
    expect((await orderState(orderNumber)).payment_state).toBe('PROCESSING');
  });

  it('cannot move an order using a payment that belongs to another one', async () => {
    const mine = await openPayment();
    const theirs = await makeOrder();

    // A paid payment whose order_id is an order we never opened a payment for.
    const stranger = goPayment(theirs.orderNumber, theirs.totalNaira, {
      id: 'DP-stranger',
      status: 'PAID',
      status_detail: 'APPROVED',
    });
    mine.provider.add(stranger);

    const outcome = await handleNotification(notificationFor('DP-stranger'));

    expect(outcome.ok).toBe(false);
    expect(outcome.status).toBe(404);
    expect((await orderState(mine.orderNumber)).payment_state).toBe('PROCESSING');
    expect((await orderState(theirs.orderNumber)).payment_state).toBe('PENDING');
  });

  it('will not mark an order paid on a mismatched order id, amount or currency', async () => {
    for (const [field, override] of [
      ['order_id', { order_id: 'UK-01012000-999' }],
      ['amount', { amount: 1 }],
      ['currency', { currency: 'USD' }],
    ] as const) {
      const { orderNumber, provider, payment } = await openPayment();

      provider.put(String(payment.id), { status: 'PAID', status_detail: 'APPROVED', ...override });

      const outcome = await handleNotification(notificationFor(String(payment.id)));

      // Recorded as evidence, deliberately not applied.
      expect(outcome.status).toBe(200);
      expect(outcome.note).toContain('not applied');
      expect((await orderState(orderNumber)).payment_state, `${field} must not pay the order`).toBe(
        'PROCESSING',
      );

      const row = await paymentRow(orderNumber);
      expect(row.state).toBe('PROCESSING');
      const types = await eventTypes(row.id);
      expect(types.some((type) => type.endsWith('mismatch'))).toBe(true);
    }
  });

  it('never pays an order on a status it does not recognise', async () => {
    const { orderNumber, provider, payment } = await openPayment();

    for (const status of ['AUTHORIZED', 'SETTLED', 'paid', 'COMPLETED']) {
      provider.put(String(payment.id), { status, status_detail: status });
      const outcome = await handleNotification(notificationFor(String(payment.id)));
      expect(outcome.ok).toBe(true);
      expect((await orderState(orderNumber)).payment_state, `${status} must not pay`).toBe(
        'PROCESSING',
      );
    }

    // And the real thing still works afterwards.
    markPaid(provider, payment);
    await handleNotification(notificationFor(String(payment.id)));
    expect((await orderState(orderNumber)).payment_state).toBe('PAID');
  });

  it('records a documented terminal failure as a failure', async () => {
    const before = await stock();
    const { orderNumber, provider, payment } = await openPayment();

    provider.put(String(payment.id), { status: 'REJECTED', status_detail: 'REJECTED' });
    await handleNotification(notificationFor(String(payment.id)));

    expect((await orderState(orderNumber)).payment_state).toBe('FAILED');
    // The reservation is held for a retry; the sweep releases it later.
    expect((await stock()).reserved).toBe(before.reserved + 1);
    expect((await stock()).quantity).toBe(before.quantity);
  });

  it('cannot regress an order that is already paid', async () => {
    const { orderNumber, provider, payment } = await openPayment();

    markPaid(provider, payment);
    await handleNotification(notificationFor(String(payment.id)));
    expect((await orderState(orderNumber)).payment_state).toBe('PAID');

    // A late REJECTED, or a replayed older notification.
    provider.put(String(payment.id), { status: 'REJECTED', status_detail: 'REJECTED' });
    await handleNotification(notificationFor(String(payment.id)));

    expect((await orderState(orderNumber)).payment_state).toBe('PAID');
    expect((await paymentRow(orderNumber)).state).toBe('PAID');
  });

  it('refuses a refund-shaped Go notification instead of reading it as a payment', async () => {
    // `payment_id` is also how a payins *refund* notification is recognised,
    // so a Go payment notification reaching the refund path would be a payment
    // read as a refund. The provider fork and this check are what prevent it.
    const { orderNumber, payment } = await openPayment();
    const callsBefore = call.mock.calls.length;

    const outcome = await handleNotification(
      signedNotification(JSON.stringify({ payment_id: String(payment.id), refund_id: 'RF-1' })),
    );

    expect(outcome.ok).toBe(false);
    expect(outcome.status).toBe(400);
    expect(call.mock.calls.length).toBe(callsBefore);
    expect((await orderState(orderNumber)).payment_state).toBe('PROCESSING');
  });

  it('rejects a body that is not the documented shape', async () => {
    for (const body of ['{}', 'not json', '{"id":"DP-1"}', '{"payment_id":""}']) {
      const outcome = await handleNotification(signedNotification(body));
      expect(outcome.ok).toBe(false);
      expect(outcome.status).toBe(400);
    }
  });
});

describe('refreshPaymentFromProvider', () => {
  it('reads a Go payment back through the Go client only', async () => {
    const { orderNumber, provider, payment } = await openPayment();

    markPaid(provider, payment);
    const view = await refreshPaymentFromProvider(orderNumber);

    expect(view?.state).toBe('PAID');
    expect(view?.provider).toBe('dlocal_go');
    expect(
      call.mock.calls.some(
        ([o]) => o.method === 'GET' && o.path === `/v1/payments/${String(payment.id)}`,
      ),
    ).toBe(true);
    expect(payinsCall).not.toHaveBeenCalled();
    expect((await orderState(orderNumber)).payment_state).toBe('PAID');
  });

  it('falls back to the last known state when the provider is unreachable', async () => {
    const { orderNumber } = await openPayment();

    call.mockImplementation(async () => {
      throw new DlocalGoTransportError('unreachable', 3);
    });

    // The customer's return page must show what we know, not an error.
    const view = await refreshPaymentFromProvider(orderNumber);
    expect(view?.state).toBe('PROCESSING');
  });

  it('refuses to hand the UI a redirect it would not accept', async () => {
    const { orderNumber } = await openPayment();

    const view = await latestPayment(orderNumber);
    expect(view).not.toBeNull();
    if (view === null) return;

    expect(paymentRedirectTarget(view)).toBe(CHECKOUT_URL);
    // The same view with a foreign host is refused, whatever the row says.
    expect(
      paymentRedirectTarget({ ...view, redirectUrl: 'https://checkout.evil.ng/validate/abc' }),
    ).toBeNull();
    expect(paymentRedirectTarget({ ...view, redirectUrl: null })).toBeNull();
  });
});

describe('expireStalePayments with Go payments', () => {
  const laterThanEveryTtl = () => new Date(Date.now() + 96 * 3_600_000);

  // The sweep is global by design: it looks at every stale order, not only the
  // ones this file made. So each test starts from a database holding none of
  // its own leftovers and a known stock level.
  beforeEach(async () => {
    await query(
      `DELETE FROM refunds WHERE order_id IN (SELECT id FROM orders WHERE contact_name = $1)`,
      [MARKER],
    );
    await query(`DELETE FROM orders WHERE contact_name = $1`, [MARKER]);
    await query(`UPDATE inventory SET quantity = 500, reserved = 0 WHERE product_id = $1`, [
      productId,
    ]);
  });

  it('asks Go before expiring, and rescues an order that was paid', async () => {
    // The failure this guards against is the worst one available: a
    // notification that never arrived, turned by a sweep into a cancelled
    // order the customer has already paid for.
    const { orderNumber, provider, payment } = await openPayment();
    const before = await stock();
    markPaid(provider, payment);

    const result = await expireStalePayments(laterThanEveryTtl());

    expect(result.rescued).toBeGreaterThanOrEqual(1);
    expect((await orderState(orderNumber)).payment_state).toBe('PAID');
    expect((await stock()).quantity).toBe(before.quantity - 1);
  });

  it('leaves an order alone when Go cannot be reached', async () => {
    const { orderNumber } = await openPayment();
    const reserved = (await stock()).reserved;

    call.mockImplementation(async () => {
      throw new DlocalGoTransportError('unreachable', 3);
    });

    const result = await expireStalePayments(laterThanEveryTtl());

    expect(result.skipped).toBeGreaterThanOrEqual(1);
    expect(result.expired).toBe(0);
    expect((await orderState(orderNumber)).payment_state).toBe('PROCESSING');
    expect((await stock()).reserved).toBe(reserved);
  });

  it('leaves a creation of unknown outcome alone, indefinitely', async () => {
    // The order whose POST was never answered. It may be paid at the provider
    // and we cannot ask, so releasing its stock could oversell goods somebody
    // has already paid for.
    const { orderNumber } = await makeOrder();
    call.mockImplementation(async () => {
      throw new DlocalGoTransportError('did not complete', 1);
    });
    expect((await startPayment({ orderNumber, nin: NIN })).ok).toBe(false);
    const reserved = (await stock()).reserved;

    const result = await expireStalePayments(laterThanEveryTtl());

    expect(result.skipped).toBeGreaterThanOrEqual(1);
    expect(result.expired).toBe(0);
    expect((await orderState(orderNumber)).payment_state).toBe('PENDING');
    expect((await stock()).reserved).toBe(reserved);
    // And the sweep attempted no creation of its own.
    expect(call.mock.calls.filter(([o]) => o.method === 'POST')).toHaveLength(1);
  });

  it('still expires an order that never reached the provider at all', async () => {
    const before = await stock();
    const { orderNumber } = await makeOrder();

    const result = await expireStalePayments(laterThanEveryTtl());

    expect(result.expired).toBeGreaterThanOrEqual(1);
    expect((await orderState(orderNumber)).payment_state).toBe('EXPIRED');
    expect((await stock()).reserved).toBe(before.reserved);
    expect((await stock()).quantity).toBe(before.quantity);
  });

  it('records a late payment on an order the sweep had already expired', async () => {
    const { orderNumber, provider, payment } = await openPayment();

    // The sweep gives up on it: the provider says it is still pending.
    expect((await expireStalePayments(laterThanEveryTtl())).expired).toBeGreaterThanOrEqual(1);
    expect((await orderState(orderNumber)).payment_state).toBe('EXPIRED');

    // Then the money lands. Fact outranks our inference.
    markPaid(provider, payment);
    const outcome = await handleNotification(notificationFor(String(payment.id)));

    expect(outcome.ok).toBe(true);
    expect((await orderState(orderNumber)).payment_state).toBe('PAID');
  });
});

describe('refunds of Go payments', () => {
  it('refuses to refund a Go payment, and never calls the payins refund API', async () => {
    const { orderNumber, orderId, provider, payment } = await openPayment();
    markPaid(provider, payment);
    await handleNotification(notificationFor(String(payment.id)));
    expect((await orderState(orderNumber)).payment_state).toBe('PAID');

    const result = await startRefund({
      orderNumber,
      amountKobo: PRICE_KOBO,
      reason: 'Customer changed their mind',
      actor: { id: null, message: 'ZZTEST-GO refund attempt' },
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('PROVIDER_UNSUPPORTED');
    expect(result.message).toContain('dLocal Go');

    // Nothing was sent to payins, and no refund row was written: a `DP-…` id
    // must never reach `POST /refunds`.
    expect(payinsCall).not.toHaveBeenCalled();
    const refunds = await query(`SELECT id FROM refunds WHERE order_id = $1`, [orderId]);
    expect(refunds).toHaveLength(0);
    // The order is still simply paid.
    expect((await orderState(orderNumber)).payment_state).toBe('PAID');
  });
});

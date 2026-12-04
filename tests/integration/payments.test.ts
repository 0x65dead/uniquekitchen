/**
 * The payment lifecycle, against a real database.
 *
 * The mock sits at exactly one place: `paystackCall`, the function that
 * performs the HTTP request. Everything above it is the real thing — the
 * real request builder, the real Zod validation of Paystack's response
 * shapes, the real HMAC-SHA512 verification of webhooks, the real state
 * machine, the real constraints. A test that stubbed `initializeTransaction`
 * would prove only that the test can call its own stub.
 *
 * What is asserted here is what the business cannot survive getting wrong:
 * money recognised that did not arrive, money that arrived and was not
 * recognised, one customer charged twice, or stock sold twice.
 *
 * Two scenarios from the retired provider's suite are gone on purpose:
 * bank-transfer instructions with their own expiry window. Paystack's
 * standard checkout returns no transfer instructions and no second window,
 * so there is nothing to assert — the behaviour does not exist.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { sessionSecret } from '@/lib/config';
import { query, queryMaybe, queryOne } from '@/lib/db';
import { verifyPaymentReturnToken } from '@/lib/payment-return-token';
import { addToCart, getOrCreateCartId } from '@/server/cart';
import { createOrder, type CreateOrderInput } from '@/server/orders';
import type { CartOwner } from '@/server/session';

vi.mock('@/server/paystack/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/paystack/client')>();
  return { ...actual, paystackCall: vi.fn() };
});

const { paystackCall, PaystackApiError } = await import('@/server/paystack/client');
const { paystackSignature } = await import('@/server/paystack/signature');

/** Sign a webhook body the way Paystack does, so the real verifier runs. */
function signBody(rawBody: string): string {
  return paystackSignature(rawBody, SECRET);
}

function signBodyAs(rawBody: string, key: string): string {
  return paystackSignature(rawBody, key);
}
const { expireStalePayments, handleNotification, providerOrderIdFor, startPayment } =
  await import('@/server/payments');

const PREFIX = 'ZZTEST-PAY';
const MARKER = 'ZZTEST-PAY Buyer';
/** ₦20,000. */
const PRICE_KOBO = 2_000_000;

const SECRET = 'sk_test_zztest_secret_key';

let categoryId: string;
let productId: string;

const call = vi.mocked(paystackCall);

/** A Paystack transaction object in the shape their API actually returns. */
function providerTransaction(
  amountKobo: number,
  over: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 409_000_000 + Math.floor(Math.random() * 999_999),
    reference: '',
    amount: amountKobo,
    currency: 'NGN',
    status: 'pending',
    gateway_response: 'Pending',
    channel: 'card',
    paid_at: null,
    customer: { id: 1, email: 'buyer@example.test', customer_code: 'CUS_test' },
    ...over,
  };
}

function respond(data: unknown) {
  return { data, status: 200, environment: 'test' as const };
}

/**
 * A provider double that answers per endpoint and holds ONE transaction
 * whose state the test moves between calls.
 *
 * That statefulness is the point: the webhook handler never believes the
 * webhook body — it re-reads the transaction through verify — so the
 * double's verify answer is what a notification "means", and a test moves
 * a payment by changing the transaction and then delivering the webhook,
 * exactly as the real world does.
 */
let currentTx: Record<string, unknown> | null = null;

function mockProvider(transaction: Record<string, unknown>): void {
  currentTx = transaction;
  call.mockImplementation(async (options) => {
    if (options.method === 'POST' && options.path === '/transaction/initialize') {
      const body = options.body as { reference?: string };
      if (currentTx) currentTx.reference = body.reference ?? '';
      return respond({
        authorization_url: 'https://checkout.paystack.com/abc123',
        access_code: 'access_test',
        reference: body.reference ?? '',
      });
    }
    if (options.method === 'GET' && options.path.startsWith('/transaction/verify/')) {
      const reference = decodeURIComponent(options.path.slice('/transaction/verify/'.length));
      if (!currentTx || currentTx.reference !== reference) {
        throw new PaystackApiError({ status: 404, detail: 'Transaction not found' });
      }
      return respond(currentTx);
    }
    throw new Error(`unexpected provider call: ${options.method} ${options.path}`);
  });
}

/** Move the provider's transaction, then deliver the webhook that reports it. */
function moveTransaction(over: Record<string, unknown>): void {
  if (!currentTx) throw new Error('no transaction to move');
  Object.assign(currentTx, over);
}

function signedChargeEvent(reference: string, event = 'charge.success') {
  const rawBody = JSON.stringify({ event, data: { reference } });
  return { rawBody, signature: signBody(rawBody) };
}

async function makeOrder(): Promise<{
  orderNumber: string;
  orderId: string;
  /** The order's own total in kobo — what the provider must charge. */
  totalKobo: number;
}> {
  const owner: CartOwner = { kind: 'guest', cartToken: crypto.randomUUID() };
  const added = await addToCart(owner, { productId, variantId: null, quantity: 1 });
  if (!added.ok) throw new Error(`fixture setup failed: ${added.message}`);
  const cartId = await getOrCreateCartId(owner);

  const input = {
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
  } as CreateOrderInput;

  const result = await createOrder(input);
  if (!result.ok) throw new Error(`fixture setup failed: ${result.reason}`);
  return {
    orderNumber: result.order.orderNumber,
    orderId: result.order.id,
    totalKobo: result.order.totalKobo,
  };
}

async function orderState(orderNumber: string) {
  return queryOne<{ payment_state: string; fulfilment_state: string; paid_at: Date | null }>(
    `SELECT payment_state, fulfilment_state, paid_at FROM orders WHERE order_number = $1`,
    [orderNumber],
  );
}

async function stock(): Promise<{ quantity: number; reserved: number }> {
  return queryOne<{ quantity: number; reserved: number }>(
    `SELECT quantity, reserved FROM inventory WHERE product_id = $1`,
    [productId],
  );
}

beforeAll(async () => {
  process.env.PAYSTACK_SECRET_KEY = SECRET;
  delete process.env.PAYMENT_PROVIDER;

  await cleanup();

  const category = await queryOne<{ id: string }>(
    `INSERT INTO categories (name, slug) VALUES ($1, $2) RETURNING id`,
    [`Test ${PREFIX}`, PREFIX.toLowerCase()],
  );
  categoryId = category.id;

  const product = await queryOne<{ id: string }>(
    `INSERT INTO products (sku, name, slug, category_id, price_kobo, status, published_at)
     VALUES ($1, $2, $3, $4, $5, 'PUBLISHED', now()) RETURNING id`,
    [`${PREFIX}-ITEM`, 'Test payable item', `${PREFIX.toLowerCase()}-item`, categoryId, PRICE_KOBO],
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
  currentTx = null;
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
  delete process.env.PAYSTACK_SECRET_KEY;
});

describe('startPayment', () => {
  it('opens attempt 1 keyed by the order number', async () => {
    const { orderNumber, totalKobo } = await makeOrder();
    mockProvider(providerTransaction(totalKobo));

    const result = await startPayment({ orderNumber });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.reused).toBe(false);
    expect(result.payment.attempt).toBe(1);
    expect(result.payment.providerOrderId).toBe(orderNumber);
    expect(result.payment.redirectUrl).toBe('https://checkout.paystack.com/abc123');
    expect(result.payment.state).toBe('PENDING');

    // The provider must return to a scoped capability, not rely on a guest
    // session cookie or treat the redirect itself as payment confirmation.
    const callbackBody = call.mock.calls[0]?.[0]?.body as Record<string, unknown> | undefined;
    const callbackUrl = new URL(String(callbackBody?.callback_url ?? ''));
    const returnToken = callbackUrl.searchParams.get('rt');
    expect(callbackUrl.pathname).toBe(`/orders/${encodeURIComponent(orderNumber)}/pay/return`);
    expect(returnToken).toBeTruthy();
    expect(
      verifyPaymentReturnToken(
        returnToken ?? '',
        result.payment.orderId,
        result.payment.id,
        sessionSecret(),
      ),
    ).toBe(true);

    // The amount sent is the order's own total, in kobo — Paystack's unit.
    const [sent] = call.mock.calls[0] ?? [];
    expect(sent?.method).toBe('POST');
    expect(sent?.path).toBe('/transaction/initialize');
    expect(sent?.body).toMatchObject({
      amount: totalKobo,
      currency: 'NGN',
      reference: orderNumber,
      metadata: { order_number: orderNumber },
    });

    expect((await orderState(orderNumber)).payment_state).toBe('PENDING');
  });

  it('reuses the live payment instead of opening a second one', async () => {
    const { orderNumber, orderId, totalKobo } = await makeOrder();
    mockProvider(providerTransaction(totalKobo));
    await startPayment({ orderNumber });

    const second = await startPayment({ orderNumber });

    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.reused).toBe(true);
    expect(call).toHaveBeenCalledTimes(1);

    const rows = await query(`SELECT id FROM payments WHERE order_id = $1`, [orderId]);
    expect(rows).toHaveLength(1);
  });

  it('never opens two payments for one order, even under a concurrent press', async () => {
    const { orderNumber, orderId, totalKobo } = await makeOrder();
    mockProvider(providerTransaction(totalKobo));

    const results = await Promise.all([
      startPayment({ orderNumber }),
      startPayment({ orderNumber }),
      startPayment({ orderNumber }),
    ]);

    expect(results.some((r) => r.ok)).toBe(true);
    for (const result of results) {
      // A losing press is refused, never handed a second transaction: it
      // either finds the winner mid-flight (UNREACHABLE — look again) or
      // finds the winner's transaction by verify, whose checkout URL is
      // unrecoverable, and is told to press Pay again for a fresh attempt.
      if (!result.ok) {
        expect(['PROVIDER_UNREACHABLE', 'PROVIDER_ERROR']).toContain(result.reason);
      }
    }
    // Every initialize that reached the provider carried the SAME
    // reference — one Paystack transaction, so one possible charge.
    const references = call.mock.calls
      .filter(([options]) => options.method === 'POST')
      .map(([options]) => (options.body as { reference?: string }).reference);
    expect(new Set(references).size).toBe(1);
    expect(references[0]).toBe(orderNumber);

    const rows = await query<{ id: string }>(`SELECT id FROM payments WHERE order_id = $1`, [
      orderId,
    ]);
    expect(rows).toHaveLength(1);
  });

  it('refuses an order that is already paid', async () => {
    const { orderNumber, orderId } = await makeOrder();
    await query(`UPDATE orders SET payment_state = 'PAID', paid_at = now() WHERE id = $1`, [
      orderId,
    ]);

    const result = await startPayment({ orderNumber });

    expect(result).toEqual({
      ok: false,
      reason: 'NOT_PAYABLE',
      message: 'This order is already paid.',
    });
    expect(call).not.toHaveBeenCalled();
  });

  it('reports a missing order without confirming whether the number exists', async () => {
    const result = await startPayment({ orderNumber: 'UK-01012000-999' });
    expect(result).toEqual({
      ok: false,
      reason: 'NOT_FOUND',
      message: 'We could not find that order.',
    });
  });

  it('records a late provider success after the same attempt was marked FAILED', async () => {
    const before = await stock();
    const { orderNumber, orderId, totalKobo } = await makeOrder();
    mockProvider(providerTransaction(totalKobo));
    const started = await startPayment({ orderNumber });
    expect(started.ok).toBe(true);

    moveTransaction({ status: 'failed', gateway_response: 'Declined' });
    const rejected = await handleNotification(signedChargeEvent(orderNumber, 'charge.failed'));
    expect(rejected.ok).toBe(true);
    expect((await orderState(orderNumber)).payment_state).toBe('FAILED');

    // Paystack's later word — read through verify, not the webhook body —
    // is authoritative evidence the same payment did settle. It must repair
    // both payment and order state.
    moveTransaction({ status: 'success', gateway_response: 'Successful', paid_at: new Date().toISOString() });
    const paid = await handleNotification(signedChargeEvent(orderNumber));
    expect(paid.ok).toBe(true);
    expect(paid.status).toBe(200);
    expect((await orderState(orderNumber)).payment_state).toBe('PAID');
    expect((await orderState(orderNumber)).fulfilment_state).toBe('CONFIRMED');

    const payment = await queryOne<{ state: string }>(
      `SELECT state FROM payments WHERE order_id = $1 ORDER BY attempt DESC LIMIT 1`,
      [orderId],
    );
    expect(payment.state).toBe('PAID');
    const after = await stock();
    expect(after.quantity).toBe(before.quantity - 1);
    expect(after.reserved).toBe(before.reserved);
  });

  it('suffixes the reference on a retry so Paystack does not reject it as a duplicate', async () => {
    const { orderNumber, orderId, totalKobo } = await makeOrder();
    mockProvider(providerTransaction(totalKobo));
    await startPayment({ orderNumber });

    moveTransaction({ status: 'failed', gateway_response: 'Declined' });
    await handleNotification(signedChargeEvent(orderNumber, 'charge.failed'));
    expect((await orderState(orderNumber)).payment_state).toBe('FAILED');

    mockProvider(providerTransaction(totalKobo));
    const retry = await startPayment({ orderNumber });

    expect(retry.ok).toBe(true);
    if (!retry.ok) return;
    expect(retry.payment.attempt).toBe(2);
    expect(retry.payment.providerOrderId).toBe(`${orderNumber}-R2`);
    expect(providerOrderIdFor(orderNumber, 2)).toBe(`${orderNumber}-R2`);

    const rows = await query(`SELECT id FROM payments WHERE order_id = $1`, [orderId]);
    expect(rows).toHaveLength(2);
  });
});

describe('handleNotification', () => {
  it('marks the order paid and commits the stock', async () => {
    const before = await stock();
    const { orderNumber, totalKobo } = await makeOrder();
    expect((await stock()).reserved).toBe(before.reserved + 1);

    mockProvider(providerTransaction(totalKobo));
    await startPayment({ orderNumber });

    moveTransaction({ status: 'success', gateway_response: 'Successful', paid_at: new Date().toISOString() });
    const outcome = await handleNotification(signedChargeEvent(orderNumber));

    expect(outcome.ok).toBe(true);
    expect(outcome.status).toBe(200);

    const order = await orderState(orderNumber);
    expect(order.payment_state).toBe('PAID');
    expect(order.fulfilment_state).toBe('CONFIRMED');
    expect(order.paid_at).not.toBeNull();

    const after = await stock();
    expect(after.quantity).toBe(before.quantity - 1);
    expect(after.reserved).toBe(before.reserved);
  });

  it('is idempotent: a redelivered notification does not sell the stock twice', async () => {
    const before = await stock();
    const { orderNumber, totalKobo } = await makeOrder();

    const tx = providerTransaction(totalKobo);
    mockProvider(tx);
    await startPayment({ orderNumber });

    moveTransaction({ status: 'success', gateway_response: 'Successful', paid_at: new Date().toISOString() });
    const notification = signedChargeEvent(orderNumber);

    await handleNotification(notification);
    const afterFirst = await stock();

    // Paystack retries the same news; every delivery is re-verified and
    // lands on the same recorded state.
    await handleNotification(notification);
    await handleNotification(signedChargeEvent(orderNumber));

    expect(await stock()).toEqual(afterFirst);
    expect(afterFirst.quantity).toBe(before.quantity - 1);
    expect((await orderState(orderNumber)).payment_state).toBe('PAID');

    const events = await query(
      `SELECT id FROM payment_events WHERE provider_event_id = $1`,
      [`${String(tx.id)}:success`],
    );
    expect(events).toHaveLength(1);
  });

  it('rejects a forged signature and changes nothing', async () => {
    const { orderNumber, totalKobo } = await makeOrder();
    mockProvider(providerTransaction(totalKobo));
    await startPayment({ orderNumber });

    moveTransaction({ status: 'success' });
    const genuine = signedChargeEvent(orderNumber);
    const outcome = await handleNotification({
      ...genuine,
      signature: signBodyAs(genuine.rawBody, 'sk_test_attacker_key'),
    });

    expect(outcome).toEqual({
      ok: false,
      status: 401,
      note: 'Signature verification failed.',
    });
    expect((await orderState(orderNumber)).payment_state).toBe('PENDING');
  });

  it('rejects a body altered after signing', async () => {
    const { orderNumber, totalKobo } = await makeOrder();
    mockProvider(providerTransaction(totalKobo));
    await startPayment({ orderNumber });

    const genuine = signedChargeEvent(orderNumber);
    const tampered = {
      ...genuine,
      rawBody: genuine.rawBody.replace('charge.success', 'charge.success '),
    };

    const outcome = await handleNotification(tampered);
    expect(outcome.ok).toBe(false);
    expect(outcome.status).toBe(401);
    expect((await orderState(orderNumber)).payment_state).toBe('PENDING');
  });

  it('does not mark an order paid when the verified amount is not the order total', async () => {
    const { orderNumber, totalKobo } = await makeOrder();
    mockProvider(providerTransaction(totalKobo));
    await startPayment({ orderNumber });

    // The webhook says success; verify says ₦1 changed hands. The webhook
    // is accepted and recorded — Paystack should stop retrying — but the
    // verified amount is what is believed, and ₦1 is not the total.
    moveTransaction({ status: 'success', amount: 100 });
    const outcome = await handleNotification(signedChargeEvent(orderNumber));

    expect(outcome.ok).toBe(true);
    const order = await orderState(orderNumber);
    expect(order.payment_state).toBe('PENDING');
    expect(order.paid_at).toBeNull();

    const flagged = await queryMaybe<{ id: string }>(
      `SELECT id FROM audit_logs WHERE action = 'payment.amount_mismatch'
        ORDER BY created_at DESC LIMIT 1`,
    );
    expect(flagged).not.toBeNull();
  });

  it('strips reusable card credentials before storing the payload', async () => {
    const { orderNumber, totalKobo } = await makeOrder();
    mockProvider(
      providerTransaction(totalKobo, {
        authorization: {
          authorization_code: 'AUTH_secret_code',
          signature: 'SIG_secret',
          bank: 'Test Bank',
          last4: '1234',
          brand: 'visa',
        },
        card: { last4: '1234' },
      }),
    );
    await startPayment({ orderNumber });

    moveTransaction({ status: 'success', paid_at: new Date().toISOString() });
    await handleNotification(signedChargeEvent(orderNumber));

    const stored = await queryOne<{ payload: Record<string, unknown> }>(
      `SELECT payload FROM payment_events
        WHERE payment_id = (SELECT id FROM payments
                             WHERE order_id = (SELECT id FROM orders WHERE order_number = $1))
        ORDER BY created_at DESC LIMIT 1`,
      [orderNumber],
    );

    expect(stored.payload).not.toHaveProperty('card');
    const authorization = stored.payload.authorization as Record<string, unknown>;
    expect(authorization).not.toHaveProperty('authorization_code');
    expect(authorization).not.toHaveProperty('signature');
    expect(authorization).toMatchObject({ bank: 'Test Bank', last4: '1234' });
  });

  it('refuses a notification for a payment it has never heard of', async () => {
    mockProvider(providerTransaction(100));
    const outcome = await handleNotification(signedChargeEvent('UK-01012000-999'));
    expect(outcome).toEqual({ ok: false, status: 404, note: 'No such transaction at Paystack.' });
  });
});

describe('expireStalePayments', () => {
  const laterThanEveryTtl = () => new Date(Date.now() + 96 * 3_600_000);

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

  it('expires an order abandoned before any payment was opened', async () => {
    const before = await stock();
    const { orderNumber } = await makeOrder();
    expect((await stock()).reserved).toBe(before.reserved + 1);
    expect(await queryMaybe(`SELECT id FROM payments WHERE order_id = (
       SELECT id FROM orders WHERE order_number = $1)`, [orderNumber])).toBeNull();

    const result = await expireStalePayments(laterThanEveryTtl());

    expect(result.expired).toBeGreaterThanOrEqual(1);
    expect((await orderState(orderNumber)).payment_state).toBe('EXPIRED');
    expect((await stock()).reserved).toBe(before.reserved);
    expect((await stock()).quantity).toBe(before.quantity);
  });

  it('leaves an order alone while it is younger than the TTL', async () => {
    const { orderNumber } = await makeOrder();
    const reserved = (await stock()).reserved;

    const result = await expireStalePayments(new Date());

    expect(result.expired).toBe(0);
    expect((await orderState(orderNumber)).payment_state).toBe('PENDING');
    expect((await stock()).reserved).toBe(reserved);
  });

  it('asks Paystack before expiring, and records a payment it finds', async () => {
    const { orderNumber, totalKobo } = await makeOrder();
    mockProvider(providerTransaction(totalKobo));
    expect((await startPayment({ orderNumber })).ok).toBe(true);

    const before = await stock();
    // Money arrived at Paystack; the webhook never reached us.
    moveTransaction({ status: 'success', paid_at: new Date().toISOString() });

    const result = await expireStalePayments(laterThanEveryTtl());

    expect(result.rescued).toBe(1);
    expect(result.expired).toBe(0);
    // The sweep reads through verify and never opens a replacement
    // transaction just to learn whether the original one settled.
    expect(
      call.mock.calls.filter(
        ([options]) => options.method === 'POST' && options.path === '/transaction/initialize',
      ),
    ).toHaveLength(1);
    expect(
      call.mock.calls.some(
        ([options]) => options.method === 'GET' && options.path.startsWith('/transaction/verify/'),
      ),
    ).toBe(true);
    const order = await orderState(orderNumber);
    expect(order.payment_state).toBe('PAID');
    const after = await stock();
    expect(after.quantity).toBe(before.quantity - 1);
  });
});

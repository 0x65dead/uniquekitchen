/**
 * Refunds, against a real database.
 *
 * The mock sits where it does in `payments.test.ts` — at `paystackCall`, the
 * function that performs the HTTP request. Everything above it is real: the
 * real request builder, the real Zod validation, the real HMAC verification,
 * the real partial unique index, the real arithmetic.
 *
 * What is asserted here is what a refund cannot survive getting wrong: money
 * recorded as returned that never left, a customer refunded twice for one
 * request, a refund larger than the money that arrived, an order marked
 * REFUNDED on an API response alone, or a refund webhook read as a payment
 * and committing stock for money that had just gone back out.
 *
 * Two scenarios from the retired provider's suite are gone on purpose: the
 * per-method refund-support table. Paystack refunds every channel through
 * the one API, so there is no method the desk must be refused for.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { query, queryMaybe, queryOne } from '@/lib/db';
import { addToCart, getOrCreateCartId } from '@/server/cart';
import { createOrder, type CreateOrderInput } from '@/server/orders';
import type { CartOwner } from '@/server/session';

vi.mock('@/server/paystack/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/paystack/client')>();
  return { ...actual, paystackCall: vi.fn() };
});

const { paystackCall, PaystackApiError, PaystackTransportError } = await import(
  '@/server/paystack/client'
);
const { paystackSignature } = await import('@/server/paystack/signature');
const { handleNotification, startPayment } = await import('@/server/payments');
const { reconcilePendingRefunds, refundsForOrder, startRefund } = await import('@/server/refunds');

const PREFIX = 'ZZTEST-REF';
const MARKER = 'ZZTEST-REF Buyer';
/** ₦20,000. */
const PRICE_KOBO = 2_000_000;

const SECRET = 'sk_test_zztest_secret_key';

const STAFF = { id: null, name: 'ZZTEST Desk' };

let categoryId: string;
let productId: string;

const call = vi.mocked(paystackCall);

/* ----------------------------------------------------------- provider -- */

function respond(data: unknown) {
  return { data, status: 200, environment: 'test' as const };
}

function signBody(rawBody: string): string {
  return paystackSignature(rawBody, SECRET);
}

/** The transaction the payment double currently holds. */
let currentTx: Record<string, unknown> | null = null;

function providerTransaction(amountKobo: number): Record<string, unknown> {
  return {
    id: 409_000_000 + Math.floor(Math.random() * 999_999),
    reference: '',
    amount: amountKobo,
    currency: 'NGN',
    status: 'pending',
    gateway_response: 'Pending',
    channel: 'card',
    paid_at: null,
  };
}

/** An order that has actually been paid, by the real code path. */
async function makePaidOrder(): Promise<{
  orderNumber: string;
  totalKobo: number;
  providerPaymentId: string;
}> {
  const { orderNumber, totalKobo } = await makeOrder();
  const tx = providerTransaction(totalKobo);
  currentTx = tx;

  call.mockImplementation(async (options) => {
    if (options.method === 'POST' && options.path === '/transaction/initialize') {
      const body = options.body as { reference?: string };
      tx.reference = body.reference ?? '';
      return respond({
        authorization_url: 'https://checkout.paystack.com/abc123',
        access_code: 'access_test',
        reference: body.reference ?? '',
      });
    }
    if (options.method === 'GET' && options.path.startsWith('/transaction/verify/')) {
      return respond(tx);
    }
    throw new Error(`unexpected provider call: ${options.method} ${options.path}`);
  });

  await startPayment({ orderNumber });
  tx.status = 'success';
  tx.paid_at = new Date().toISOString();
  const rawBody = JSON.stringify({ event: 'charge.success', data: { reference: orderNumber } });
  const outcome = await handleNotification({ rawBody, signature: signBody(rawBody) });
  if (!outcome.ok) throw new Error(`fixture setup failed to pay: ${outcome.note}`);

  call.mockReset();
  return { orderNumber, totalKobo, providerPaymentId: String(tx.id) };
}

/** A Paystack refund object in the shape the API actually returns. */
function providerRefund(
  amountKobo: number,
  over: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: 700_000 + Math.floor(Math.random() * 99_999),
    transaction: 409_000_000,
    amount: amountKobo,
    currency: 'NGN',
    status: 'success',
    customer_note: 'Customer note',
    merchant_note: 'Merchant note',
    created_at: '2026-09-25T10:15:30.000Z',
    ...over,
  };
}

/** Answer the refund endpoints consistently with one refund object. */
function mockRefundProvider(refund: Record<string, unknown>): void {
  call.mockImplementation(async (options) => {
    if (options.method === 'POST' && options.path === '/refund') return respond(refund);
    if (options.method === 'GET' && options.path.startsWith('/refund/')) return respond(refund);
    if (options.method === 'GET' && options.path.startsWith('/refund?')) return respond([refund]);
    throw new Error(`unexpected provider call: ${options.method} ${options.path}`);
  });
}

function signedRefundEvent(refund: Record<string, unknown>, event = 'refund.processed') {
  const rawBody = JSON.stringify({ event, data: refund });
  return { rawBody, signature: signBody(rawBody) };
}

/* ------------------------------------------------------------ fixtures -- */

async function makeOrder(): Promise<{ orderNumber: string; totalKobo: number }> {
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
  return { orderNumber: result.order.orderNumber, totalKobo: result.order.totalKobo };
}

async function orderMoney(orderNumber: string) {
  return queryOne<{
    payment_state: string;
    total_kobo: string;
    refunded_kobo: string;
    refunded_at: Date | null;
  }>(
    `SELECT payment_state, total_kobo::text, refunded_kobo::text, refunded_at
       FROM orders WHERE order_number = $1`,
    [orderNumber],
  );
}

async function emailsFor(orderNumber: string): Promise<string[]> {
  const rows = await query<{ template: string }>(
    `SELECT template FROM notifications
      WHERE payload ->> 'orderNumber' = $1
      ORDER BY created_at, template`,
    [orderNumber],
  );
  return rows.map((row) => row.template);
}

/* -------------------------------------------------------------- setup -- */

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
    [`${PREFIX}-ITEM`, 'Test refundable item', `${PREFIX.toLowerCase()}-item`, categoryId, PRICE_KOBO],
  );
  productId = product.id;

  await query(
    `INSERT INTO inventory (product_id, variant_id, quantity, track_inventory)
     VALUES ($1, NULL, 500, true)`,
    [productId],
  );
});

/**
 * Each test builds its own fixtures, and the refund reconciler sweeps
 * *every* pending refund in the database — so one test's leftovers would
 * otherwise be reconciled under another test's provider double. Reset the
 * money rows (not the catalogue) before each test.
 */
async function resetOrders(): Promise<void> {
  await query(
    `DELETE FROM refunds WHERE order_id IN (SELECT id FROM orders WHERE contact_name = $1)`,
    [MARKER],
  );
  await query(
    `DELETE FROM payments WHERE order_id IN (SELECT id FROM orders WHERE contact_name = $1)`,
    [MARKER],
  );
  await query(`DELETE FROM orders WHERE contact_name = $1`, [MARKER]);
}

beforeEach(async () => {
  call.mockReset();
  currentTx = null;
  await resetOrders();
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
        WHERE p.sku LIKE $1
     )`,
    [`${PREFIX}-%`],
  );
  await query(`DELETE FROM inventory WHERE product_id IN (SELECT id FROM products WHERE sku LIKE $1)`, [
    `${PREFIX}-%`,
  ]);
  await query(`DELETE FROM products WHERE sku LIKE $1`, [`${PREFIX}-%`]);
  await query(`DELETE FROM categories WHERE slug = $1`, [PREFIX.toLowerCase()]);
}

afterAll(async () => {
  await cleanup();
  delete process.env.PAYSTACK_SECRET_KEY;
});

/* ------------------------------------------------------- full refunds -- */

describe('startRefund — the money path', () => {
  it('refunds in full, records the money and moves the order to REFUNDED', async () => {
    const { orderNumber, totalKobo } = await makePaidOrder();
    mockRefundProvider(providerRefund(totalKobo));

    const result = await startRefund({
      orderNumber,
      amountKobo: totalKobo,
      reason: 'Damaged on delivery.',
      actor: STAFF,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.settled).toBe(true);

    const order = await orderMoney(orderNumber);
    expect(order.payment_state).toBe('REFUNDED');
    expect(order.refunded_kobo).toBe(String(totalKobo));
    expect(order.refunded_at).not.toBeNull();
    expect(order.total_kobo).toBe(String(totalKobo));

    expect(await emailsFor(orderNumber)).toContain('order.refunded');
  });

  it('keys the create on the transaction and stores Paystack’s id separately from ours', async () => {
    const { orderNumber, totalKobo, providerPaymentId } = await makePaidOrder();
    const refund = providerRefund(totalKobo);
    mockRefundProvider(refund);

    await startRefund({
      orderNumber,
      amountKobo: totalKobo,
      reason: 'Customer changed their mind.',
      actor: STAFF,
    });

    const post = call.mock.calls.find(([options]) => options.path === '/refund');
    expect(post).toBeDefined();
    const body = post?.[0].body as { transaction: string; amount: number };
    expect(body.transaction).toBe(providerPaymentId);
    expect(body.amount).toBe(totalKobo);

    const [recorded] = await refundsForOrder(orderNumber);
    expect(recorded?.orderRefundId).toBe(`${orderNumber}-RF1`);
    expect(recorded?.providerRefundId).toBe(String(refund.id));
    expect(recorded?.providerRefundId).not.toBe(recorded?.orderRefundId);
  });

  it('sends the create exactly once — a second send could refund the customer twice', async () => {
    const { orderNumber, totalKobo } = await makePaidOrder();
    mockRefundProvider(providerRefund(totalKobo));

    await startRefund({
      orderNumber,
      amountKobo: totalKobo,
      reason: 'Out of stock after payment.',
      actor: STAFF,
    });

    const posts = call.mock.calls.filter(
      ([options]) => options.method === 'POST' && options.path === '/refund',
    );
    expect(posts).toHaveLength(1);
  });
});

/* ---------------------------------------------------- partial refunds -- */

describe('startRefund — partial refunds accumulate', () => {
  it('adds each refund to a running total instead of relying on the state', async () => {
    const { orderNumber, totalKobo } = await makePaidOrder();
    const quarter = Math.floor(totalKobo / 4);

    mockRefundProvider(providerRefund(quarter));
    const first = await startRefund({
      orderNumber,
      amountKobo: quarter,
      reason: 'One item back.',
      actor: STAFF,
    });
    expect(first.ok).toBe(true);

    let order = await orderMoney(orderNumber);
    expect(order.payment_state).toBe('PARTIALLY_REFUNDED');
    expect(order.refunded_kobo).toBe(String(quarter));
    expect(order.refunded_at).toBeNull();

    mockRefundProvider(providerRefund(totalKobo - quarter));
    const rest = await startRefund({
      orderNumber,
      amountKobo: totalKobo - quarter,
      reason: 'The rest back.',
      actor: STAFF,
    });
    expect(rest.ok).toBe(true);

    order = await orderMoney(orderNumber);
    expect(order.payment_state).toBe('REFUNDED');
    expect(order.refunded_kobo).toBe(String(totalKobo));
    expect(order.refunded_at).not.toBeNull();
  });

  it('refuses a refund that would exceed the money actually received', async () => {
    const { orderNumber, totalKobo } = await makePaidOrder();
    const result = await startRefund({
      orderNumber,
      amountKobo: totalKobo + 100,
      reason: 'Too much.',
      actor: STAFF,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('AMOUNT_TOO_LARGE');
    expect(call).not.toHaveBeenCalled();
  });

  it('refuses a refund of zero or less', async () => {
    const { orderNumber } = await makePaidOrder();
    const result = await startRefund({
      orderNumber,
      amountKobo: 0,
      reason: 'Nothing.',
      actor: STAFF,
    });
    expect(result.ok).toBe(false);
    expect(call).not.toHaveBeenCalled();
  });
});

/* ------------------------------------------------------ what it refuses -- */

describe('startRefund — what it refuses', () => {
  it('refuses an order that was never paid', async () => {
    const { orderNumber, totalKobo } = await makeOrder();
    const result = await startRefund({
      orderNumber,
      amountKobo: totalKobo,
      reason: 'Not paid.',
      actor: STAFF,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('NOT_REFUNDABLE');
    expect(call).not.toHaveBeenCalled();
  });

  it('refuses an order that does not exist', async () => {
    const result = await startRefund({
      orderNumber: 'UK-01012000-999',
      amountKobo: 100,
      reason: 'Ghost.',
      actor: STAFF,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('NOT_FOUND');
  });

  it('allows only one open refund per payment, enforced by the database', async () => {
    const { orderNumber, totalKobo } = await makePaidOrder();
    mockRefundProvider(providerRefund(Math.floor(totalKobo / 4), { status: 'pending' }));
    const first = await startRefund({
      orderNumber,
      amountKobo: Math.floor(totalKobo / 4),
      reason: 'First slice.',
      actor: STAFF,
    });
    expect(first.ok).toBe(true);
    if (first.ok) expect(first.settled).toBe(false);

    const second = await startRefund({
      orderNumber,
      amountKobo: Math.floor(totalKobo / 4),
      reason: 'Second slice while the first is open.',
      actor: STAFF,
    });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.reason).toBe('REFUND_IN_FLIGHT');

    const order = await orderMoney(orderNumber);
    expect(order.refunded_kobo).toBe('0');
    expect(order.payment_state).toBe('PAID');
  });
});

/* ------------------------------------------------- provider said no -- */

describe('startRefund — when Paystack refuses', () => {
  it('closes the refund and leaves the money untouched on a failed refund', async () => {
    const { orderNumber, totalKobo } = await makePaidOrder();
    mockRefundProvider(providerRefund(totalKobo, { status: 'failed' }));

    const result = await startRefund({
      orderNumber,
      amountKobo: totalKobo,
      reason: 'Attempted.',
      actor: STAFF,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('PROVIDER_ERROR');

    const [recorded] = await refundsForOrder(orderNumber);
    expect(recorded?.status).toBe('REJECTED');

    const order = await orderMoney(orderNumber);
    expect(order.refunded_kobo).toBe('0');
    expect(order.payment_state).toBe('PAID');
    expect(await emailsFor(orderNumber)).not.toContain('order.refunded');
  });

  it('closes the refund on an API error, so the desk can try again', async () => {
    const { orderNumber, totalKobo } = await makePaidOrder();
    call.mockImplementation(async () => {
      throw new PaystackApiError({ status: 400, detail: 'Invalid refund amount' });
    });

    const result = await startRefund({
      orderNumber,
      amountKobo: totalKobo,
      reason: 'Attempted.',
      actor: STAFF,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('PROVIDER_ERROR');

    const refunds = await refundsForOrder(orderNumber);
    expect(refunds[0]?.status).toBe('REJECTED');
    expect((await orderMoney(orderNumber)).refunded_kobo).toBe('0');
  });

  it('leaves the refund PENDING when we never heard back at all', async () => {
    const { orderNumber, totalKobo } = await makePaidOrder();
    call.mockImplementation(async () => {
      throw new PaystackTransportError('socket hang up');
    });

    const result = await startRefund({
      orderNumber,
      amountKobo: totalKobo,
      reason: 'Attempted.',
      actor: STAFF,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('PROVIDER_ERROR');
      expect(result.message.toLowerCase()).toContain('do not re-submit');
    }

    const refunds = await refundsForOrder(orderNumber);
    expect(refunds[0]?.status).toBe('PENDING');
    expect((await orderMoney(orderNumber)).refunded_kobo).toBe('0');
  });
});

/* ------------------------------------------------------ notifications -- */

describe('refund notifications', () => {
  it('settles a pending refund from a signed notification', async () => {
    const { orderNumber, totalKobo } = await makePaidOrder();
    const refund = providerRefund(totalKobo, { status: 'pending' });
    mockRefundProvider(refund);

    await startRefund({
      orderNumber,
      amountKobo: totalKobo,
      reason: 'Slow refund.',
      actor: STAFF,
    });
    expect((await orderMoney(orderNumber)).refunded_kobo).toBe('0');

    const outcome = await handleNotification(
      signedRefundEvent({ ...refund, status: 'success' }),
    );

    expect(outcome.ok).toBe(true);
    const order = await orderMoney(orderNumber);
    expect(order.refunded_kobo).toBe(String(totalKobo));
    expect(order.payment_state).toBe('REFUNDED');
  });

  it('settles a redelivered notification exactly once', async () => {
    const { orderNumber, totalKobo } = await makePaidOrder();
    const refund = providerRefund(totalKobo, { status: 'pending' });
    mockRefundProvider(refund);
    await startRefund({
      orderNumber,
      amountKobo: totalKobo,
      reason: 'Slow refund.',
      actor: STAFF,
    });

    const event = signedRefundEvent({ ...refund, status: 'success' });
    await handleNotification(event);
    await handleNotification(event);
    await handleNotification(signedRefundEvent({ ...refund, status: 'success' }));

    const order = await orderMoney(orderNumber);
    expect(order.refunded_kobo).toBe(String(totalKobo));
    expect(order.payment_state).toBe('REFUNDED');
  });

  it('does not read a refund notification as a payment', async () => {
    const { orderNumber, totalKobo } = await makePaidOrder();
    const refund = providerRefund(totalKobo, { status: 'pending' });
    mockRefundProvider(refund);
    await startRefund({
      orderNumber,
      amountKobo: totalKobo,
      reason: 'Slow refund.',
      actor: STAFF,
    });

    // A refund event carries a status of success; routed by event name to
    // the refund handler, it must never touch the payment path — no stock
    // commit, no second PAID transition.
    const outcome = await handleNotification(
      signedRefundEvent({ ...refund, status: 'success' }, 'refund.processed'),
    );
    expect(outcome.ok).toBe(true);
    const order = await orderMoney(orderNumber);
    expect(order.payment_state).toBe('REFUNDED');
    expect(order.refunded_kobo).toBe(String(totalKobo));
  });

  it('rejects an unsigned refund notification', async () => {
    const { orderNumber, totalKobo } = await makePaidOrder();
    const refund = providerRefund(totalKobo, { status: 'pending' });
    mockRefundProvider(refund);
    await startRefund({
      orderNumber,
      amountKobo: totalKobo,
      reason: 'Slow refund.',
      actor: STAFF,
    });

    const forged = signedRefundEvent({ ...refund, status: 'success' });
    const outcome = await handleNotification({ ...forged, signature: 'f'.repeat(128) });
    expect(outcome.ok).toBe(false);
    expect(outcome.status).toBe(401);
    expect((await orderMoney(orderNumber)).refunded_kobo).toBe('0');
  });

  it('answers 400 to a body that is not JSON', async () => {
    const rawBody = 'this is not json';
    const outcome = await handleNotification({ rawBody, signature: signBody(rawBody) });
    expect(outcome.ok).toBe(false);
    expect(outcome.status).toBe(400);
  });
});

/* --------------------------------------------------------- reconciler -- */

describe('reconcilePendingRefunds', () => {
  it('settles a refund whose notification never arrived', async () => {
    const { orderNumber, totalKobo } = await makePaidOrder();
    const refund = providerRefund(totalKobo, { status: 'pending' });
    mockRefundProvider(refund);
    await startRefund({
      orderNumber,
      amountKobo: totalKobo,
      reason: 'Quiet refund.',
      actor: STAFF,
    });

    refund.status = 'success';
    mockRefundProvider(refund);
    const result = await reconcilePendingRefunds({ olderThanMinutes: 0 });
    expect(result.settled).toBeGreaterThanOrEqual(1);

    const order = await orderMoney(orderNumber);
    expect(order.payment_state).toBe('REFUNDED');
    expect(order.refunded_kobo).toBe(String(totalKobo));
  });

  it('leaves a genuinely pending refund alone', async () => {
    const { orderNumber, totalKobo } = await makePaidOrder();
    mockRefundProvider(providerRefund(totalKobo, { status: 'pending' }));
    await startRefund({
      orderNumber,
      amountKobo: totalKobo,
      reason: 'Still moving.',
      actor: STAFF,
    });

    mockRefundProvider(providerRefund(totalKobo, { status: 'pending' }));
    await reconcilePendingRefunds({ olderThanMinutes: 0 });
    expect((await refundsForOrder(orderNumber))[0]?.status).toBe('PENDING');
    expect((await orderMoney(orderNumber)).refunded_kobo).toBe('0');
  });

  it('recovers a refund we never learned Paystack’s id for', async () => {
    const { orderNumber, totalKobo } = await makePaidOrder();
    // The create went out and the answer never came back: no provider id.
    call.mockImplementation(async () => {
      throw new PaystackTransportError('socket hang up');
    });
    await startRefund({
      orderNumber,
      amountKobo: totalKobo,
      reason: 'Lost answer.',
      actor: STAFF,
    });
    const [before] = await refundsForOrder(orderNumber);
    expect(before?.providerRefundId).toBeNull();

    // The refund does exist at Paystack, listed under the transaction.
    mockRefundProvider(providerRefund(totalKobo, { status: 'success' }));
    await reconcilePendingRefunds({ olderThanMinutes: 0 });

    const [refund] = await refundsForOrder(orderNumber);
    expect(refund?.providerRefundId).not.toBeNull();
    expect(refund?.providerRefundId).not.toBe(refund?.orderRefundId);
    expect((await orderMoney(orderNumber)).payment_state).toBe('REFUNDED');
  });

  it('closes a refund Paystack has never heard of, so the desk is not stuck', async () => {
    const { orderNumber, totalKobo } = await makePaidOrder();
    call.mockImplementation(async () => {
      throw new PaystackTransportError('socket hang up');
    });
    await startRefund({
      orderNumber,
      amountKobo: totalKobo,
      reason: 'Lost answer.',
      actor: STAFF,
    });

    // No refund under the transaction, and none by id: it never existed.
    call.mockImplementation(async (options) => {
      if (options.method === 'GET' && options.path.startsWith('/refund?')) return respond([]);
      throw new PaystackApiError({ status: 404, detail: 'Refund not found' });
    });
    await reconcilePendingRefunds({ olderThanMinutes: 0 });

    const [refund] = await refundsForOrder(orderNumber);
    expect(refund?.status).toBe('CANCELLED');
    expect((await orderMoney(orderNumber)).refunded_kobo).toBe('0');
  });
});

/* ------------------------------------------- provider amount differs -- */

describe('when Paystack refunds a different amount than we asked for', () => {
  it('settles for the provider’s figure and records the mismatch', async () => {
    const { orderNumber, totalKobo } = await makePaidOrder();
    const refund = providerRefund(Math.floor(totalKobo / 2), { status: 'pending' });
    mockRefundProvider(refund);
    await startRefund({
      orderNumber,
      amountKobo: totalKobo,
      reason: 'Full, we thought.',
      actor: STAFF,
    });

    refund.status = 'success';
    mockRefundProvider(refund);
    await reconcilePendingRefunds({ olderThanMinutes: 0 });

    const order = await orderMoney(orderNumber);
    expect(order.refunded_kobo).toBe(String(Math.floor(totalKobo / 2)));
    expect(order.payment_state).toBe('PARTIALLY_REFUNDED');

    const flagged = await queryMaybe<{ id: string }>(
      `SELECT oe.id FROM order_events oe
         JOIN orders o ON o.id = oe.order_id
        WHERE o.order_number = $1 AND oe.event_type = 'refund.amount_mismatch'`,
      [orderNumber],
    );
    expect(flagged).not.toBeNull();
  });
});

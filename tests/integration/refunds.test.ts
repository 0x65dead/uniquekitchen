/**
 * Refunds, against a real database.
 *
 * The mock sits where it does in `payments.test.ts` — at `dlocalCall`, the
 * function that performs the HTTP request. Everything above it is real: the
 * real request builder, the real Zod validation, the real HMAC verification,
 * the real partial unique index, the real arithmetic.
 *
 * What is asserted here is what a refund cannot survive getting wrong: money
 * recorded as returned that never left, a customer refunded twice for one
 * request, a refund larger than the money that arrived, an order marked
 * REFUNDED on an API response alone, or a `SUCCESS` refund notification read
 * as a payment and committing stock for money that had just gone back out.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { query, queryMaybe, queryOne } from '@/lib/db';
import { addToCart, getOrCreateCartId } from '@/server/cart';
import { createOrder, type CreateOrderInput } from '@/server/orders';
import type { CartOwner } from '@/server/session';

vi.mock('@/server/dlocal/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/dlocal/client')>();
  return { ...actual, dlocalCall: vi.fn() };
});

const { dlocalCall, DlocalApiError, DlocalTransportError } = await import('@/server/dlocal/client');
const { dlocalSignature, dlocalAuthorization } = await import('@/server/dlocal/signature');
const { handleNotification, startPayment } = await import('@/server/payments');
const { reconcilePendingRefunds, refundsForOrder, startRefund } = await import('@/server/refunds');

const PREFIX = 'ZZTEST-REF';
const MARKER = 'ZZTEST-REF Buyer';
/** ₦20,000. */
const PRICE_KOBO = 2_000_000;

const LOGIN = 'zztest_login';
const SECRET = 'zztest_secret_key';

const STAFF = { id: null, name: 'ZZTEST Desk' };

let categoryId: string;
let productId: string;

const call = vi.mocked(dlocalCall);

/* ----------------------------------------------------------- provider -- */

function respond(data: Record<string, unknown>) {
  return { data, status: 200, environment: 'sandbox' as const };
}

function providerPayment(
  amountNaira: number,
  over: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: `D-${crypto.randomUUID()}`,
    amount: amountNaira,
    currency: 'NGN',
    country: 'NG',
    status: 'PENDING',
    status_code: '100',
    status_detail: 'The payment is pending.',
    payment_method_id: 'CARD',
    payment_method_type: 'CARD',
    payment_method_flow: 'REDIRECT',
    redirect_url: 'https://sandbox.dlocal.com/collect/pay/abc123',
    created_date: '2026-09-23T10:15:30.000Z',
    ...over,
  };
}

/**
 * The `Authorization` header dLocal would send for this exact body.
 *
 * Separate from `signedNotification` because the signature is computed over
 * the raw string, not over an object — so a body that is deliberately not
 * JSON can still be signed, which is the only way to reach the decoder and
 * test what it does with rubbish.
 */
function signatureHeader(rawBody: string, date: string): string {
  return dlocalAuthorization(
    dlocalSignature({ xLogin: LOGIN, date, body: rawBody, secretKey: SECRET }),
  );
}

/** Sign a notification body the way dLocal does, so the real verifier runs. */
function signedNotification(payload: Record<string, unknown>) {
  const rawBody = JSON.stringify(payload);
  const date = new Date().toISOString();
  return { rawBody, date, authorization: signatureHeader(rawBody, date) };
}

/* ------------------------------------------------------------ fixtures -- */

async function makeOrder(): Promise<{ orderNumber: string; totalNaira: number }> {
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
  return { orderNumber: result.order.orderNumber, totalNaira: result.order.totalKobo / 100 };
}

/**
 * An order that has actually been paid, by the real code path.
 *
 * Not an `UPDATE orders SET payment_state = 'PAID'`. The refund ceiling is
 * derived from `payments` rows, so an order forced to PAID with no payment
 * behind it would make every ceiling assertion vacuous — and would hide the
 * `provider_payment_id IS NOT NULL` guard entirely.
 */
async function makePaidOrder(
  paymentOver: Record<string, unknown> = {},
): Promise<{ orderNumber: string; totalNaira: number; providerPaymentId: string }> {
  const { orderNumber, totalNaira } = await makeOrder();
  const payment = providerPayment(totalNaira, paymentOver);

  call.mockImplementation(async (options) => {
    if (options.method === 'POST' && options.path === '/payments') return respond(payment);
    if (options.path.startsWith('/payments/')) return respond(payment);
    throw new Error(`unexpected provider call: ${options.method} ${options.path}`);
  });

  await startPayment({ orderNumber });
  const outcome = await handleNotification(
    signedNotification({ ...payment, status: 'PAID', status_code: '200' }),
  );
  if (!outcome.ok) throw new Error(`fixture setup failed to pay: ${outcome.note}`);

  call.mockReset();
  return { orderNumber, totalNaira, providerPaymentId: String(payment.id) };
}

/** A dLocal refund object in the shape `POST /refunds` actually returns. */
function providerRefund(
  amountNaira: number,
  over: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    id: `REF-4-${crypto.randomUUID()}`,
    amount: amountNaira,
    currency: 'NGN',
    status: 'SUCCESS',
    status_code: 200,
    status_detail: 'The refund was paid.',
    created_date: '2026-09-25T10:15:30.000Z',
    ...over,
  };
}

/**
 * Answer `POST /refunds` with whatever dLocal is pretending to say, and answer
 * the two read endpoints consistently with it.
 */
function mockRefundProvider(refund: Record<string, unknown>): void {
  call.mockImplementation(async (options) => {
    if (options.method === 'POST' && options.path === '/refunds') {
      const body = options.body as { order_refund_id?: string };
      return respond({ ...refund, order_refund_id: body.order_refund_id });
    }
    if (options.path.startsWith('/refunds/')) return respond(refund);
    if (options.path.startsWith('/orders/refunds/')) {
      const key = decodeURIComponent(options.path.slice('/orders/refunds/'.length));
      // The id swap, as dLocal really does it: `id` is ours here.
      return respond({ ...refund, id: key, refund_id: refund.id });
    }
    throw new Error(`unexpected provider call: ${options.method} ${options.path}`);
  });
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
  // `notifications` holds no `order_id` — the queue is addressed by template
  // and payload, not by foreign key, so the order number is read back out of
  // the payload. This is the same correlation the admin suite uses.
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
  // The provider is named explicitly. A developer's .env.local may hold dLocal
  // Go credentials, and credentials for both products with no explicit choice
  // is — correctly — refused as ambiguous by `paymentProviderConfig`. Naming
  // payins here is what keeps this a payins test wherever it runs; the Go keys
  // are removed so nothing in this file can reach them either.
  process.env.PAYMENT_PROVIDER = 'dlocal';
  delete process.env.DLOCAL_GO_API_KEY;
  delete process.env.DLOCAL_GO_SECRET_KEY;
  process.env.DLOCAL_X_LOGIN = LOGIN;
  process.env.DLOCAL_TRANS_KEY = 'zztest_trans_key';
  process.env.DLOCAL_SECRET_KEY = SECRET;
  process.env.DLOCAL_ENVIRONMENT = 'sandbox';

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

beforeEach(() => {
  call.mockReset();
});

async function cleanup(): Promise<void> {
  // Refunds first: `refunds.payment_id` is ON DELETE RESTRICT, because a
  // refund row is a record that money left and a cascade would erase it.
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
  delete process.env.PAYMENT_PROVIDER;
});

/* ------------------------------------------------------- full refunds -- */

describe('startRefund — the money path', () => {
  it('refunds in full, records the money and moves the order to REFUNDED', async () => {
    const { orderNumber, totalNaira } = await makePaidOrder();
    mockRefundProvider(providerRefund(totalNaira));

    const result = await startRefund({
      orderNumber,
      amountKobo: totalNaira * 100,
      reason: 'Damaged on delivery.',
      actor: STAFF,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.settled).toBe(true);

    const order = await orderMoney(orderNumber);
    expect(order.payment_state).toBe('REFUNDED');
    expect(order.refunded_kobo).toBe(String(totalNaira * 100));
    // `refunded_at` is the moment it became *total*, so it is set here.
    expect(order.refunded_at).not.toBeNull();
    // The charge itself is untouched: `total_kobo` is what the customer was
    // charged and stays true forever.
    expect(order.total_kobo).toBe(String(totalNaira * 100));

    expect(await emailsFor(orderNumber)).toContain('order.refunded');
  });

  it('sends our own key with the request and stores dLocal’s id separately', async () => {
    const { orderNumber, totalNaira } = await makePaidOrder();
    mockRefundProvider(providerRefund(totalNaira));

    await startRefund({
      orderNumber,
      amountKobo: totalNaira * 100,
      reason: 'Customer changed their mind.',
      actor: STAFF,
    });

    const post = call.mock.calls.find(([options]) => options.path === '/refunds');
    expect(post).toBeDefined();
    const body = post?.[0].body as { order_refund_id: string; payment_id: string };
    // `UK-DDMMYYYY-N-RFn`: derived from the order, so it is recoverable after
    // a lost response without needing anything dLocal returned.
    expect(body.order_refund_id).toBe(`${orderNumber}-RF1`);

    const [refund] = await refundsForOrder(orderNumber);
    expect(refund?.orderRefundId).toBe(`${orderNumber}-RF1`);
    expect(refund?.providerRefundId).toMatch(/^REF-4-/);
    expect(refund?.providerRefundId).not.toBe(refund?.orderRefundId);
  });

  it('is never retried on the POST, because a retry could pay the customer twice', async () => {
    const { orderNumber, totalNaira } = await makePaidOrder();
    mockRefundProvider(providerRefund(totalNaira));

    await startRefund({
      orderNumber,
      amountKobo: totalNaira * 100,
      reason: 'Out of stock after payment.',
      actor: STAFF,
    });

    const post = call.mock.calls.find(([options]) => options.path === '/refunds');
    expect(post?.[0].retryable).toBe(false);
  });
});

/* ---------------------------------------------------- partial refunds -- */

describe('startRefund — partial refunds accumulate', () => {
  it('adds each refund to a running total instead of relying on the state', async () => {
    const { orderNumber, totalNaira } = await makePaidOrder();
    const half = (totalNaira * 100) / 2;

    mockRefundProvider(providerRefund(totalNaira / 2));
    const first = await startRefund({
      orderNumber,
      amountKobo: half,
      reason: 'One item returned.',
      actor: STAFF,
    });
    expect(first.ok).toBe(true);

    let order = await orderMoney(orderNumber);
    expect(order.payment_state).toBe('PARTIALLY_REFUNDED');
    expect(order.refunded_kobo).toBe(String(half));
    // No single moment to record while the refund is partial.
    expect(order.refunded_at).toBeNull();

    mockRefundProvider(providerRefund(totalNaira / 2));
    const second = await startRefund({
      orderNumber,
      amountKobo: half,
      reason: 'The other item returned.',
      actor: STAFF,
    });
    expect(second.ok).toBe(true);

    order = await orderMoney(orderNumber);
    // The whole reason `refunded_kobo` exists: two half refunds are
    // indistinguishable from one in the state enum alone, because
    // PARTIALLY_REFUNDED → PARTIALLY_REFUNDED is an idempotent no-op.
    expect(order.refunded_kobo).toBe(String(half * 2));
    expect(order.payment_state).toBe('REFUNDED');
    expect(order.refunded_at).not.toBeNull();

    // Each refund emails its own amount, not the cumulative.
    const refunds = await refundsForOrder(orderNumber);
    expect(refunds).toHaveLength(2);
    expect(refunds.every((refund) => refund.amountKobo === half)).toBe(true);
  });

  it('refuses a refund that would exceed the money actually received', async () => {
    const { orderNumber, totalNaira } = await makePaidOrder();
    mockRefundProvider(providerRefund(totalNaira / 2));
    await startRefund({
      orderNumber,
      amountKobo: (totalNaira * 100) / 2,
      reason: 'Partial return.',
      actor: STAFF,
    });

    call.mockReset();
    const over = await startRefund({
      orderNumber,
      // One kobo more than what is left.
      amountKobo: (totalNaira * 100) / 2 + 1,
      reason: 'Trying to over-refund.',
      actor: STAFF,
    });

    expect(over.ok).toBe(false);
    if (over.ok) return;
    expect(over.reason).toBe('AMOUNT_TOO_LARGE');
    // Refused before the provider was told anything.
    expect(call).not.toHaveBeenCalled();
  });

  it('refuses a refund of zero or less', async () => {
    const { orderNumber } = await makePaidOrder();
    for (const amountKobo of [0, -1]) {
      const result = await startRefund({
        orderNumber,
        amountKobo,
        reason: 'Nonsense amount.',
        actor: STAFF,
      });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.reason).toBe('NOT_REFUNDABLE');
    }
    expect(call).not.toHaveBeenCalled();
  });
});

/* -------------------------------------------------------------- guards -- */

describe('startRefund — what it refuses', () => {
  it('refuses an order that was never paid', async () => {
    const { orderNumber } = await makeOrder();
    const result = await startRefund({
      orderNumber,
      amountKobo: PRICE_KOBO,
      reason: 'Should not be possible.',
      actor: STAFF,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('NOT_REFUNDABLE');
    expect(call).not.toHaveBeenCalled();
  });

  it('refuses an order that does not exist', async () => {
    const result = await startRefund({
      orderNumber: 'UK-01012000-999',
      amountKobo: PRICE_KOBO,
      reason: 'Should not be possible.',
      actor: STAFF,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('NOT_FOUND');
  });

  it('refuses Bank Transfer (Direct Debit), whose refund support is unconfirmed', async () => {
    // dLocal's capability table for payment method `NG` has an "Enrollment
    // Cancellation" row where every other Nigerian method has a "Refunds"
    // row. Rather than guess, the desk is told to arrange it with dLocal.
    const { orderNumber, totalNaira } = await makePaidOrder({ payment_method_id: 'NG' });
    const result = await startRefund({
      orderNumber,
      amountKobo: totalNaira * 100,
      reason: 'Direct debit refund.',
      actor: STAFF,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('METHOD_UNSUPPORTED');
    expect(call).not.toHaveBeenCalled();
  });

  it('allows a method it does not recognise rather than blocking the desk', async () => {
    // The unsupported list is an allowlist of *known* gaps. An unfamiliar
    // method code is far more likely to be a new card brand than a second
    // direct-debit product, and dLocal refusing the refund is a better
    // failure than us refusing it on a guess.
    const { orderNumber, totalNaira } = await makePaidOrder({ payment_method_id: 'XX' });
    mockRefundProvider(providerRefund(totalNaira));
    const result = await startRefund({
      orderNumber,
      amountKobo: totalNaira * 100,
      reason: 'Unfamiliar method.',
      actor: STAFF,
    });
    expect(result.ok).toBe(true);
  });

  it('allows only one open refund per payment, enforced by the database', async () => {
    const { orderNumber, totalNaira } = await makePaidOrder();
    // dLocal answers PENDING, so the first refund stays open.
    mockRefundProvider(providerRefund(totalNaira / 4, { status: 'PENDING', status_code: 100 }));
    const first = await startRefund({
      orderNumber,
      amountKobo: (totalNaira * 100) / 4,
      reason: 'First slice.',
      actor: STAFF,
    });
    expect(first.ok).toBe(true);
    if (first.ok) expect(first.settled).toBe(false);

    const second = await startRefund({
      orderNumber,
      amountKobo: (totalNaira * 100) / 4,
      reason: 'Second slice while the first is open.',
      actor: STAFF,
    });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.reason).toBe('REFUND_IN_FLIGHT');

    // And nothing was written as refunded on the strength of a PENDING.
    const order = await orderMoney(orderNumber);
    expect(order.refunded_kobo).toBe('0');
    expect(order.payment_state).toBe('PAID');
  });
});

/* ------------------------------------------------- provider said no -- */

describe('startRefund — when dLocal refuses', () => {
  it('closes the refund and leaves the money untouched on a rejection', async () => {
    const { orderNumber, totalNaira } = await makePaidOrder();
    mockRefundProvider(
      providerRefund(totalNaira, {
        status: 'REJECTED',
        status_code: 300,
        status_detail: 'The refund was rejected.',
      }),
    );

    const result = await startRefund({
      orderNumber,
      amountKobo: totalNaira * 100,
      reason: 'Attempted.',
      actor: STAFF,
    });
    // `ok: false`, not a settled refund: dLocal answered, and the answer was
    // no. Reporting this as success is the one outcome the order desk must
    // never see, because the message it produces is "Refund sent."
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('PROVIDER_ERROR');
    expect(result.message).toContain('The refund was rejected.');

    // The row is still there, holding dLocal's reason, so the desk can read
    // what happened and the key is not silently reusable.
    const [recorded] = await refundsForOrder(orderNumber);
    expect(recorded?.status).toBe('REJECTED');

    const order = await orderMoney(orderNumber);
    expect(order.refunded_kobo).toBe('0');
    expect(order.payment_state).toBe('PAID');
    expect(await emailsFor(orderNumber)).not.toContain('order.refunded');
  });

  it('closes the refund on an API error, so the key can be tried again', async () => {
    const { orderNumber, totalNaira } = await makePaidOrder();
    call.mockImplementation(async () => {
      throw new DlocalApiError({ status: 400, code: 5001, detail: 'Invalid refund amount' });
    });

    const result = await startRefund({
      orderNumber,
      amountKobo: totalNaira * 100,
      reason: 'Attempted.',
      actor: STAFF,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('PROVIDER_ERROR');

    // dLocal answered — it said no. The row is closed, so the partial unique
    // index does not block a corrected retry.
    const refunds = await refundsForOrder(orderNumber);
    expect(refunds[0]?.status).toBe('REJECTED');
    expect((await orderMoney(orderNumber)).refunded_kobo).toBe('0');
  });

  it('leaves the refund PENDING when we never heard back at all', async () => {
    const { orderNumber, totalNaira } = await makePaidOrder();
    call.mockImplementation(async () => {
      throw new DlocalTransportError('socket hang up', 3);
    });

    const result = await startRefund({
      orderNumber,
      amountKobo: totalNaira * 100,
      reason: 'Attempted.',
      actor: STAFF,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toBe('PROVIDER_ERROR');
      // The operator must not re-submit: the refund may already exist.
      expect(result.message.toLowerCase()).toContain('do not re-submit');
    }

    // This is the one case that must stay open. Closing it would hide a refund
    // that is on its way to the customer.
    const refunds = await refundsForOrder(orderNumber);
    expect(refunds[0]?.status).toBe('PENDING');
    expect((await orderMoney(orderNumber)).refunded_kobo).toBe('0');
  });
});

/* ------------------------------------------------------ notifications -- */

describe('refund notifications', () => {
  it('settles a pending refund from a signed notification', async () => {
    const { orderNumber, totalNaira } = await makePaidOrder();
    const refund = providerRefund(totalNaira, { status: 'PENDING', status_code: 100 });
    mockRefundProvider(refund);

    await startRefund({
      orderNumber,
      amountKobo: totalNaira * 100,
      reason: 'Slow refund.',
      actor: STAFF,
    });
    expect((await orderMoney(orderNumber)).refunded_kobo).toBe('0');

    const outcome = await handleNotification(
      signedNotification({
        ...refund,
        payment_id: 'D-does-not-need-to-match',
        order_refund_id: `${orderNumber}-RF1`,
        status: 'SUCCESS',
        status_code: 200,
      }),
    );

    expect(outcome.ok).toBe(true);
    const order = await orderMoney(orderNumber);
    expect(order.refunded_kobo).toBe(String(totalNaira * 100));
    expect(order.payment_state).toBe('REFUNDED');
  });

  it('settles a redelivered notification exactly once', async () => {
    const { orderNumber, totalNaira } = await makePaidOrder();
    const refund = providerRefund(totalNaira, { status: 'PENDING', status_code: 100 });
    mockRefundProvider(refund);
    await startRefund({
      orderNumber,
      amountKobo: totalNaira * 100,
      reason: 'Slow refund.',
      actor: STAFF,
    });

    const notification = signedNotification({
      ...refund,
      payment_id: 'D-1',
      order_refund_id: `${orderNumber}-RF1`,
      status: 'SUCCESS',
      status_code: 200,
    });

    await handleNotification(notification);
    await handleNotification(notification);
    await handleNotification(notification);

    // Settled once. A double-counted refund would read as twice the money
    // leaving, and on a partial refund it would silently raise the total.
    const order = await orderMoney(orderNumber);
    expect(order.refunded_kobo).toBe(String(totalNaira * 100));
    const refundEmails = (await emailsFor(orderNumber)).filter((t) => t === 'order.refunded');
    expect(refundEmails).toHaveLength(1);
  });

  it('does not read a refund notification as a payment', async () => {
    // A refund body satisfies the payment schema cleanly: it has an id, an
    // amount, a currency and a status. Parsed as a payment, a SUCCESS refund
    // would be looked up as the payment whose id is the *refund's* id — and a
    // match would commit stock for money that had just gone back out.
    const { orderNumber, totalNaira } = await makePaidOrder();
    const before = await orderMoney(orderNumber);

    const outcome = await handleNotification(
      signedNotification({
        id: `REF-4-${crypto.randomUUID()}`,
        payment_id: 'D-unknown-payment',
        amount: totalNaira,
        currency: 'NGN',
        status: 'SUCCESS',
        status_code: 200,
        order_refund_id: 'UK-01012000-999-RF1',
      }),
    );

    // Unmatched, and honest about it — not a 200 that pretends it landed.
    expect(outcome.ok).toBe(false);
    expect(outcome.status).toBe(404);

    const after = await orderMoney(orderNumber);
    expect(after.payment_state).toBe(before.payment_state);
    expect(after.refunded_kobo).toBe('0');
  });

  it('rejects an unsigned refund notification', async () => {
    const { orderNumber, totalNaira } = await makePaidOrder();
    const refund = providerRefund(totalNaira, { status: 'PENDING', status_code: 100 });
    mockRefundProvider(refund);
    await startRefund({
      orderNumber,
      amountKobo: totalNaira * 100,
      reason: 'Slow refund.',
      actor: STAFF,
    });

    const outcome = await handleNotification({
      rawBody: JSON.stringify({
        ...refund,
        payment_id: 'D-1',
        order_refund_id: `${orderNumber}-RF1`,
        status: 'SUCCESS',
      }),
      date: new Date().toISOString(),
      authorization: 'V2-HMAC-SHA256, Signature: deadbeef',
    });

    expect(outcome.ok).toBe(false);
    expect((await orderMoney(orderNumber)).refunded_kobo).toBe('0');
  });

  it('answers 400 to a body that is not JSON', async () => {
    // Asserted here rather than in the dLocal unit test, because the fork
    // between payment and refund notifications is what decodes the body now.
    //
    // The body has to be *signed* to reach the decoder: verification runs
    // first, and an unsigned body is 401 however malformed it is. Signing is
    // over the raw string, so a string that is not JSON signs perfectly well —
    // which is exactly the case this test exists for.
    const date = new Date().toISOString();
    const outcome = await handleNotification({
      rawBody: 'not json at all',
      date,
      authorization: signatureHeader('not json at all', date),
    });
    expect(outcome.ok).toBe(false);
    expect(outcome.status).toBe(400);
  });
});

/* -------------------------------------------------------- reconciler -- */

describe('reconcilePendingRefunds', () => {
  // The sweep is global by design — it exists to find refunds nobody is
  // watching, so it cannot be scoped to one order. That means every PENDING
  // refund left behind by an earlier test in this file is inside its remit,
  // and the single mocked provider id would be written onto all of them,
  // colliding on `refunds_provider_refund_id_key`. Clearing this file's rows
  // first makes each assertion about the order it created. `payments.test.ts`
  // does the same for its own global sweep.
  beforeEach(async () => {
    await query(
      `DELETE FROM refunds WHERE order_id IN (SELECT id FROM orders WHERE contact_name = $1)`,
      [MARKER],
    );
    await query(`DELETE FROM orders WHERE contact_name = $1`, [MARKER]);
  });

  it('settles a refund whose notification never arrived', async () => {
    const { orderNumber, totalNaira } = await makePaidOrder();
    mockRefundProvider(providerRefund(totalNaira, { status: 'PENDING', status_code: 100 }));
    await startRefund({
      orderNumber,
      amountKobo: totalNaira * 100,
      reason: 'Notification will be dropped.',
      actor: STAFF,
    });

    // dLocal has moved on; we were never told.
    mockRefundProvider(providerRefund(totalNaira, { status: 'SUCCESS', status_code: 200 }));
    const swept = await reconcilePendingRefunds({ olderThanMinutes: 0 });

    expect(swept.settled).toBeGreaterThanOrEqual(1);
    const order = await orderMoney(orderNumber);
    expect(order.refunded_kobo).toBe(String(totalNaira * 100));
    expect(order.payment_state).toBe('REFUNDED');
  });

  it('keeps sweeping after a row it cannot settle', async () => {
    // Two orphaned refunds — neither knows dLocal's id, so both are recovered
    // through `GET /orders/refunds/{order_refund_id}`. The mock hands back the
    // same `refund_id` for both, so the second write collides on
    // `refunds_provider_refund_id_key`.
    //
    // Contrived as a mock, but not as a scenario: this sweep is the only thing
    // that rescues a dropped notification, and it runs over every open refund
    // in the system. One row it cannot write — a provider id already recorded
    // against another refund, a payload the schema will not take — must not
    // strand every refund queued behind it. It is counted as unresolved, which
    // is what the operator needs to see.
    const first = await makePaidOrder();
    const second = await makePaidOrder();
    call.mockImplementation(async () => {
      throw new DlocalTransportError('socket hang up', 3);
    });
    for (const order of [first, second]) {
      await startRefund({
        orderNumber: order.orderNumber,
        amountKobo: order.totalNaira * 100,
        reason: 'Both responses lost.',
        actor: STAFF,
      });
    }

    mockRefundProvider(providerRefund(first.totalNaira, { status: 'SUCCESS', status_code: 200 }));
    const swept = await reconcilePendingRefunds({ olderThanMinutes: 0 });

    expect(swept.checked).toBe(2);
    expect(swept.settled).toBe(1);
    expect(swept.unresolved).toBe(1);

    // And the one that did go through really went through, rather than being
    // rolled back alongside its neighbour.
    const settledOrders = await Promise.all(
      [first, second].map((order) => orderMoney(order.orderNumber)),
    );
    expect(settledOrders.filter((order) => order.payment_state === 'REFUNDED')).toHaveLength(1);
  });

  it('leaves a genuinely pending refund alone', async () => {
    const { orderNumber, totalNaira } = await makePaidOrder();
    mockRefundProvider(providerRefund(totalNaira, { status: 'PENDING', status_code: 100 }));
    await startRefund({
      orderNumber,
      amountKobo: totalNaira * 100,
      reason: 'Really is still pending.',
      actor: STAFF,
    });

    const swept = await reconcilePendingRefunds({ olderThanMinutes: 0 });
    expect(swept.stillPending).toBeGreaterThanOrEqual(1);
    expect((await orderMoney(orderNumber)).refunded_kobo).toBe('0');
    expect((await refundsForOrder(orderNumber))[0]?.status).toBe('PENDING');
  });

  it('recovers a refund we never learned dLocal’s id for', async () => {
    const { orderNumber, totalNaira } = await makePaidOrder();
    // The POST never came back, so `provider_refund_id` is null — the only
    // handle we have is the key we wrote before calling.
    call.mockImplementation(async () => {
      throw new DlocalTransportError('socket hang up', 3);
    });
    await startRefund({
      orderNumber,
      amountKobo: totalNaira * 100,
      reason: 'Lost response.',
      actor: STAFF,
    });

    const orphan = await queryMaybe<{ provider_refund_id: string | null }>(
      `SELECT provider_refund_id FROM refunds
         WHERE order_id = (SELECT id FROM orders WHERE order_number = $1)`,
      [orderNumber],
    );
    expect(orphan?.provider_refund_id).toBeNull();

    // It did exist. `GET /orders/refunds/{order_refund_id}` is how we find out.
    mockRefundProvider(providerRefund(totalNaira, { status: 'SUCCESS', status_code: 200 }));
    const swept = await reconcilePendingRefunds({ olderThanMinutes: 0 });

    expect(swept.settled).toBeGreaterThanOrEqual(1);
    const order = await orderMoney(orderNumber);
    expect(order.refunded_kobo).toBe(String(totalNaira * 100));

    const [refund] = await refundsForOrder(orderNumber);
    // And the id swap was handled: dLocal's id came back from `refund_id`.
    expect(refund?.providerRefundId).not.toBeNull();
    expect(refund?.providerRefundId).not.toBe(refund?.orderRefundId);
  });

  it('closes a refund dLocal has never heard of, so the desk is not stuck', async () => {
    const { orderNumber, totalNaira } = await makePaidOrder();
    call.mockImplementation(async () => {
      throw new DlocalTransportError('socket hang up', 3);
    });
    await startRefund({
      orderNumber,
      amountKobo: totalNaira * 100,
      reason: 'Never actually reached dLocal.',
      actor: STAFF,
    });

    // A definite 404 on the merchant key: the refund was never created.
    call.mockImplementation(async () => {
      throw new DlocalApiError({ status: 404, code: 4000, detail: 'Refund not found' });
    });
    await reconcilePendingRefunds({ olderThanMinutes: 0 });

    // Marked CANCELLED rather than left PENDING forever — otherwise the
    // partial unique index would block every future refund on this payment.
    const [refund] = await refundsForOrder(orderNumber);
    expect(refund?.status).toBe('CANCELLED');
    expect((await orderMoney(orderNumber)).refunded_kobo).toBe('0');

    // And a corrected refund can now be sent.
    mockRefundProvider(providerRefund(totalNaira));
    const retry = await startRefund({
      orderNumber,
      amountKobo: totalNaira * 100,
      reason: 'Second attempt.',
      actor: STAFF,
    });
    expect(retry.ok).toBe(true);
  });
});

/* ----------------------------------------------------- amount mismatch -- */

describe('when dLocal refunds a different amount than we asked for', () => {
  it('settles for the provider’s figure and records the mismatch', async () => {
    const { orderNumber, totalNaira } = await makePaidOrder();
    // We ask for the full amount; dLocal reports refunding half.
    mockRefundProvider(providerRefund(totalNaira / 2));

    const result = await startRefund({
      orderNumber,
      amountKobo: totalNaira * 100,
      reason: 'Full refund requested.',
      actor: STAFF,
    });
    expect(result.ok).toBe(true);

    const order = await orderMoney(orderNumber);
    // The money that moved is the provider's figure, not ours. Believing our
    // own request here would overstate what went back to the customer.
    expect(order.refunded_kobo).toBe(String((totalNaira * 100) / 2));
    expect(order.payment_state).toBe('PARTIALLY_REFUNDED');

    // And it is on the record, on both ledgers, because a provider refunding
    // a different figure than requested must never be discovered from a
    // customer complaint.
    const events = await query<{ event_type: string }>(
      `SELECT event_type FROM order_events
         WHERE order_id = (SELECT id FROM orders WHERE order_number = $1)`,
      [orderNumber],
    );
    expect(events.map((e) => e.event_type)).toContain('refund.amount_mismatch');
  });
});

/**
 * The payment lifecycle, against a real database.
 *
 * The mock sits at exactly one place: `dlocalCall`, the function that performs
 * the HTTP request. Everything above it is the real thing — the real request
 * builder, the real Zod validation of dLocal's response shapes, the real HMAC
 * verification of notifications, the real state machine, the real constraints.
 * A test that stubbed `createPayment` would prove only that the test can call
 * its own stub.
 *
 * What is asserted here is what the business cannot survive getting wrong:
 * money recognised that did not arrive, money that arrived and was not
 * recognised, one customer charged twice, or stock sold twice.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { sessionSecret } from '@/lib/config';
import { query, queryMaybe, queryOne } from '@/lib/db';
import { verifyPaymentReturnToken } from '@/lib/payment-return-token';
import { addToCart, getOrCreateCartId } from '@/server/cart';
import { createOrder, type CreateOrderInput } from '@/server/orders';
import type { CartOwner } from '@/server/session';

vi.mock('@/server/dlocal/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/dlocal/client')>();
  return { ...actual, dlocalCall: vi.fn() };
});

const { dlocalCall, DlocalApiError } = await import('@/server/dlocal/client');
const { dlocalSignature, dlocalAuthorization } = await import('@/server/dlocal/signature');
const { expireStalePayments, handleNotification, providerOrderIdFor, startPayment } =
  await import('@/server/payments');

const PREFIX = 'ZZTEST-PAY';
const MARKER = 'ZZTEST-PAY Buyer';
/** ₦20,000. */
const PRICE_KOBO = 2_000_000;

const LOGIN = 'zztest_login';
const SECRET = 'zztest_secret_key';

let categoryId: string;
let productId: string;

const call = vi.mocked(dlocalCall);

/** A dLocal payment object in the shape their API actually returns. */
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

function respond(data: Record<string, unknown>) {
  return { data, status: 200, environment: 'sandbox' as const };
}

/**
 * A provider double that answers per endpoint rather than per call.
 *
 * It matters that `GET /orders/{key}` 404s until the matching POST has
 * happened: that is dLocal's real behaviour for an unused idempotency key, and
 * it is what the timeout-recovery path in `completeAttempt` is written
 * against. A mock that answered every call with the same payment object would
 * hide the recovery branch entirely.
 */
function mockProvider(payment: Record<string, unknown>): void {
  const created = new Set<string>();

  call.mockImplementation(async (options) => {
    if (options.method === 'POST' && options.path === '/payments') {
      const body = options.body as { order_id?: string };
      if (body.order_id) created.add(body.order_id);
      return respond(payment);
    }
    if (options.path.startsWith('/orders/')) {
      const key = decodeURIComponent(options.path.slice('/orders/'.length));
      if (!created.has(key)) {
        throw new DlocalApiError({ status: 404, code: 4000, detail: 'Payment not found' });
      }
      return respond({ payment_id: String(payment.id), status: String(payment.status) });
    }
    if (options.path.startsWith('/payments/')) return respond(payment);
    throw new Error(`unexpected provider call: ${options.method} ${options.path}`);
  });
}

/** Sign a notification body the way dLocal does, so the real verifier runs. */
function signedNotification(payload: Record<string, unknown>) {
  const rawBody = JSON.stringify(payload);
  const date = new Date().toISOString();
  return {
    rawBody,
    date,
    authorization: dlocalAuthorization(
      dlocalSignature({ xLogin: LOGIN, date, body: rawBody, secretKey: SECRET }),
    ),
  };
}

async function makeOrder(): Promise<{
  orderNumber: string;
  orderId: string;
  /** The order's own total, in whole naira — what the provider must charge. */
  totalNaira: number;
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
    // Delivery and tax are part of what dLocal is asked to collect. Hard-coding
    // the item price here would make every amount assertion a lie.
    totalNaira: result.order.totalKobo / 100,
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
});

async function cleanup(): Promise<void> {
  // `refunds.payment_id` is ON DELETE RESTRICT — deliberately, because a
  // refund row is a record that money left, and a cascade would let an order
  // delete erase it. So refunds go first here.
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
  delete process.env.DLOCAL_X_LOGIN;
  delete process.env.DLOCAL_TRANS_KEY;
  delete process.env.DLOCAL_SECRET_KEY;
});

describe('startPayment', () => {
  it('opens attempt 1 keyed by the order number', async () => {
    const { orderNumber, totalNaira } = await makeOrder();
    mockProvider(providerPayment(totalNaira));

    const result = await startPayment({ orderNumber, paymentMethodId: 'CARD' });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.reused).toBe(false);
    expect(result.payment.attempt).toBe(1);
    expect(result.payment.providerOrderId).toBe(orderNumber);
    expect(result.payment.redirectUrl).toBe('https://sandbox.dlocal.com/collect/pay/abc123');
    expect(result.payment.state).toBe('PROCESSING');

    // The provider must return to a scoped capability, not rely on a guest
    // session cookie or treat the redirect itself as payment confirmation.
    const callbackBody = call.mock.calls[0]?.[0]?.body as Record<string, unknown> | undefined;
    const callbackUrl = new URL(String(callbackBody?.callback_url ?? ''));
    const returnToken = callbackUrl.searchParams.get('rt');
    expect(callbackUrl.pathname).toBe(`/orders/${encodeURIComponent(orderNumber)}/pay/return`);
    expect(callbackUrl.searchParams.size).toBe(1);
    expect(returnToken).toBeTruthy();
    expect(
      verifyPaymentReturnToken(
        returnToken ?? '',
        result.payment.orderId,
        result.payment.id,
        sessionSecret(),
      ),
    ).toBe(true);

    // The amount sent is the order's own total, in major units.
    const [sent] = call.mock.calls[0] ?? [];
    expect(sent?.method).toBe('POST');
    expect(sent?.path).toBe('/payments');
    expect(sent?.body).toMatchObject({
      amount: totalNaira,
      currency: 'NGN',
      country: 'NG',
      order_id: orderNumber,
      payment_method_flow: 'REDIRECT',
    });

    expect((await orderState(orderNumber)).payment_state).toBe('PROCESSING');
  });

  it('reuses the live payment instead of opening a second one', async () => {
    const { orderNumber, orderId, totalNaira } = await makeOrder();
    mockProvider(providerPayment(totalNaira));
    await startPayment({ orderNumber });

    // A second press of Pay. The provider must not be called again.
    const second = await startPayment({ orderNumber });

    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.reused).toBe(true);
    expect(call).toHaveBeenCalledTimes(1);

    const rows = await query(`SELECT id FROM payments WHERE order_id = $1`, [orderId]);
    expect(rows).toHaveLength(1);
  });

  it('never opens two payments for one order, even under a concurrent press', async () => {
    const { orderNumber, orderId, totalNaira } = await makeOrder();
    mockProvider(providerPayment(totalNaira));

    const results = await Promise.all([
      startPayment({ orderNumber }),
      startPayment({ orderNumber }),
      startPayment({ orderNumber }),
    ]);

    // At least one press must succeed, and a press that loses the race is
    // told to look again rather than being handed a second payment. What must
    // never happen is two payments — that is one customer charged twice.
    expect(results.some((r) => r.ok)).toBe(true);
    for (const result of results) {
      if (!result.ok) expect(result.reason).toBe('PROVIDER_UNREACHABLE');
    }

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

  it('records a late provider PAID notification after the same attempt was marked FAILED', async () => {
    const before = await stock();
    const { orderNumber, orderId, totalNaira } = await makeOrder();
    const provider = providerPayment(totalNaira);
    mockProvider(provider);
    const started = await startPayment({ orderNumber });
    expect(started.ok).toBe(true);

    const rejected = await handleNotification(
      signedNotification({ ...provider, status: 'REJECTED', status_code: '300', redirect_url: null }),
    );
    expect(rejected.ok).toBe(true);
    expect((await orderState(orderNumber)).payment_state).toBe('FAILED');

    // dLocal's later authenticated notification is authoritative evidence that
    // the same payment did settle. It must repair both payment and order state.
    const paid = await handleNotification(
      signedNotification({ ...provider, status: 'PAID', status_code: '200', redirect_url: null }),
    );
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

  it('suffixes the key on a retry so dLocal does not reject it as a duplicate', async () => {
    const { orderNumber, orderId, totalNaira } = await makeOrder();
    const first = providerPayment(totalNaira);
    mockProvider(first);
    await startPayment({ orderNumber });

    // dLocal rejects the first attempt.
    await handleNotification(
      signedNotification({ ...first, status: 'REJECTED', status_code: '300', redirect_url: null }),
    );

    expect((await orderState(orderNumber)).payment_state).toBe('FAILED');

    // The customer tries again.
    mockProvider(providerPayment(totalNaira));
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
    const { orderNumber, totalNaira } = await makeOrder();
    expect((await stock()).reserved).toBe(before.reserved + 1);

    const provider = providerPayment(totalNaira);
    mockProvider(provider);
    await startPayment({ orderNumber });

    const outcome = await handleNotification(
      signedNotification({ ...provider, status: 'PAID', status_code: '200' }),
    );

    expect(outcome.ok).toBe(true);
    expect(outcome.status).toBe(200);

    const order = await orderState(orderNumber);
    expect(order.payment_state).toBe('PAID');
    expect(order.fulfilment_state).toBe('CONFIRMED');
    expect(order.paid_at).not.toBeNull();

    // The reservation became a real decrement, exactly once.
    const after = await stock();
    expect(after.quantity).toBe(before.quantity - 1);
    expect(after.reserved).toBe(before.reserved);
  });

  it('is idempotent: a redelivered notification does not sell the stock twice', async () => {
    const before = await stock();
    const { orderNumber, totalNaira } = await makeOrder();

    const provider = providerPayment(totalNaira);
    mockProvider(provider);
    await startPayment({ orderNumber });

    const paid = { ...provider, status: 'PAID', status_code: '200' };
    const notification = signedNotification(paid);

    await handleNotification(notification);
    const afterFirst = await stock();

    // dLocal retries the same news up to 12 times over four days.
    await handleNotification(notification);
    await handleNotification(signedNotification(paid));

    expect(await stock()).toEqual(afterFirst);
    expect(afterFirst.quantity).toBe(before.quantity - 1);
    expect((await orderState(orderNumber)).payment_state).toBe('PAID');

    // One recorded event for that status, no matter how many deliveries.
    const events = await query(
      `SELECT id FROM payment_events WHERE provider_event_id = $1`,
      [`${String(provider.id)}:PAID:200`],
    );
    expect(events).toHaveLength(1);
  });

  it('rejects a forged signature and changes nothing', async () => {
    const { orderNumber, totalNaira } = await makeOrder();
    const provider = providerPayment(totalNaira);
    mockProvider(provider);
    await startPayment({ orderNumber });

    const genuine = signedNotification({ ...provider, status: 'PAID', status_code: '200' });
    const outcome = await handleNotification({
      ...genuine,
      authorization: dlocalAuthorization('0'.repeat(64)),
    });

    expect(outcome).toEqual({
      ok: false,
      status: 401,
      note: 'Signature verification failed.',
    });
    expect((await orderState(orderNumber)).payment_state).toBe('PROCESSING');
  });

  it('rejects a body altered after signing', async () => {
    const { orderNumber, totalNaira } = await makeOrder();
    const provider = providerPayment(totalNaira);
    mockProvider(provider);
    await startPayment({ orderNumber });

    const genuine = signedNotification({ ...provider, status: 'PENDING' });
    // Same signature, different body — the attacker's edit.
    const tampered = {
      ...genuine,
      rawBody: genuine.rawBody.replace('"PENDING"', '"PAID"'),
    };

    const outcome = await handleNotification(tampered);

    expect(outcome.ok).toBe(false);
    expect(outcome.status).toBe(401);
    expect((await orderState(orderNumber)).payment_state).toBe('PROCESSING');
  });

  it('does not mark an order paid when the provider amount is not the order total', async () => {
    const { orderNumber, totalNaira } = await makeOrder();
    const provider = providerPayment(totalNaira);
    mockProvider(provider);
    await startPayment({ orderNumber });

    // ₦1 against the real total.
    const outcome = await handleNotification(
      signedNotification({ ...provider, status: 'PAID', status_code: '200', amount: 1 }),
    );

    // Accepted and recorded — dLocal should stop retrying — but not believed.
    expect(outcome.ok).toBe(true);
    const order = await orderState(orderNumber);
    expect(order.payment_state).toBe('PROCESSING');
    expect(order.paid_at).toBeNull();

    const flagged = await queryMaybe<{ id: string }>(
      `SELECT id FROM audit_logs WHERE action = 'payment.amount_mismatch'
        ORDER BY created_at DESC LIMIT 1`,
    );
    expect(flagged).not.toBeNull();
  });

  it('moves a bank-transfer payment to AWAITING_TRANSFER, not PAID', async () => {
    const { orderNumber, totalNaira } = await makeOrder();
    const provider = providerPayment(totalNaira, {
      payment_method_id: 'BT',
      payment_method_flow: 'DIRECT',
      redirect_url: null,
      bank_transfer: { bank_name: 'Test Bank', account_number: '0000000000' },
    });
    mockProvider(provider);

    const result = await startPayment({ orderNumber, paymentMethodId: 'BT' });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.payment.state).toBe('AWAITING_TRANSFER');
    expect(result.payment.bankTransfer).toMatchObject({ bank_name: 'Test Bank' });
    expect((await orderState(orderNumber)).payment_state).toBe('AWAITING_TRANSFER');
  });

  it('strips card data and the payer document before storing the payload', async () => {
    const { orderNumber, totalNaira } = await makeOrder();
    const provider = providerPayment(totalNaira);
    mockProvider(provider);
    await startPayment({ orderNumber });

    await handleNotification(
      signedNotification({
        ...provider,
        status: 'PAID',
        status_code: '200',
        card: { holder_name: 'A Customer', last4: '1234', brand: 'VISA' },
        payer: { name: 'A Customer', email: 'a@example.test', document: '12345678901' },
      }),
    );

    const stored = await queryOne<{ payload: Record<string, unknown> }>(
      `SELECT payload FROM payment_events
        WHERE payment_id = (SELECT id FROM payments
                             WHERE order_id = (SELECT id FROM orders WHERE order_number = $1))
        ORDER BY created_at DESC LIMIT 1`,
      [orderNumber],
    );

    expect(stored.payload).not.toHaveProperty('card');
    expect(stored.payload.payer).not.toHaveProperty('document');
    expect(stored.payload.payer).toMatchObject({ name: 'A Customer' });
  });

  it('refuses a notification for a payment it has never heard of', async () => {
    const outcome = await handleNotification(
      signedNotification(providerPayment(100, { id: 'D-unknown', order_id: 'UK-01012000-999' })),
    );
    expect(outcome).toEqual({ ok: false, status: 404, note: 'No matching payment.' });
  });
});

describe('expireStalePayments', () => {
  /** A moment far enough past every TTL that any candidate is stale. */
  const laterThanEveryTtl = () => new Date(Date.now() + 96 * 3_600_000);

  // The sweep is global by design: it looks at every stale order, not only the
  // ones this file made. So each test starts from a database holding none of
  // its own leftovers and a known stock level — otherwise an abandoned fixture
  // from the startPayment block turns up here as a provider call nobody mocked.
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
    // The regression this whole sweep was rewritten for. A customer who places
    // an order and closes the tab without pressing Pay has no payment row at
    // all, so the old payments-joined query could not see them — and their
    // reservation was held for ever. On the development database that had
    // silently taken a product's entire stock out of sale.
    const before = await stock();
    const { orderNumber } = await makeOrder();
    expect((await stock()).reserved).toBe(before.reserved + 1);
    expect(await queryMaybe(`SELECT id FROM payments WHERE order_id = (
       SELECT id FROM orders WHERE order_number = $1)`, [orderNumber])).toBeNull();

    const result = await expireStalePayments(laterThanEveryTtl());

    expect(result.expired).toBeGreaterThanOrEqual(1);
    expect((await orderState(orderNumber)).payment_state).toBe('EXPIRED');
    expect((await stock()).reserved).toBe(before.reserved);
    // Released, not sold: nobody paid, so the units go back on the shelf.
    expect((await stock()).quantity).toBe(before.quantity);
  });

  it('leaves an order alone while it is younger than the TTL', async () => {
    const { orderNumber } = await makeOrder();
    const reserved = (await stock()).reserved;

    // The default unpaid TTL is 24h and this order was placed moments ago.
    const result = await expireStalePayments(new Date());

    expect(result.expired).toBe(0);
    expect((await orderState(orderNumber)).payment_state).toBe('PENDING');
    expect((await stock()).reserved).toBe(reserved);
  });

  it('gives a bank transfer a longer window than an abandoned card payment', async () => {
    const { orderNumber, totalNaira } = await makeOrder();
    mockProvider(
      providerPayment(totalNaira, {
        payment_method_flow: 'DIRECT',
        payment_method_id: 'BT',
        redirect_url: null,
        bank_transfer: { bank_name: 'Test Bank', account_number: '0000000000' },
      }),
    );
    const started = await startPayment({ orderNumber, paymentMethodId: 'BT' });
    expect(started.ok).toBe(true);
    expect((await orderState(orderNumber)).payment_state).toBe('AWAITING_TRANSFER');

    // 25 hours: past the 24h unpaid TTL, well inside the 72h transfer window.
    // A customer standing in a bank queue must not lose their order.
    const early = await expireStalePayments(new Date(Date.now() + 25 * 3_600_000));
    expect(early.expired).toBe(0);
    expect((await orderState(orderNumber)).payment_state).toBe('AWAITING_TRANSFER');

    const late = await expireStalePayments(laterThanEveryTtl());
    expect(late.expired).toBeGreaterThanOrEqual(1);
    expect((await orderState(orderNumber)).payment_state).toBe('EXPIRED');
  });

  it('asks dLocal before expiring, and records a payment it finds', async () => {
    // The failure this guards against is the worst one available: a
    // notification that never arrived, turned by a sweep into a cancelled
    // order the customer has already paid for.
    const { orderNumber, totalNaira } = await makeOrder();
    const payment = providerPayment(totalNaira);
    mockProvider(payment);
    expect((await startPayment({ orderNumber, paymentMethodId: 'CARD' })).ok).toBe(true);

    const before = await stock();
    // Money arrived at dLocal; the webhook never reached us.
    payment.status = 'PAID';
    payment.status_code = '200';

    const result = await expireStalePayments(laterThanEveryTtl());

    expect(result.rescued).toBe(1);
    expect(result.expired).toBe(0);
    // Refresh uses the provider's read-only status endpoint and never creates
    // a replacement charge just to learn whether the original one settled.
    expect(
      call.mock.calls.filter(([options]) => options.method === 'POST' && options.path === '/payments'),
    ).toHaveLength(1);
    expect(
      call.mock.calls.some(
        ([options]) => options.method === 'GET' && options.path.endsWith('/status'),
      ),
    ).toBe(true);
    const order = await orderState(orderNumber);
    expect(order.payment_state).toBe('PAID');
    expect(order.paid_at).not.toBeNull();
    // Paid means sold, not released: the reservation becomes a decrement.
    expect((await stock()).quantity).toBe(before.quantity - 1);
    expect((await stock()).reserved).toBe(before.reserved - 1);
  });

  it('records an oversell rather than refusing a payment that settles after expiry', async () => {
    // A bank transfer raised on Monday can settle on Thursday, after the sweep
    // gave up and released the stock. `commit_stock` used to decrement past a
    // CHECK (quantity >= 0), which aborted the webhook transaction and returned
    // a 500 — so dLocal would retry for four days, fail identically each time,
    // and the money would be collected against no order at all. Overselling one
    // unit is an operations problem; refusing confirmed money is not.
    const { orderNumber, orderId, totalNaira } = await makeOrder();
    const payment = providerPayment(totalNaira, {
      payment_method_flow: 'DIRECT',
      payment_method_id: 'BT',
      redirect_url: null,
      bank_transfer: { bank_name: 'Test Bank', account_number: '0000000000' },
    });
    mockProvider(payment);
    expect((await startPayment({ orderNumber, paymentMethodId: 'BT' })).ok).toBe(true);

    expect((await expireStalePayments(laterThanEveryTtl())).expired).toBeGreaterThanOrEqual(1);
    expect((await orderState(orderNumber)).payment_state).toBe('EXPIRED');

    const restore = (await stock()).quantity;
    try {
      // Everything sold to somebody else while this order sat expired.
      await query(`UPDATE inventory SET quantity = 0 WHERE product_id = $1`, [productId]);

      const notification = signedNotification({ ...payment, status: 'PAID', status_code: '200' });
      const outcome = await handleNotification(notification);

      // Accepted, not rejected. A 500 here is dLocal retrying for four days.
      expect(outcome.ok).toBe(true);
      expect(outcome.status).toBe(200);
      expect((await orderState(orderNumber)).payment_state).toBe('PAID');
      // Floored rather than negative, so the CHECK constraint cannot abort it.
      expect((await stock()).quantity).toBe(0);

      const flagged = await queryMaybe<{ metadata: { shortfall: number } }>(
        `SELECT metadata FROM audit_logs
          WHERE action = 'inventory.oversold' AND entity_id = $1`,
        [orderId],
      );
      expect(flagged).not.toBeNull();
      expect(flagged?.metadata.shortfall).toBe(1);
    } finally {
      await query(`UPDATE inventory SET quantity = $2 WHERE product_id = $1`, [
        productId,
        restore,
      ]);
    }
  });
});

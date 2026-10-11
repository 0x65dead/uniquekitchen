/**
 * The staff order desk, against a real database.
 *
 * Orders here are made PAID the way the application makes them PAID — a real
 * `startPayment` followed by a real signed webhook, with the mock at
 * `dlocalCall` and nothing above it. That matters more than usual for this
 * file: half of what it asserts is about stock, and stock only reaches the
 * state these tests reason about because `commit_stock` ran on the paid path.
 * An order hand-written into `payment_state = 'PAID'` would have its units
 * still sitting in `reserved`, and every restock assertion below would be
 * checking a fiction.
 *
 * What is asserted is what the desk cannot survive getting wrong: goods moved
 * before money arrived, a customer emailed twice for one click, a customer
 * emailed for an internal warehouse step, units lost on cancellation, units
 * conjured by cancelling twice, or a change recorded with nobody's name on it.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { query, queryMaybe, queryOne } from '@/lib/db';
import { addToCart, getOrCreateCartId } from '@/server/cart';
import { createOrder, type CreateOrderInput } from '@/server/orders';
import type { CartOwner, SessionUser } from '@/server/session';

vi.mock('@/server/dlocal/client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/server/dlocal/client')>();
  return { ...actual, dlocalCall: vi.fn() };
});

const { dlocalCall, DlocalApiError } = await import('@/server/dlocal/client');
const { dlocalSignature, dlocalAuthorization } = await import('@/server/dlocal/signature');
const { handleNotification, startPayment } = await import('@/server/payments');
const { advanceFulfilment, listOrders } = await import('@/server/admin-orders');

const PREFIX = 'ZZTEST-ADM';
const MARKER = 'ZZTEST-ADM Buyer';
const STAFF_EMAIL = 'zztest-adm-staff@uniquekitchen.test';
const CUSTOMER_EMAIL = 'zztest-adm-customer@uniquekitchen.test';
/** ₦20,000. */
const PRICE_KOBO = 2_000_000;
const STARTING_STOCK = 500;

const LOGIN = 'zztest_login';
const SECRET = 'zztest_secret_key';

let productId: string;
let staff: SessionUser;
let customer: SessionUser;

const call = vi.mocked(dlocalCall);

/* ----------------------------------------------------------- fixtures -- */

function providerPayment(amountNaira: number, over: Record<string, unknown> = {}) {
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

function mockProvider(payment: Record<string, unknown>): void {
  const created = new Set<string>();
  call.mockImplementation(async (options) => {
    if (options.method === 'POST' && options.path === '/payments') {
      const body = options.body as { order_id?: string };
      if (body.order_id) created.add(body.order_id);
      return { data: payment, status: 200, environment: 'sandbox' as const };
    }
    if (options.path.startsWith('/orders/')) {
      const key = decodeURIComponent(options.path.slice('/orders/'.length));
      if (!created.has(key)) {
        throw new DlocalApiError({ status: 404, code: 4000, detail: 'Payment not found' });
      }
      return {
        data: { payment_id: String(payment.id), status: String(payment.status) },
        status: 200,
        environment: 'sandbox' as const,
      };
    }
    if (options.path.startsWith('/payments/')) {
      return { data: payment, status: 200, environment: 'sandbox' as const };
    }
    throw new Error(`unexpected provider call: ${options.method} ${options.path}`);
  });
}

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

async function makeOrder(quantity = 1): Promise<{ orderNumber: string; totalNaira: number }> {
  const owner: CartOwner = { kind: 'guest', cartToken: crypto.randomUUID() };
  const added = await addToCart(owner, { productId, variantId: null, quantity });
  if (!added.ok) throw new Error(`fixture setup failed: ${added.message}`);
  const cartId = await getOrCreateCartId(owner);

  const result = await createOrder({
    cartId,
    ownerKey: `guest:${owner.cartToken}`,
    userId: null,
    contactName: MARKER,
    contactEmail: CUSTOMER_EMAIL,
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

/** An order that really went through the paid path, stock committed and all. */
async function makePaidOrder(quantity = 1): Promise<string> {
  // Note what this leaves behind: the paid webhook sets `fulfilment_state` to
  // CONFIRMED itself, in the same statement as `payment_state = 'PAID'`. So an
  // order arriving at the desk is already CONFIRMED and the customer has
  // already had `payment.succeeded`. Every expectation below starts there.
  const { orderNumber, totalNaira } = await makeOrder(quantity);
  const payment = providerPayment(totalNaira);
  mockProvider(payment);
  const started = await startPayment({ orderNumber, paymentMethodId: 'CARD' });
  if (!started.ok) throw new Error(`fixture setup failed: ${started.reason}`);

  const paid = providerPayment(totalNaira, { id: payment.id, status: 'PAID', status_code: '200' });
  mockProvider(paid);
  await handleNotification(signedNotification({ ...paid, order_id: orderNumber }));

  const state = await orderRow(orderNumber);
  if (state.payment_state !== 'PAID') {
    throw new Error(`fixture setup failed: order is ${state.payment_state}, not PAID`);
  }
  return orderNumber;
}

async function orderRow(orderNumber: string) {
  return queryOne<{
    id: string;
    payment_state: string;
    fulfilment_state: string;
    tracking_number: string | null;
    cancelled_at: Date | null;
  }>(
    `SELECT id, payment_state, fulfilment_state, tracking_number, cancelled_at
       FROM orders WHERE order_number = $1`,
    [orderNumber],
  );
}

async function stock(): Promise<{ quantity: number; reserved: number }> {
  return queryOne<{ quantity: number; reserved: number }>(
    `SELECT quantity, reserved FROM inventory WHERE product_id = $1`,
    [productId],
  );
}

/** Templates queued for one order, oldest first. */
async function emailsFor(orderNumber: string): Promise<string[]> {
  const rows = await query<{ template: string }>(
    `SELECT template FROM notifications
      WHERE payload ->> 'orderNumber' = $1
      ORDER BY created_at, template`,
    [orderNumber],
  );
  return rows.map((row) => row.template);
}

async function eventsFor(orderId: string) {
  return query<{
    event_type: string;
    from_state: string | null;
    to_state: string | null;
    actor_id: string | null;
    message: string | null;
  }>(
    `SELECT event_type, from_state, to_state, actor_id, message
       FROM order_events WHERE order_id = $1 AND event_type = 'fulfilment.changed'
      ORDER BY created_at`,
    [orderId],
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
  const product = await queryOne<{ id: string }>(
    `INSERT INTO products (sku, name, slug, category_id, price_kobo, status, published_at)
     VALUES ($1, $2, $3, $4, $5, 'PUBLISHED', now()) RETURNING id`,
    [`${PREFIX}-ITEM`, 'Test desk item', `${PREFIX.toLowerCase()}-item`, category.id, PRICE_KOBO],
  );
  productId = product.id;

  await query(
    `INSERT INTO inventory (product_id, variant_id, quantity, track_inventory)
     VALUES ($1, NULL, $2, true)`,
    [productId, STARTING_STOCK],
  );

  // Real rows: `order_events.actor_id` is a foreign key, so an invented uuid
  // would make every write in this file fail on the constraint rather than on
  // the thing being tested.
  const staffRow = await queryOne<{ id: string }>(
    `INSERT INTO users (email, full_name, role, email_verified_at)
     VALUES ($1, $2, 'STAFF', now()) RETURNING id`,
    [STAFF_EMAIL, 'ZZTEST Desk Staff'],
  );
  staff = {
    id: staffRow.id,
    email: STAFF_EMAIL,
    fullName: 'ZZTEST Desk Staff',
    phone: null,
    role: 'STAFF',
    emailVerifiedAt: new Date(),
  };

  const customerRow = await queryOne<{ id: string }>(
    `INSERT INTO users (email, full_name, role, email_verified_at)
     VALUES ($1, $2, 'CUSTOMER', now()) RETURNING id`,
    [CUSTOMER_EMAIL, 'ZZTEST Desk Customer'],
  );
  customer = {
    id: customerRow.id,
    email: CUSTOMER_EMAIL,
    fullName: 'ZZTEST Desk Customer',
    phone: null,
    role: 'CUSTOMER',
    emailVerifiedAt: new Date(),
  };
});

beforeEach(() => {
  call.mockReset();
});

async function cleanup(): Promise<void> {
  await query(`DELETE FROM notifications WHERE recipient = $1`, [CUSTOMER_EMAIL]);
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
  await query(`DELETE FROM users WHERE email IN ($1, $2)`, [STAFF_EMAIL, CUSTOMER_EMAIL]);
}

afterAll(async () => {
  await cleanup();
  delete process.env.PAYMENT_PROVIDER;
  delete process.env.DLOCAL_X_LOGIN;
  delete process.env.DLOCAL_TRANS_KEY;
  delete process.env.DLOCAL_SECRET_KEY;
});

/* ------------------------------------------------------ authorisation -- */

describe('authorisation', () => {
  it('refuses a signed-in customer and changes nothing', async () => {
    const orderNumber = await makePaidOrder();

    const result = await advanceFulfilment({ orderNumber, to: 'PROCESSING', actor: customer });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('forbidden');
    // The point of the assertion: not just that it said no, but that it did
    // nothing. A guard that returns an error after writing is not a guard.
    expect((await orderRow(orderNumber)).fulfilment_state).toBe('CONFIRMED');
  });

  it('does not reveal whether an order exists to a non-staff caller', async () => {
    const real = await makePaidOrder();
    const fake = 'UK-01012020-9999';

    const [a, b] = await Promise.all([
      advanceFulfilment({ orderNumber: real, to: 'PROCESSING', actor: customer }),
      advanceFulfilment({ orderNumber: fake, to: 'PROCESSING', actor: customer }),
    ]);

    expect(a.ok).toBe(false);
    expect(b.ok).toBe(false);
    if (a.ok || b.ok) return;
    expect(a.reason).toBe(b.reason);
    expect(a.message).toBe(b.message);
  });
});

/* -------------------------------------------------------- transitions -- */

describe('advanceFulfilment', () => {
  it('will not move goods before payment arrives', async () => {
    const { orderNumber } = await makeOrder();

    const result = await advanceFulfilment({ orderNumber, to: 'CONFIRMED', actor: staff });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('invalid-transition');
    expect(result.message).toMatch(/before payment/i);
    expect(result.allowed).toEqual(['CANCELLED']);
    expect(await emailsFor(orderNumber)).toEqual(['order.created']);
  });

  it('refuses to skip states', async () => {
    const orderNumber = await makePaidOrder();

    const result = await advanceFulfilment({ orderNumber, to: 'SHIPPED', actor: staff });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('invalid-transition');
    expect(result.allowed).toEqual(['PROCESSING', 'CANCELLED']);
  });

  it('accepts a paid order into production, queues one email and names who did it', async () => {
    const orderNumber = await makePaidOrder();

    const result = await advanceFulfilment({
      orderNumber,
      to: 'PROCESSING',
      actor: staff,
      note: 'Stock checked on the floor.',
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result).toMatchObject({ from: 'CONFIRMED', to: 'PROCESSING', changed: true });
    expect(result.emailQueued).toBe(true);

    const row = await orderRow(orderNumber);
    expect(row.fulfilment_state).toBe('PROCESSING');
    // `order.confirmed` is sent here, not on payment. See the note on
    // FULFILMENT_EMAILS: this is the moment its copy actually describes.
    expect(await emailsFor(orderNumber)).toEqual([
      'order.created',
      'payment.succeeded',
      'order.confirmed',
    ]);

    const [event] = await eventsFor(row.id);
    expect(event).toMatchObject({
      from_state: 'CONFIRMED',
      to_state: 'PROCESSING',
      actor_id: staff.id,
      message: 'Stock checked on the floor.',
    });
  });

  it('is idempotent when the same change is submitted twice', async () => {
    const orderNumber = await makePaidOrder();
    await advanceFulfilment({ orderNumber, to: 'PROCESSING', actor: staff });

    const again = await advanceFulfilment({ orderNumber, to: 'PROCESSING', actor: staff });

    expect(again.ok).toBe(true);
    if (!again.ok) return;
    expect(again.changed).toBe(false);
    expect(again.emailQueued).toBe(false);
    // The customer hears about it once, not once per click.
    expect(await emailsFor(orderNumber)).toEqual([
      'order.created',
      'payment.succeeded',
      'order.confirmed',
    ]);
  });

  it('emails the customer at the four steps they care about and no others', async () => {
    const orderNumber = await makePaidOrder();
    const march = [
      'PROCESSING',
      'READY_TO_SHIP',
      'SHIPPED',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
    ] as const;

    for (const to of march) {
      const step = await advanceFulfilment({
        orderNumber,
        to,
        actor: staff,
        trackingNumber: to === 'SHIPPED' ? 'GIG-0099123' : null,
      });
      expect(step.ok, `${to} should be reachable`).toBe(true);
    }

    const row = await orderRow(orderNumber);
    expect(row.fulfilment_state).toBe('DELIVERED');
    // Recorded on the way through SHIPPED and not overwritten by later steps.
    expect(row.tracking_number).toBe('GIG-0099123');

    expect(await emailsFor(orderNumber)).toEqual([
      'order.created',
      'payment.succeeded',
      'order.confirmed',
      'order.shipped',
      'order.out_for_delivery',
      'order.delivered',
    ]);
    expect(await eventsFor(row.id)).toHaveLength(march.length);
  });
});

/* --------------------------------------------------------------- stock -- */

describe('stock corrections', () => {
  it('releases the reservation when an unpaid order is cancelled', async () => {
    const before = await stock();
    const { orderNumber } = await makeOrder(3);
    expect((await stock()).reserved).toBe(before.reserved + 3);

    const result = await advanceFulfilment({
      orderNumber,
      to: 'CANCELLED',
      actor: staff,
      note: 'Customer changed their mind before paying.',
    });

    expect(result.ok).toBe(true);
    const after = await stock();
    expect(after.reserved).toBe(before.reserved);
    // Nothing was ever taken off the shelf, so nothing goes back on it.
    expect(after.quantity).toBe(before.quantity);

    const row = await orderRow(orderNumber);
    expect(row.cancelled_at).not.toBeNull();
    expect(await emailsFor(orderNumber)).toContain('order.cancelled');
  });

  it('puts units back on the shelf when a paid order is cancelled', async () => {
    const before = await stock();
    const orderNumber = await makePaidOrder(4);
    // The paid path committed the reservation: four units really left.
    const committed = await stock();
    expect(committed.quantity).toBe(before.quantity - 4);
    expect(committed.reserved).toBe(before.reserved);

    const result = await advanceFulfilment({ orderNumber, to: 'CANCELLED', actor: staff });

    expect(result.ok).toBe(true);
    const after = await stock();
    expect(after.quantity).toBe(before.quantity);
    expect(after.reserved).toBe(before.reserved);

    const { id } = await orderRow(orderNumber);
    const movement = await queryMaybe<{ delta: number; reason: string; actor_id: string | null }>(
      `SELECT delta, reason, actor_id FROM inventory_movements
        WHERE order_id = $1 AND reason = 'RETURN'`,
      [id],
    );
    expect(movement).not.toBeNull();
    expect(movement?.delta).toBe(4);
    expect(movement?.actor_id).toBe(staff.id);
  });

  it('does not conjure stock by cancelling an order the expiry sweep already released', async () => {
    const before = await stock();
    const { orderNumber } = await makeOrder(2);
    const { id } = await orderRow(orderNumber);

    // What the sweep leaves behind: payment dead, reservation already gone,
    // fulfilment untouched. Cancelling from here must not release again.
    await query(`SELECT release_stock(i.id, 2) FROM inventory i WHERE i.product_id = $1`, [
      productId,
    ]);
    await query(`UPDATE orders SET payment_state = 'EXPIRED' WHERE id = $1`, [id]);
    expect(await stock()).toEqual(before);

    const result = await advanceFulfilment({ orderNumber, to: 'CANCELLED', actor: staff });

    expect(result.ok).toBe(true);
    expect(await stock()).toEqual(before);
  });

  it('returns units when a delivered order comes back', async () => {
    const before = await stock();
    const orderNumber = await makePaidOrder(2);
    for (const to of ['PROCESSING', 'READY_TO_SHIP', 'SHIPPED'] as const) {
      await advanceFulfilment({ orderNumber, to, actor: staff });
    }
    expect((await stock()).quantity).toBe(before.quantity - 2);

    const result = await advanceFulfilment({
      orderNumber,
      to: 'RETURNED',
      actor: staff,
      note: 'Damaged in transit.',
    });

    expect(result.ok).toBe(true);
    expect((await stock()).quantity).toBe(before.quantity);
    // RETURNED restocks and says nothing to the customer about money. The
    // refund flow exists now, but it is a separate action: `order.refunded` is
    // queued by `settleRefund` when dLocal confirms the money went back, not
    // by a staff member moving a warehouse state. Sending it here would tell
    // the customer they had been refunded before any refund existed.
    expect(await emailsFor(orderNumber)).not.toContain('order.refunded');
  });
});

/* ------------------------------------------------------------ listing -- */

describe('listOrders', () => {
  it('finds an order by its number, however it was typed', async () => {
    const orderNumber = await makePaidOrder();

    for (const term of [orderNumber, orderNumber.toLowerCase(), orderNumber.slice(3)]) {
      const page = await listOrders({ search: term });
      expect(
        page.rows.map((row) => row.orderNumber),
        `searching for ${term}`,
      ).toContain(orderNumber);
    }
  });

  it('filters by fulfilment state', async () => {
    const moved = await makePaidOrder();
    const left = await makePaidOrder();
    await advanceFulfilment({ orderNumber: moved, to: 'PROCESSING', actor: staff });

    const processing = await listOrders({ fulfilmentState: 'PROCESSING', search: MARKER });
    const numbers = processing.rows.map((row) => row.orderNumber);

    expect(numbers).toContain(moved);
    // `left` is still CONFIRMED, where the webhook left it.
    expect(numbers).not.toContain(left);
    expect(processing.rows.every((row) => row.fulfilmentState === 'PROCESSING')).toBe(true);
  });

  it('reports the customer, destination and item count for the queue', async () => {
    const orderNumber = await makePaidOrder(3);

    const page = await listOrders({ search: orderNumber });
    const row = page.rows.find((candidate) => candidate.orderNumber === orderNumber);

    expect(row).toBeDefined();
    expect(row?.customerName).toBe(MARKER);
    expect(row?.customerEmail).toBe(CUSTOMER_EMAIL);
    expect(row?.destination).toBe('Lagos, Lagos');
    expect(row?.itemCount).toBe(3);
    expect(row?.guest).toBe(true);
    expect(row?.paymentState).toBe('PAID');
  });

  it('treats a search containing wildcards as literal text', async () => {
    await makePaidOrder();

    const page = await listOrders({ search: '%' });

    // If `%` reached LIKE unescaped this would match every order in the table.
    expect(page.rows).toHaveLength(0);
  });
});

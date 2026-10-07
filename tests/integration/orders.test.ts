/**
 * Order creation, proven against a real database.
 *
 * The properties here are the ones the business cannot recover from if they
 * are wrong: an order number that repeats, stock sold twice, a total that does
 * not match what the customer was shown, a double-tapped button that charges
 * twice. None of them can be demonstrated against a fake — they are enforced
 * by constraints, row locks and an atomic upsert, so the database has to be
 * real for the test to mean anything.
 *
 * Fixtures live under a `ZZTEST-ORDER` prefix and every order carries a marker
 * contact name, so cleanup is exact and the suite neither depends on seed data
 * nor disturbs it.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { receiptTokenSecret } from '@/lib/config';
import { query, queryMaybe, queryOne } from '@/lib/db';
import { deriveVerificationToken } from '@/lib/verification';
import { addToCart, getOrCreateCartId } from '@/server/cart';
import { createOrder, type CreateOrderInput } from '@/server/orders';
import type { CartOwner } from '@/server/session';

const PREFIX = 'ZZTEST-ORDER';
/** Every order this suite creates carries this, so cleanup can find them all. */
const MARKER = 'ZZTEST-ORDER Buyer';
const PROMO_CODE = 'ZZTESTORDERTEN';
const LIMITED_CODE = 'ZZTESTORDERONE';

/** ₦150,000. Two of them clear Lagos's ₦250,000 free-delivery threshold. */
const STANDARD_KOBO = 15_000_000;
/** ₦5,000. */
const CHEAP_KOBO = 500_000;
/*
 * The Lagos zone fee used to be added to every order placed in this suite.
 * `9dc9a1f` stopped charging for delivery online, so no total references it
 * any more and the constant is gone rather than left to mislead the next
 * person reading these expectations.
 */

interface Fixtures {
  categoryId: string;
  /** Tracked, 10 in stock. */
  standardId: string;
  /** Tracked, 3 in stock — used to prove the stock cap and the sold-out path. */
  scarceId: string;
  /** Made to order. */
  quoteId: string;
  /** Not tracked; proves `reserve_stock` is still safe to call. */
  untrackedId: string;
}

let fx: Fixtures;

/**
 * A distinct guest cart per test, so no test can inherit another's state.
 * Typed as the guest arm of the union rather than `CartOwner`, so the token is
 * a string here and the owner key can be built without a null branch.
 */
function guest(): { kind: 'guest'; cartToken: string } {
  return { kind: 'guest', cartToken: crypto.randomUUID() };
}

async function insertProduct(options: {
  suffix: string;
  priceKobo: number;
  requiresQuote?: boolean;
}): Promise<string> {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO products (sku, name, slug, category_id, price_kobo, status, requires_quote, published_at)
     VALUES ($1, $2, $3, $4, $5, 'PUBLISHED', $6, now())
     RETURNING id`,
    [
      `${PREFIX}-${options.suffix}`,
      `Test ${options.suffix}`,
      `${PREFIX.toLowerCase()}-${options.suffix.toLowerCase()}`,
      fx.categoryId,
      options.priceKobo,
      options.requiresQuote ?? false,
    ],
  );
  return row.id;
}

async function setStock(
  productId: string,
  quantity: number,
  trackInventory = true,
): Promise<void> {
  await query(
    `INSERT INTO inventory (product_id, variant_id, quantity, track_inventory)
     VALUES ($1, NULL, $2, $3)`,
    [productId, quantity, trackInventory],
  );
}

/** Build a guest cart holding the given lines, and return what checkout needs. */
async function cartWith(
  lines: { productId: string; quantity: number }[],
): Promise<{ owner: CartOwner; cartId: string; ownerKey: string }> {
  const owner = guest();
  for (const line of lines) {
    const result = await addToCart(owner, {
      productId: line.productId,
      variantId: null,
      quantity: line.quantity,
    });
    if (!result.ok) throw new Error(`fixture setup failed: ${result.message}`);
  }
  const cartId = await getOrCreateCartId(owner);
  return { owner, cartId, ownerKey: `guest:${owner.cartToken}` };
}

function checkout(
  over: { cartId: string; ownerKey: string } & Partial<CreateOrderInput>,
): CreateOrderInput {
  return {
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
    ...over,
  } as CreateOrderInput;
}

/** How many orders this suite has placed so far, by its marker contact name. */
async function countOrdersPlaced(): Promise<number> {
  const row = await queryOne<{ n: number }>(
    `SELECT count(*)::int AS n FROM orders WHERE contact_name = $1`,
    [MARKER],
  );
  return row.n;
}

/** The daily counter, read without advancing it. */
async function sequenceValue(): Promise<number> {
  const row = await queryMaybe<{ last_value: number }>(
    `SELECT last_value FROM order_daily_sequences
      WHERE prefix = 'UK' AND day = (now() AT TIME ZONE 'Africa/Lagos')::date`,
  );
  return row?.last_value ?? 0;
}

async function reservedFor(productId: string): Promise<number> {
  const row = await queryOne<{ reserved: number }>(
    `SELECT reserved FROM inventory WHERE product_id = $1`,
    [productId],
  );
  return row.reserved;
}

beforeAll(async () => {
  await cleanup();

  const category = await queryOne<{ id: string }>(
    `INSERT INTO categories (name, slug) VALUES ($1, $2) RETURNING id`,
    [`Test ${PREFIX}`, PREFIX.toLowerCase()],
  );
  fx = { categoryId: category.id } as Fixtures;

  // Generous on purpose. Every order in this file reserves stock and nothing
  // in it pays or cancels, so reservations accumulate for the whole run; a
  // realistic shelf quantity would run out halfway through and fail later
  // tests for a reason that has nothing to do with what they assert.
  fx.standardId = await insertProduct({ suffix: 'STANDARD', priceKobo: STANDARD_KOBO });
  await setStock(fx.standardId, 500);

  fx.scarceId = await insertProduct({ suffix: 'SCARCE', priceKobo: CHEAP_KOBO });
  await setStock(fx.scarceId, 3);

  fx.quoteId = await insertProduct({ suffix: 'QUOTE', priceKobo: 0, requiresQuote: true });
  await setStock(fx.quoteId, 0, false);

  fx.untrackedId = await insertProduct({ suffix: 'UNTRACKED', priceKobo: CHEAP_KOBO });
  await setStock(fx.untrackedId, 0, false);

  await query(
    `INSERT INTO promotions (code, type, value, min_order_kobo, is_active)
     VALUES ($1, 'PERCENTAGE', 10, 0, true)`,
    [PROMO_CODE],
  );
  await query(
    `INSERT INTO promotions (code, type, value, min_order_kobo, is_active, usage_limit)
     VALUES ($1, 'PERCENTAGE', 10, 0, true, 1)`,
    [LIMITED_CODE],
  );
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
       SELECT ci.cart_id FROM cart_items ci
         JOIN products p ON p.id = ci.product_id
        WHERE p.sku LIKE $1)`,
    [`${PREFIX}%`],
  );
  await query(`DELETE FROM promotions WHERE code IN ($1, $2)`, [PROMO_CODE, LIMITED_CODE]);
  await query(`DELETE FROM products WHERE sku LIKE $1`, [`${PREFIX}%`]);
  await query(`DELETE FROM categories WHERE slug = $1`, [PREFIX.toLowerCase()]);
}

afterAll(cleanup);

/* ------------------------------------------------------------- the basics -- */

describe('createOrder', () => {
  it('creates an order numbered UK-DDMMYYYY-N, unpaid and unfulfilled', async () => {
    const before = await sequenceValue();
    const cart = await cartWith([{ productId: fx.standardId, quantity: 1 }]);

    const result = await createOrder(checkout(cart));

    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.reused).toBe(false);
    expect(result.order.orderNumber).toMatch(/^UK-\d{8}-[1-9]\d*$/);
    expect(result.order.orderNumber.endsWith(`-${before + 1}`)).toBe(true);
    // The money has not moved, and the order says so.
    expect(result.order.paymentState).toBe('PENDING');
    expect(result.order.fulfilmentState).toBe('UNFULFILLED');
  });

  it('prices from the catalogue and the delivery zone, not from the caller', async () => {
    const cart = await cartWith([{ productId: fx.standardId, quantity: 1 }]);
    const result = await createOrder(checkout(cart));
    if (!result.ok) throw new Error(result.message);

    const row = await queryOne<{
      subtotal_kobo: string;
      discount_kobo: string;
      delivery_kobo: string;
      tax_kobo: string;
      total_kobo: string;
      delivery_zone_id: string | null;
      estimated_delivery_from: Date | null;
      estimated_delivery_to: Date | null;
    }>(
      `SELECT subtotal_kobo::text, discount_kobo::text, delivery_kobo::text,
              tax_kobo::text, total_kobo::text, delivery_zone_id,
              estimated_delivery_from, estimated_delivery_to
         FROM orders WHERE id = $1`,
      [result.order.id],
    );

    expect(Number(row.subtotal_kobo)).toBe(STANDARD_KOBO);
    expect(Number(row.discount_kobo)).toBe(0);

    /*
     * No delivery money, by design, since `9dc9a1f` — "confirm delivery fee
     * separately after checkout". The customer-facing copy on the same path
     * says it outright: "Delivery is not charged online. After your order is
     * confirmed, the delivery partner will contact you to confirm the
     * destination and current service fee before dispatch."
     *
     * This test used to assert the Lagos zone fee was added to the order. The
     * assertion is inverted rather than deleted, because the property that
     * matters is still a property about money: the order is written with the
     * goods total and nothing else, so an order can never be charged for a
     * delivery nobody quoted. The test's name — pricing comes from the
     * catalogue, not the caller — is unchanged and still the point.
     */
    expect(Number(row.delivery_kobo)).toBe(0);
    expect(Number(row.total_kobo)).toBe(STANDARD_KOBO);

    /*
     * The zone is not resolved at all now, so the order carries no zone and no
     * estimate. Asserted explicitly: these three columns are read by the order
     * page, the receipt and the confirmation email, and "null" is what each of
     * them has to be able to render.
     */
    expect(row.delivery_zone_id).toBeNull();
    expect(row.estimated_delivery_from).toBeNull();
    expect(row.estimated_delivery_to).toBeNull();
  });

  it('waives delivery when the zone threshold is cleared', async () => {
    const cart = await cartWith([{ productId: fx.standardId, quantity: 2 }]);
    const result = await createOrder(checkout(cart));
    if (!result.ok) throw new Error(result.message);

    const row = await queryOne<{ delivery_kobo: string; total_kobo: string }>(
      `SELECT delivery_kobo::text, total_kobo::text FROM orders WHERE id = $1`,
      [result.order.id],
    );
    expect(Number(row.delivery_kobo)).toBe(0);
    expect(Number(row.total_kobo)).toBe(STANDARD_KOBO * 2);
  });

  it('snapshots the items, so a later rename cannot rewrite what was charged', async () => {
    const cart = await cartWith([{ productId: fx.standardId, quantity: 2 }]);
    const result = await createOrder(checkout(cart));
    if (!result.ok) throw new Error(result.message);

    await query(`UPDATE products SET name = $1, price_kobo = $2 WHERE id = $3`, [
      'Renamed After The Order',
      99_900_000,
      fx.standardId,
    ]);

    const item = await queryOne<{
      product_name: string;
      sku: string;
      unit_price_kobo: string;
      quantity: number;
      line_total_kobo: string;
      product_id: string | null;
    }>(
      `SELECT product_name, sku, unit_price_kobo::text, quantity,
              line_total_kobo::text, product_id
         FROM order_items WHERE order_id = $1`,
      [result.order.id],
    );

    expect(item.product_name).toBe('Test STANDARD');
    expect(item.sku).toBe(`${PREFIX}-STANDARD`);
    expect(Number(item.unit_price_kobo)).toBe(STANDARD_KOBO);
    expect(item.quantity).toBe(2);
    expect(Number(item.line_total_kobo)).toBe(STANDARD_KOBO * 2);
    // Still linked, so admin can navigate — the snapshot just does not depend on it.
    expect(item.product_id).toBe(fx.standardId);

    await query(`UPDATE products SET name = $1, price_kobo = $2 WHERE id = $3`, [
      'Test STANDARD',
      STANDARD_KOBO,
      fx.standardId,
    ]);
  });

  it('derives the verification token from the order number', async () => {
    const cart = await cartWith([{ productId: fx.standardId, quantity: 1 }]);
    const result = await createOrder(checkout(cart));
    if (!result.ok) throw new Error(result.message);

    expect(result.order.verificationToken).toBe(
      deriveVerificationToken(result.order.orderNumber, receiptTokenSecret()),
    );
    expect(result.order.verificationToken.length).toBe(32);
  });

  it('sets a payment deadline in the future', async () => {
    const cart = await cartWith([{ productId: fx.standardId, quantity: 1 }]);
    const result = await createOrder(checkout(cart));
    if (!result.ok) throw new Error(result.message);

    expect(result.order.paymentExpiresAt).not.toBeNull();
    expect(result.order.paymentExpiresAt!.getTime()).toBeGreaterThan(Date.now());
  });

  it('records an opening event and empties the cart', async () => {
    const cart = await cartWith([{ productId: fx.standardId, quantity: 1 }]);
    const result = await createOrder(checkout(cart));
    if (!result.ok) throw new Error(result.message);

    const event = await queryOne<{ event_type: string; to_state: string | null }>(
      `SELECT event_type, to_state FROM order_events WHERE order_id = $1`,
      [result.order.id],
    );
    expect(event.event_type).toBe('ORDER_CREATED');
    expect(event.to_state).toBe('PENDING');

    const left = await query(`SELECT id FROM cart_items WHERE cart_id = $1`, [cart.cartId]);
    expect(left).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ stock -- */

describe('stock', () => {
  it('reserves the units it sold', async () => {
    const before = await reservedFor(fx.standardId);
    const cart = await cartWith([{ productId: fx.standardId, quantity: 2 }]);

    const result = await createOrder(checkout(cart));
    if (!result.ok) throw new Error(result.message);

    expect(await reservedFor(fx.standardId)).toBe(before + 2);
  });

  it('orders an untracked line without reserving against a limit', async () => {
    const cart = await cartWith([{ productId: fx.untrackedId, quantity: 7 }]);
    const result = await createOrder(checkout(cart));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const item = await queryOne<{ quantity: number }>(
      `SELECT quantity FROM order_items WHERE order_id = $1`,
      [result.order.id],
    );
    expect(item.quantity).toBe(7);
  });

  it('refuses a sold-out line without burning an order number', async () => {
    const cart = await cartWith([{ productId: fx.scarceId, quantity: 3 }]);
    // Everything that was on the shelf is now spoken for by another order.
    await query(`UPDATE inventory SET reserved = quantity WHERE product_id = $1`, [fx.scarceId]);

    const before = await sequenceValue();
    const result = await createOrder(checkout(cart));

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('OUT_OF_STOCK');
    // The number is the scarce resource here: a refused checkout must not
    // consume one, or the day's orders would have gaps nobody can explain.
    expect(await sequenceValue()).toBe(before);

    await query(`UPDATE inventory SET reserved = 0 WHERE product_id = $1`, [fx.scarceId]);
  });

  it('rolls back every reservation when a later line is sold out', async () => {
    const cart = await cartWith([
      { productId: fx.standardId, quantity: 1 },
      { productId: fx.scarceId, quantity: 3 },
    ]);
    await query(`UPDATE inventory SET reserved = quantity WHERE product_id = $1`, [fx.scarceId]);

    const standardBefore = await reservedFor(fx.standardId);
    const result = await createOrder(checkout(cart));

    expect(result.ok).toBe(false);
    // The first line reserved successfully before the second failed. If the
    // transaction leaked, those units would be held for an order that does not
    // exist and nothing would ever release them.
    expect(await reservedFor(fx.standardId)).toBe(standardBefore);

    await query(`UPDATE inventory SET reserved = 0 WHERE product_id = $1`, [fx.scarceId]);
  });

  it('charges the capped quantity when stock fell below what the cart holds', async () => {
    const cart = await cartWith([{ productId: fx.scarceId, quantity: 3 }]);
    // Two of the three have gone since the cart was filled. The cart page shows
    // "Only 1 left — quantity reduced"; the order must agree with the screen.
    await query(`UPDATE inventory SET reserved = 2 WHERE product_id = $1`, [fx.scarceId]);

    const result = await createOrder(checkout(cart));
    if (!result.ok) throw new Error(result.message);

    const item = await queryOne<{ quantity: number; line_total_kobo: string }>(
      `SELECT quantity, line_total_kobo::text FROM order_items WHERE order_id = $1`,
      [result.order.id],
    );
    expect(item.quantity).toBe(1);
    expect(Number(item.line_total_kobo)).toBe(CHEAP_KOBO);

    await query(`UPDATE inventory SET reserved = 0 WHERE product_id = $1`, [fx.scarceId]);
  });
});

/* -------------------------------------------------------------- refusals -- */

describe('refusals', () => {
  it('refuses an empty cart', async () => {
    const owner = guest();
    const cartId = await getOrCreateCartId(owner);
    const result = await createOrder(
      checkout({ cartId, ownerKey: `guest:${owner.cartToken}` }),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('EMPTY_CART');
  });

  it('refuses a made-to-order line', async () => {
    const cart = await cartWith([{ productId: fx.standardId, quantity: 1 }]);
    // addToCart refuses these, so the row is planted directly — which is also
    // what would happen if a product became made-to-order after it was added.
    await query(`INSERT INTO cart_items (cart_id, product_id, variant_id, quantity)
                 VALUES ($1, $2, NULL, 1)`, [cart.cartId, fx.quoteId]);

    const result = await createOrder(checkout(cart));

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('QUOTE_ONLY_ITEMS');
  });

  it('refuses the whole order rather than quietly dropping a line it can no longer price', async () => {
    // This test used to assert the opposite, and the behaviour it asserted was
    // the bug. The unpriceable line was skipped on the grounds that the cart
    // page had already said it "will not be ordered" — but that notice is a
    // `role="status"` paragraph on a page the customer has left by the time they
    // pay, nothing asked them to acknowledge it, and nothing on the order
    // recorded the omission. The card was charged for the rest and the receipt
    // looked entirely normal, one item short.
    const before = await countOrdersPlaced();
    const cart = await cartWith([
      { productId: fx.standardId, quantity: 1 },
      { productId: fx.scarceId, quantity: 1 },
    ]);
    await query(`UPDATE products SET status = 'DRAFT' WHERE id = $1`, [fx.scarceId]);

    const result = await createOrder(checkout(cart));
    await query(`UPDATE products SET status = 'PUBLISHED' WHERE id = $1`, [fx.scarceId]);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason).toBe('PRODUCT_UNAVAILABLE');
    // Named, so the customer knows which line to remove — and phrased as the
    // catalogue brief requires rather than as a code.
    expect(result.message).toContain('no longer available');
    expect(result.message).toContain('Test SCARCE');

    // Nothing was charged, and there is no half-order to reconcile later.
    expect(await countOrdersPlaced()).toBe(before);
  });

  it('names the unavailable line even when it is the only thing in the cart', async () => {
    // Before, this fell through to EMPTY_CART — true in a sense, and useless:
    // the customer put something in the cart and is told it is empty. The
    // specific reason is what lets the page say which product went away.
    const cart = await cartWith([{ productId: fx.scarceId, quantity: 1 }]);
    await query(`UPDATE products SET status = 'DRAFT' WHERE id = $1`, [fx.scarceId]);

    const result = await createOrder(checkout(cart));
    await query(`UPDATE products SET status = 'PUBLISHED' WHERE id = $1`, [fx.scarceId]);

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toBe('PRODUCT_UNAVAILABLE');
  });
});

/* ----------------------------------------------------------- idempotency -- */

describe('idempotency', () => {
  it('returns the same order for a repeated key, and numbers it once', async () => {
    const cart = await cartWith([{ productId: fx.standardId, quantity: 1 }]);
    const input = checkout(cart);

    const before = await sequenceValue();
    const first = await createOrder(input);
    const second = await createOrder(input);

    if (!first.ok) throw new Error(first.message);
    expect(second.ok).toBe(true);
    if (!second.ok) return;

    expect(second.reused).toBe(true);
    expect(second.order.id).toBe(first.order.id);
    expect(second.order.orderNumber).toBe(first.order.orderNumber);
    // One press, one number — regardless of how many times it was pressed.
    expect(await sequenceValue()).toBe(before + 1);

    const count = await queryOne<{ count: string }>(
      `SELECT count(*)::text AS count FROM orders WHERE contact_name = $1 AND order_number = $2`,
      [MARKER, first.order.orderNumber],
    );
    expect(count.count).toBe('1');
  });

  it('reserves stock once for a repeated key', async () => {
    const cart = await cartWith([{ productId: fx.standardId, quantity: 1 }]);
    const input = checkout(cart);

    const before = await reservedFor(fx.standardId);
    await createOrder(input);
    await createOrder(input);

    expect(await reservedFor(fx.standardId)).toBe(before + 1);
  });

  it('does not hand another shopper the order behind their key', async () => {
    const mine = await cartWith([{ productId: fx.standardId, quantity: 1 }]);
    const shared = crypto.randomUUID();
    const first = await createOrder(checkout({ ...mine, idempotencyKey: shared }));
    if (!first.ok) throw new Error(first.message);

    const theirs = await cartWith([{ productId: fx.standardId, quantity: 1 }]);
    const second = await createOrder(checkout({ ...theirs, idempotencyKey: shared }));

    // Keys come from the browser. A collision must not disclose, or hand over,
    // an order belonging to someone else.
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.reason).toBe('IN_PROGRESS');
  });
});

/* ------------------------------------------------------------ promotions -- */

describe('promotions', () => {
  it('applies a valid code and records the redemption', async () => {
    const cart = await cartWith([{ productId: fx.standardId, quantity: 1 }]);
    const result = await createOrder(checkout({ ...cart, promoCode: PROMO_CODE }));
    if (!result.ok) throw new Error(result.message);

    const row = await queryOne<{
      discount_kobo: string;
      total_kobo: string;
      promotion_code: string | null;
      promotion_id: string | null;
    }>(
      `SELECT discount_kobo::text, total_kobo::text, promotion_code, promotion_id
         FROM orders WHERE id = $1`,
      [result.order.id],
    );

    const expectedDiscount = STANDARD_KOBO / 10;
    expect(Number(row.discount_kobo)).toBe(expectedDiscount);
    // Goods less the discount, with no delivery line — see the note on the
    // pricing test above for why `9dc9a1f` removed the fee from the order.
    expect(Number(row.total_kobo)).toBe(STANDARD_KOBO - expectedDiscount);
    expect(row.promotion_code).toBe(PROMO_CODE);

    const redemption = await queryOne<{ amount_kobo: string }>(
      `SELECT amount_kobo::text FROM promotion_redemptions WHERE order_id = $1`,
      [result.order.id],
    );
    expect(Number(redemption.amount_kobo)).toBe(expectedDiscount);

    const promo = await queryOne<{ times_used: number }>(
      `SELECT times_used FROM promotions WHERE code = $1`,
      [PROMO_CODE],
    );
    expect(promo.times_used).toBeGreaterThanOrEqual(1);
  });

  it('places the order without a discount when the code is unknown', async () => {
    const cart = await cartWith([{ productId: fx.standardId, quantity: 1 }]);
    const result = await createOrder(checkout({ ...cart, promoCode: 'ZZTESTNOSUCHCODE' }));
    if (!result.ok) throw new Error(result.message);

    const row = await queryOne<{ discount_kobo: string; promotion_id: string | null }>(
      `SELECT discount_kobo::text, promotion_id FROM orders WHERE id = $1`,
      [result.order.id],
    );
    // A mistyped code is not a reason to refuse someone's money.
    expect(Number(row.discount_kobo)).toBe(0);
    expect(row.promotion_id).toBeNull();
  });

  it('never exceeds a usage limit, however the two checkouts interleave', async () => {
    const a = await cartWith([{ productId: fx.standardId, quantity: 1 }]);
    const b = await cartWith([{ productId: fx.standardId, quantity: 1 }]);

    const [first, second] = await Promise.all([
      createOrder(checkout({ ...a, promoCode: LIMITED_CODE })),
      createOrder(checkout({ ...b, promoCode: LIMITED_CODE })),
    ]);

    // Either the loser was refused because the total it quoted is no longer
    // available, or it was serialised behind the winner and simply priced
    // without the discount. Both are correct; what must never happen is two
    // orders claiming a promotion that permits one.
    for (const outcome of [first, second]) {
      if (!outcome.ok) expect(outcome.reason).toBe('PROMOTION_UNAVAILABLE');
    }

    const promo = await queryOne<{ times_used: number; usage_limit: number }>(
      `SELECT times_used, usage_limit FROM promotions WHERE code = $1`,
      [LIMITED_CODE],
    );
    expect(promo.times_used).toBeLessThanOrEqual(promo.usage_limit);

    const claimed = await queryOne<{ count: string }>(
      `SELECT count(*)::text AS count FROM orders
        WHERE contact_name = $1 AND promotion_code = $2`,
      [MARKER, LIMITED_CODE],
    );
    expect(Number(claimed.count)).toBe(promo.times_used);

    const redemptions = await queryOne<{ count: string }>(
      `SELECT count(*)::text AS count FROM promotion_redemptions pr
         JOIN promotions p ON p.id = pr.promotion_id
        WHERE p.code = $1`,
      [LIMITED_CODE],
    );
    expect(Number(redemptions.count)).toBe(promo.times_used);
  });
});

/* ----------------------------------------------------------- concurrency -- */

describe('concurrent checkout', () => {
  it('gives twelve simultaneous orders twelve distinct numbers', async () => {
    const carts = await Promise.all(
      Array.from({ length: 12 }, () => cartWith([{ productId: fx.untrackedId, quantity: 1 }])),
    );

    const before = await sequenceValue();
    const results = await Promise.all(carts.map((cart) => createOrder(checkout(cart))));

    const numbers = results.map((r) => (r.ok ? r.order.orderNumber : null));
    expect(numbers.every((n) => n !== null)).toBe(true);
    expect(new Set(numbers).size).toBe(12);

    // Contiguous, too: the sequence is an allocation, not a count, so twelve
    // allocations advance it by exactly twelve with nothing skipped.
    const sequences = numbers
      .map((n) => Number(n!.split('-')[2]))
      .sort((x, y) => x - y);
    expect(sequences).toEqual(Array.from({ length: 12 }, (_, i) => before + 1 + i));
  });

  it('sells the last unit once when two carts race for it', async () => {
    await query(`UPDATE inventory SET quantity = 1, reserved = 0 WHERE product_id = $1`, [
      fx.scarceId,
    ]);

    const a = await cartWith([{ productId: fx.scarceId, quantity: 1 }]);
    const b = await cartWith([{ productId: fx.scarceId, quantity: 1 }]);

    const results = await Promise.all([
      createOrder(checkout(a)),
      createOrder(checkout(b)),
    ]);

    const sold = results.filter((r) => r.ok).length;
    expect(sold).toBe(1);
    for (const result of results) {
      if (!result.ok) expect(result.reason).toBe('OUT_OF_STOCK');
    }
    expect(await reservedFor(fx.scarceId)).toBe(1);

    await query(`UPDATE inventory SET quantity = 3, reserved = 0 WHERE product_id = $1`, [
      fx.scarceId,
    ]);
  });
});

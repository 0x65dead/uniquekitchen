/**
 * The checkout summary, proven against a real database.
 *
 * `summariseCart` is the figure a customer reads immediately before they
 * commit money, and it is produced by a different code path from the one that
 * finally charges them — the page and the action call this, `createOrder`
 * calls `quoteOrder` directly. So the property worth proving is not that the
 * arithmetic is right (`tests/unit/pricing.test.ts` covers that) but that this
 * summary never quotes a total for goods the next click will refuse to sell.
 *
 * The three ways a cart can hold something unsellable are all exercised below,
 * and each is a real sequence rather than a contrivance: stock runs out while
 * the customer is typing their address; a product is switched to made-to-order
 * by the showroom while it sits in a cart; the cart is empty because they
 * removed the last line in another tab.
 *
 * Fixtures live under a `ZZTEST-SUM` prefix and are dropped per file.
 */

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { query, queryOne } from '@/lib/db';
import { addToCart, getCart } from '@/server/cart';
import { checkoutContext, summariseCart } from '@/server/checkout';
import type { CartOwner } from '@/server/session';

const PREFIX = 'ZZTEST-SUM';

/** ₦2,500 — well under every zone's free-delivery threshold. */
const CHEAP_KOBO = 250_000;
/** ₦3,000,000 — comfortably over Lagos's ₦250,000 threshold on its own. */
const DEAR_KOBO = 300_000_000;

/**
 * Seeded zone figures, asserted rather than assumed. See `beforeAll`.
 *
 * Only the free-above threshold is still read. The fee and the day range went
 * unused when `9dc9a1f` stopped quoting delivery online — they are not deleted
 * because `beforeAll` reads them straight out of `delivery_zones`, and the
 * read is what proves the zone is still seeded and still has sane values. A
 * fee that silently became null would otherwise be invisible here.
 */
let lagosFreeAboveKobo: number;

interface Fixtures {
  categoryId: string;
  cheapId: string;
  dearId: string;
  /** A second cheap product, so a cart can hold one good and one spoiled line. */
  otherId: string;
}

let fx: Fixtures;

function guest(): CartOwner {
  return { kind: 'guest', cartToken: crypto.randomUUID() };
}

const NO_STATE = { state: null, userId: null };
const LAGOS = { state: 'Lagos', userId: null };

async function insertProduct(suffix: string, priceKobo: number): Promise<string> {
  const row = await queryOne<{ id: string }>(
    `INSERT INTO products (sku, name, slug, category_id, price_kobo, status, requires_quote, published_at)
     VALUES ($1, $2, $3, $4, $5, 'PUBLISHED', false, now())
     RETURNING id`,
    [
      `${PREFIX}-${suffix}`,
      `Test ${suffix}`,
      `${PREFIX.toLowerCase()}-${suffix.toLowerCase()}`,
      fx.categoryId,
      priceKobo,
    ],
  );
  return row.id;
}

/**
 * Seeds or re-stocks a variant-less product in one statement.
 *
 * The conflict target is `(product_id) WHERE variant_id IS NULL`, not the
 * column pair, because that is the shape of the index that actually exists:
 * `inventory` carries two *partial* unique indexes, since a plain UNIQUE over
 * `(product_id, variant_id)` would treat every NULL variant as distinct and
 * happily admit ten stock rows for the same simple product. Naming the pair
 * here fails with "no unique or exclusion constraint matching the ON CONFLICT
 * specification" — Postgres matches a conflict target to an index, and the
 * predicate is part of the index.
 */
async function setStock(productId: string, quantity: number): Promise<void> {
  await query(
    `INSERT INTO inventory (product_id, variant_id, quantity, track_inventory)
     VALUES ($1, null, $2, true)
     ON CONFLICT (product_id) WHERE variant_id IS NULL
     DO UPDATE SET quantity = $2, updated_at = now()`,
    [productId, quantity],
  );
}

beforeAll(async () => {
  await cleanup();

  const zone = await queryOne<{
    fee_kobo: string;
    free_above_kobo: string;
    min_days: number;
    max_days: number;
  }>(
    `SELECT fee_kobo::text, free_above_kobo::text, min_days, max_days
       FROM delivery_zones WHERE name = 'Lagos' AND is_active = true`,
  );
  lagosFreeAboveKobo = Number(zone.free_above_kobo);

  /*
   * The rest of the zone is checked rather than captured.
   *
   * Nothing asserts the fee or the day range any more — `9dc9a1f` stopped
   * quoting delivery online — but the row still has to be there and still has
   * to be sane, because the admin reads it and a later phase may surface the
   * window again. Checking it here keeps "the Lagos zone is seeded and
   * plausible" a thing this suite knows, instead of something that quietly
   * stopped being true the day the fee left the total.
   */
  expect(Number(zone.fee_kobo)).toBeGreaterThan(0);
  expect(zone.min_days).toBeGreaterThan(0);
  expect(zone.max_days).toBeGreaterThanOrEqual(zone.min_days);

  const category = await queryOne<{ id: string }>(
    `INSERT INTO categories (name, slug) VALUES ($1, $2) RETURNING id`,
    [`Test ${PREFIX}`, PREFIX.toLowerCase()],
  );
  fx = { categoryId: category.id } as Fixtures;

  fx.cheapId = await insertProduct('CHEAP', CHEAP_KOBO);
  await setStock(fx.cheapId, 20);

  fx.dearId = await insertProduct('DEAR', DEAR_KOBO);
  await setStock(fx.dearId, 20);

  fx.otherId = await insertProduct('OTHER', CHEAP_KOBO);
  await setStock(fx.otherId, 20);
});

/**
 * Two tests below deliberately spoil a shared product — one empties its stock,
 * the other makes it made-to-order. Both are undone here so the next test does
 * not inherit a broken fixture and fail for a reason it never set up.
 */
afterEach(async () => {
  await query(`UPDATE products SET requires_quote = false WHERE sku LIKE $1`, [`${PREFIX}%`]);
  await setStock(fx.cheapId, 20);
  await setStock(fx.otherId, 20);
  await setStock(fx.dearId, 20);
});

async function cleanup(): Promise<void> {
  await query(
    `DELETE FROM carts WHERE id IN (
       SELECT ci.cart_id FROM cart_items ci
         JOIN products p ON p.id = ci.product_id
        WHERE p.sku LIKE $1)`,
    [`${PREFIX}%`],
  );
  await query(`DELETE FROM products WHERE sku LIKE $1`, [`${PREFIX}%`]);
  await query(`DELETE FROM categories WHERE slug = $1`, [PREFIX.toLowerCase()]);
}

afterAll(cleanup);

describe('summariseCart — delivery is quoted only when asked', () => {
  it('carries no delivery figure before a state is chosen', async () => {
    const owner = guest();
    await addToCart(owner, { productId: fx.cheapId, variantId: null, quantity: 2 });

    const summary = await summariseCart(await getCart(owner), NO_STATE);

    expect(summary.subtotalKobo).toBe(CHEAP_KOBO * 2);
    expect(summary.itemCount).toBe(2);
    // Honestly incomplete rather than implying free: a Lagos fee shown to
    // someone in Kano would change under them at the last step.
    expect(summary.deliveryConfigured).toBe(false);
    expect(summary.deliveryKobo).toBe(0);
    expect(summary.deliveryZoneName).toBeNull();
    expect(summary.totalKobo).toBe(CHEAP_KOBO * 2);
  });

  /*
   * Rewritten for the contract `9dc9a1f` introduced.
   *
   * These two tests asserted that choosing a state priced the delivery zone
   * into the total. That is no longer what the shop does: delivery is not
   * charged online at all. The commit says so — "confirm delivery fee
   * separately after checkout" — and so does every piece of customer-facing
   * copy on the path, including `CheckoutForm.tsx`: "Delivery is not charged
   * online. After your order is confirmed, the delivery partner will contact
   * you to confirm the destination and current service fee before dispatch."
   *
   * So the thing worth guarding has inverted. It is no longer "the fee is
   * added"; it is "the customer is never shown an online delivery charge, and
   * the total they agree to is the goods alone". A test still asserting the old
   * sum would block the intended behaviour and, worse, would read to the next
   * person as evidence that delivery is supposed to be billed here.
   */
  it('does not charge for delivery once a state is chosen', async () => {
    const owner = guest();
    await addToCart(owner, { productId: fx.cheapId, variantId: null, quantity: 1 });

    const summary = await summariseCart(await getCart(owner), LAGOS);

    expect(summary.deliveryKobo).toBe(0);
    expect(summary.totalKobo).toBe(CHEAP_KOBO);

    /*
     * The zone is not resolved at all any more — not merely unpriced. Named
     * here because it is a consequence worth being deliberate about rather
     * than discovering later: the checkout summary no longer carries a zone
     * name or a delivery window, so the customer is told neither who will
     * deliver nor roughly when, and `product_delivery_options`' hour-level
     * windows reach nobody on this path. Whether that is wanted is a product
     * decision; this test records what the code does today so a change to it
     * is a visible change.
     */
    expect(summary.deliveryZoneName).toBeNull();
    expect(summary.minDays).toBeNull();
    expect(summary.maxDays).toBeNull();
  });

  it('charges nothing for delivery above the zone threshold either', async () => {
    const owner = guest();
    await addToCart(owner, { productId: fx.dearId, variantId: null, quantity: 1 });

    const summary = await summariseCart(await getCart(owner), LAGOS);

    /*
     * The free-above-threshold rule used to be the one case where the fee was
     * zero, and the zero had to be explained or it read as a bug. Now every
     * case is zero, so a "you qualified for free delivery" line would be a
     * claim about a discount nobody received. Asserting its absence is the
     * point: it is exactly the sort of leftover that survives a behaviour
     * change and quietly becomes a false promise.
     */
    expect(summary.subtotalKobo).toBeGreaterThan(lagosFreeAboveKobo);
    expect(summary.deliveryKobo).toBe(0);
    expect(summary.deliveryFreeReason).toBeNull();
    expect(summary.totalKobo).toBe(DEAR_KOBO);
  });
});

describe('summariseCart — never quotes for goods checkout will refuse', () => {
  it('excludes a line that went out of stock while the customer was typing', async () => {
    const owner = guest();
    await addToCart(owner, { productId: fx.cheapId, variantId: null, quantity: 1 });
    await addToCart(owner, { productId: fx.otherId, variantId: null, quantity: 1 });

    // The shop sells the last one to somebody else mid-checkout.
    await setStock(fx.otherId, 0);

    const summary = await summariseCart(await getCart(owner), LAGOS);

    // One line priced, not two. `createOrder` refuses the sold-out line, so a
    // subtotal that counted it would be a quote for goods that cannot be sold.
    // The total is the subtotal since 9dc9a1f: delivery is agreed with the
    // partner after the order, not charged here.
    expect(summary.subtotalKobo).toBe(CHEAP_KOBO);
    expect(summary.itemCount).toBe(1);
    expect(summary.totalKobo).toBe(CHEAP_KOBO);
  });

  it('excludes a line the showroom switched to made-to-order', async () => {
    const owner = guest();
    await addToCart(owner, { productId: fx.cheapId, variantId: null, quantity: 1 });
    await addToCart(owner, { productId: fx.otherId, variantId: null, quantity: 3 });

    // `addToCart` refuses a made-to-order product outright, so the only way a
    // cart holds one is for the flag to be set after it went in. That happens.
    await query(`UPDATE products SET requires_quote = true WHERE id = $1`, [fx.otherId]);

    const summary = await summariseCart(await getCart(owner), LAGOS);

    expect(summary.subtotalKobo).toBe(CHEAP_KOBO);
    expect(summary.itemCount).toBe(1);
  });

  it('reports zero — not a delivery fee — when every line is unsellable', async () => {
    const owner = guest();
    await addToCart(owner, { productId: fx.cheapId, variantId: null, quantity: 2 });
    await setStock(fx.cheapId, 0);

    const summary = await summariseCart(await getCart(owner), LAGOS);

    expect(summary.subtotalKobo).toBe(0);
    expect(summary.itemCount).toBe(0);
    expect(summary.totalKobo).toBe(0);
    // Charging delivery on an order of nothing is the specific bug this
    // guards: the zone lookup must not run at all.
    expect(summary.deliveryKobo).toBe(0);
    expect(summary.deliveryConfigured).toBe(false);
  });

  it('reports zero for an empty cart', async () => {
    const summary = await summariseCart(await getCart(guest()), LAGOS);

    expect(summary.subtotalKobo).toBe(0);
    expect(summary.itemCount).toBe(0);
    expect(summary.totalKobo).toBe(0);
    expect(summary.deliveryConfigured).toBe(false);
  });
});

describe('checkoutContext — why checkout is blocked', () => {
  it('blocks an empty cart', async () => {
    const context = await checkoutContext(guest(), LAGOS);
    expect(context.blocked).toBe('EMPTY');
  });

  it('blocks a cart holding a sold-out line', async () => {
    const owner = guest();
    await addToCart(owner, { productId: fx.cheapId, variantId: null, quantity: 1 });
    await setStock(fx.cheapId, 0);

    const context = await checkoutContext(owner, LAGOS);
    expect(context.blocked).toBe('SOLD_OUT');
  });

  it('blocks a cart holding a made-to-order line', async () => {
    const owner = guest();
    await addToCart(owner, { productId: fx.cheapId, variantId: null, quantity: 1 });
    await query(`UPDATE products SET requires_quote = true WHERE id = $1`, [fx.cheapId]);

    const context = await checkoutContext(owner, LAGOS);
    expect(context.blocked).toBe('QUOTE_ONLY');
  });

  it('does not block a cart that can be bought', async () => {
    const owner = guest();
    await addToCart(owner, { productId: fx.cheapId, variantId: null, quantity: 1 });

    const context = await checkoutContext(owner, LAGOS);
    expect(context.blocked).toBeNull();
    // Goods only — see the delivery tests above for why there is no fee here.
    expect(context.summary.totalKobo).toBe(CHEAP_KOBO);
    // The page and the action must see one calculation, not two.
    expect(context.summary).toEqual(await summariseCart(context.cart, LAGOS));
  });
});

/**
 * The cart, proven against a real database.
 *
 * The cart is the first place in the system where money and a customer's
 * identity meet, so the properties worth proving here are mostly refusals:
 * that a shopper cannot price their own line, cannot buy stock that is not
 * there, cannot skip a variant choice, and cannot touch another shopper's
 * cart. None of those can be demonstrated with a fake — they are enforced by
 * SQL, constraints and joins.
 *
 * Fixtures are created and dropped per file under a `ZZTEST-` prefix, so the
 * suite neither depends on seed data being present nor disturbs it.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { query, queryMaybe, queryOne } from '@/lib/db';
import {
  addToCart,
  getCart,
  cartItemCount,
  removeCartItem,
  updateCartItem,
} from '@/server/cart';
import type { CartOwner } from '@/server/session';

const PREFIX = 'ZZTEST-CART';

interface Fixtures {
  categoryId: string;
  /** Tracked, 10 in stock, no variants. */
  simpleId: string;
  /** Made to order; must never be addable. */
  quoteId: string;
  /** Not inventory-tracked, so quantity is unbounded below the per-line cap. */
  untrackedId: string;
  /** Has two variants, so a bare product id must not be priceable. */
  variantProductId: string;
  /** 4 in stock. */
  variantAId: string;
  /** 0 in stock. */
  variantBId: string;
}

let fx: Fixtures;

/** A distinct guest cart per test, so no test can inherit another's state. */
function guest(): Extract<CartOwner, { kind: 'guest' }> {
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
  variantId: string | null,
  quantity: number,
  trackInventory = true,
): Promise<void> {
  await query(
    `INSERT INTO inventory (product_id, variant_id, quantity, track_inventory) VALUES ($1, $2, $3, $4)`,
    [productId, variantId, quantity, trackInventory],
  );
}

beforeAll(async () => {
  await cleanup();

  const category = await queryOne<{ id: string }>(
    `INSERT INTO categories (name, slug) VALUES ($1, $2) RETURNING id`,
    [`Test ${PREFIX}`, PREFIX.toLowerCase()],
  );
  fx = { categoryId: category.id } as Fixtures;

  fx.simpleId = await insertProduct({ suffix: 'SIMPLE', priceKobo: 250_000 });
  await setStock(fx.simpleId, null, 10);

  fx.quoteId = await insertProduct({ suffix: 'QUOTE', priceKobo: 0, requiresQuote: true });
  await setStock(fx.quoteId, null, 0, false);

  fx.untrackedId = await insertProduct({ suffix: 'UNTRACKED', priceKobo: 100_000 });
  await setStock(fx.untrackedId, null, 0, false);

  fx.variantProductId = await insertProduct({ suffix: 'VARIED', priceKobo: 500_000 });
  const a = await queryOne<{ id: string }>(
    `INSERT INTO product_variants (product_id, sku, name, price_kobo) VALUES ($1, $2, $3, $4) RETURNING id`,
    [fx.variantProductId, `${PREFIX}-VARIED-A`, 'Small', 400_000],
  );
  const b = await queryOne<{ id: string }>(
    `INSERT INTO product_variants (product_id, sku, name, price_kobo) VALUES ($1, $2, $3, $4) RETURNING id`,
    [fx.variantProductId, `${PREFIX}-VARIED-B`, 'Large', 900_000],
  );
  fx.variantAId = a.id;
  fx.variantBId = b.id;
  await setStock(fx.variantProductId, fx.variantAId, 4);
  await setStock(fx.variantProductId, fx.variantBId, 0);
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

describe('addToCart refusals', () => {
  it('does not create an empty cart when the add is rejected', async () => {
    const owner = guest();
    const result = await addToCart(owner, {
      productId: fx.quoteId,
      variantId: null,
      quantity: 1,
    });

    expect(result.ok).toBe(false);
    const cart = await queryMaybe<{ id: string }>(
      'SELECT id FROM carts WHERE session_id = $1',
      [owner.cartToken],
    );
    expect(cart).toBeNull();
  });
  it('refuses a made-to-order product', async () => {
    const result = await addToCart(guest(), {
      productId: fx.quoteId,
      variantId: null,
      quantity: 1,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/made to order/i);
  });

  it('refuses a variant product when no variant is chosen', async () => {
    // The `required` attribute on the select is a courtesy. A posted form with
    // the field omitted must be refused here, not priced at the base figure.
    const result = await addToCart(guest(), {
      productId: fx.variantProductId,
      variantId: null,
      quantity: 1,
    });

    expect(result.ok).toBe(false);
  });

  it('refuses a variant that is out of stock', async () => {
    const result = await addToCart(guest(), {
      productId: fx.variantProductId,
      variantId: fx.variantBId,
      quantity: 1,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/out of stock/i);
  });

  it('refuses more than the available quantity', async () => {
    const result = await addToCart(guest(), {
      productId: fx.variantProductId,
      variantId: fx.variantAId,
      quantity: 5,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain('4');
  });

  it('counts what is already in the cart when checking stock', async () => {
    const owner = guest();
    expect(
      (await addToCart(owner, { productId: fx.variantProductId, variantId: fx.variantAId, quantity: 3 }))
        .ok,
    ).toBe(true);

    // 3 + 2 is over the 4 available even though 2 on its own would pass.
    const second = await addToCart(owner, {
      productId: fx.variantProductId,
      variantId: fx.variantAId,
      quantity: 2,
    });
    expect(second.ok).toBe(false);
  });
});

describe('cart pricing', () => {
  it('prices from the catalogue and totals the line', async () => {
    const owner = guest();
    await addToCart(owner, { productId: fx.simpleId, variantId: null, quantity: 3 });

    const cart = await getCart(owner);
    expect(cart.lines).toHaveLength(1);
    expect(cart.lines[0]?.unitPriceKobo).toBe(250_000);
    expect(cart.lines[0]?.lineTotalKobo).toBe(750_000);
    expect(cart.subtotalKobo).toBe(750_000);
    expect(cart.itemCount).toBe(3);
  });

  it('uses the variant price, not the product price', async () => {
    const owner = guest();
    await addToCart(owner, {
      productId: fx.variantProductId,
      variantId: fx.variantAId,
      quantity: 1,
    });

    const cart = await getCart(owner);
    expect(cart.lines[0]?.unitPriceKobo).toBe(400_000);
    expect(cart.lines[0]?.variantName).toBe('Small');
  });

  it('follows a price change already in the cart', async () => {
    const owner = guest();
    await addToCart(owner, { productId: fx.simpleId, variantId: null, quantity: 2 });
    await query(`UPDATE products SET price_kobo = $2 WHERE id = $1`, [fx.simpleId, 300_000]);

    try {
      const cart = await getCart(owner);
      expect(cart.lines[0]?.unitPriceKobo).toBe(300_000);
      expect(cart.subtotalKobo).toBe(600_000);
    } finally {
      await query(`UPDATE products SET price_kobo = $2 WHERE id = $1`, [fx.simpleId, 250_000]);
    }
  });

  it('allows any quantity of an untracked product', async () => {
    const owner = guest();
    const result = await addToCart(owner, {
      productId: fx.untrackedId,
      variantId: null,
      quantity: 40,
    });

    expect(result.ok).toBe(true);
    const cart = await getCart(owner);
    expect(cart.lines[0]?.maxQuantity).toBeNull();
    expect(cart.lines[0]?.available).toBe(true);
  });
});

describe('stock that moves under an open cart', () => {
  it('caps the quantity and says so when stock falls', async () => {
    const owner = guest();
    await addToCart(owner, { productId: fx.simpleId, variantId: null, quantity: 6 });
    await query(`UPDATE inventory SET quantity = 2 WHERE product_id = $1`, [fx.simpleId]);

    try {
      const cart = await getCart(owner);
      expect(cart.lines[0]?.quantity).toBe(2);
      expect(cart.lines[0]?.lineTotalKobo).toBe(500_000);
      expect(cart.lines[0]?.notice).toMatch(/only 2 left/i);
    } finally {
      await query(`UPDATE inventory SET quantity = 10 WHERE product_id = $1`, [fx.simpleId]);
    }
  });

  it('excludes a sold-out line from the subtotal but keeps it visible', async () => {
    const owner = guest();
    await addToCart(owner, { productId: fx.simpleId, variantId: null, quantity: 1 });
    await query(`UPDATE inventory SET quantity = 0 WHERE product_id = $1`, [fx.simpleId]);

    try {
      const cart = await getCart(owner);
      expect(cart.lines).toHaveLength(1);
      expect(cart.lines[0]?.available).toBe(false);
      expect(cart.lines[0]?.notice).toMatch(/out of stock/i);
      expect(cart.subtotalKobo).toBe(0);
    } finally {
      await query(`UPDATE inventory SET quantity = 10 WHERE product_id = $1`, [fx.simpleId]);
    }
  });

  it('reports an unpublished product as unavailable without deleting the row', async () => {
    const owner = guest();
    await addToCart(owner, { productId: fx.simpleId, variantId: null, quantity: 1 });
    await query(`UPDATE products SET status = 'DRAFT' WHERE id = $1`, [fx.simpleId]);

    try {
      const cart = await getCart(owner);
      expect(cart.lines).toHaveLength(0);
      expect(cart.unavailable).toHaveLength(1);
      expect(cart.unavailable[0]?.productName).toBe('Test SIMPLE');
      // The id is what lets the customer clear it; without it the notice is a
      // dead end that reappears on every page load.
      expect(cart.unavailable[0]?.itemId).toBeTruthy();
      expect(cart.subtotalKobo).toBe(0);
      expect(await cartItemCount(owner)).toBe(0);
    } finally {
      await query(`UPDATE products SET status = 'PUBLISHED' WHERE id = $1`, [fx.simpleId]);
    }

    // Republished, the line comes back — which is the reason the row is kept.
    const restored = await getCart(owner);
    expect(restored.lines).toHaveLength(1);
    expect(restored.unavailable).toHaveLength(0);
  });
});

describe('cart isolation', () => {
  it('will not let one shopper change another shopper cart line', async () => {
    const victim = guest();
    const attacker = guest();

    await addToCart(victim, { productId: fx.simpleId, variantId: null, quantity: 2 });
    const before = await getCart(victim);
    const itemId = before.lines[0]?.itemId ?? '';
    expect(itemId).toBeTruthy();

    // The attacker needs a cart of their own, or the lookup short-circuits on
    // "no cart" and proves nothing about scoping.
    await addToCart(attacker, { productId: fx.untrackedId, variantId: null, quantity: 1 });

    const update = await updateCartItem(attacker, itemId, 99);
    const remove = await removeCartItem(attacker, itemId);

    // Both report failure or a no-op; what matters is the victim's line.
    expect(update.ok === false || (update.ok && update.cart.lines.every((l) => l.itemId !== itemId)))
      .toBe(true);
    expect(remove.ok === false || (remove.ok && remove.cart.lines.every((l) => l.itemId !== itemId)))
      .toBe(true);

    const after = await getCart(victim);
    expect(after.lines).toHaveLength(1);
    expect(after.lines[0]?.itemId).toBe(itemId);
    expect(after.lines[0]?.quantity).toBe(2);
  });
});

describe('updateCartItem', () => {
  it('removes the line at zero', async () => {
    const owner = guest();
    await addToCart(owner, { productId: fx.simpleId, variantId: null, quantity: 2 });
    const cart = await getCart(owner);
    const itemId = cart.lines[0]?.itemId ?? '';

    const result = await updateCartItem(owner, itemId, 0);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.cart.lines).toHaveLength(0);
  });

  it('refuses a quantity above available stock', async () => {
    const owner = guest();
    await addToCart(owner, { productId: fx.simpleId, variantId: null, quantity: 1 });
    const cart = await getCart(owner);
    const itemId = cart.lines[0]?.itemId ?? '';

    const result = await updateCartItem(owner, itemId, 11);
    expect(result.ok).toBe(false);

    // And the stored quantity is untouched.
    expect((await getCart(owner)).lines[0]?.quantity).toBe(1);
  });
});

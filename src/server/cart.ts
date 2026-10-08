/**
 * Cart.
 *
 * The cart stores product, variant and quantity — nothing else. Every price on
 * every cart screen is resolved from the catalogue at read time by
 * `priceLines()`, so:
 *
 *   - a price change in the admin is reflected in an open cart immediately,
 *     rather than honouring a stale figure the browser cached;
 *   - there is no field in which a client could send a price, because
 *     `cart_items` has no price column and none of these functions accept one.
 *
 * A cart is addressed only by its owner: the signed-in user id, or the opaque
 * guest token in an httpOnly cookie. No function here takes a cart id from the
 * caller, so one shopper cannot read or mutate another's cart.
 */

import { PG_ERROR, isPgError, query, queryMaybe, withTransaction } from '@/lib/db';
import { addKobo, multiplyKobo } from '@/lib/money';
import { daysFromNow } from '@/lib/dates';
import { resolveQuantity } from '@/lib/stock';
import { commerceConfig } from '@/lib/config';
import { priceLines, type PricedLine } from './catalogue';
import type { CartOwner } from './session';

export interface CartLine {
  itemId: string;
  productId: string;
  variantId: string | null;
  /**
   * The product's category. Carried through so checkout can hand the cart
   * straight to the pure quote calculator — which needs it to scope
   * category-restricted promotions — without a second catalogue round trip.
   */
  categoryId: string;
  productSlug: string;
  productName: string;
  variantName: string | null;
  sku: string;
  imageCid: string | null;
  unitPriceKobo: number;
  /** The pre-sale price when this line is discounted, else null. Display only. */
  compareAtKobo: number | null;
  quantity: number;
  lineTotalKobo: number;
  /** True when the catalogue can still supply this line at this quantity. */
  available: boolean;
  /** Present when the line had to be capped or is unavailable. */
  notice: string | null;
  maxQuantity: number | null;
  requiresQuote: boolean;
}

export interface CartView {
  cartId: string | null;
  lines: CartLine[];
  itemCount: number;
  subtotalKobo: number;
  /**
   * Lines the catalogue can no longer price at all — the product was
   * unpublished or deleted. They are excluded from `lines`, `itemCount` and
   * `subtotalKobo`, but the row is deliberately left in `cart_items`: an
   * admin unpublishing a product for ten minutes must not permanently empty
   * every open cart. The item id is carried so the customer can clear it
   * themselves once they have seen why it is there.
   */
  unavailable: { itemId: string; productName: string; reason: string }[];
  hasQuoteOnlyItems: boolean;
}

export const EMPTY_CART: CartView = {
  cartId: null,
  lines: [],
  itemCount: 0,
  subtotalKobo: 0,
  unavailable: [],
  hasQuoteOnlyItems: false,
};

/* ------------------------------------------------------------- resolution -- */

async function findCartId(owner: CartOwner): Promise<string | null> {
  if (owner.kind === 'user') {
    const row = await queryMaybe<{ id: string }>(
      `SELECT id FROM carts WHERE user_id = $1`,
      [owner.userId],
    );
    return row?.id ?? null;
  }
  if (!owner.cartToken) return null;
  const row = await queryMaybe<{ id: string }>(
    `SELECT id FROM carts WHERE session_id = $1`,
    [owner.cartToken],
  );
  return row?.id ?? null;
}

/**
 * Find or create the cart. The unique indexes on carts(user_id) and
 * carts(session_id) mean two concurrent "add to cart" clicks cannot create two
 * carts: the loser catches the unique violation and re-reads.
 */
export async function getOrCreateCartId(owner: CartOwner): Promise<string> {
  const existing = await findCartId(owner);
  if (existing) return existing;

  const expiresAt = daysFromNow(commerceConfig().cartTtlDays);

  try {
    const row = await queryMaybe<{ id: string }>(
      `INSERT INTO carts (user_id, session_id, expires_at) VALUES ($1, $2, $3) RETURNING id`,
      [
        owner.kind === 'user' ? owner.userId : null,
        owner.kind === 'guest' ? owner.cartToken : null,
        expiresAt,
      ],
    );
    if (row) return row.id;
  } catch (error) {
    if (!isPgError(error, PG_ERROR.UNIQUE_VIOLATION)) throw error;
  }

  const afterRace = await findCartId(owner);
  if (!afterRace) throw new Error('Could not create a cart');
  return afterRace;
}

/* -------------------------------------------------------------- reading -- */

interface CartItemRow {
  id: string;
  product_id: string;
  variant_id: string | null;
  quantity: number;
  product_slug: string;
  product_name: string;
  product_status: string;
}

/**
 * The cart as the customer should see it.
 *
 * Reconciles stored lines against the live catalogue: unpublished products are
 * reported as removed, quantities above available stock are capped with a
 * notice, and every money figure is computed here from catalogue prices.
 */
export async function getCart(owner: CartOwner): Promise<CartView> {
  const cartId = await findCartId(owner);
  if (!cartId) return EMPTY_CART;

  const items = await query<CartItemRow>(
    `SELECT ci.id, ci.product_id, ci.variant_id, ci.quantity,
            p.slug AS product_slug, p.name AS product_name, p.status::text AS product_status
       FROM cart_items ci
       JOIN products p ON p.id = ci.product_id
      WHERE ci.cart_id = $1
      ORDER BY ci.created_at`,
    [cartId],
  );

  if (items.length === 0) {
    return { ...EMPTY_CART, cartId };
  }

  const priced = await priceLines(
    items.map((item) => ({
      productId: item.product_id,
      variantId: item.variant_id,
      quantity: item.quantity,
    })),
  );

  const lines: CartLine[] = [];
  const unavailable: CartView['unavailable'] = [];

  for (const item of items) {
    const match = priced.find(
      (line) => line.productId === item.product_id && line.variantId === item.variant_id,
    );

    if (!match || item.product_status !== 'PUBLISHED') {
      unavailable.push({
        itemId: item.id,
        productName: item.product_name,
        reason: 'No longer available',
      });
      continue;
    }

    lines.push(toCartLine(item, match));
  }

  const subtotalKobo = addKobo(...lines.filter((line) => line.available).map((line) => line.lineTotalKobo));

  return {
    cartId,
    lines,
    itemCount: lines.reduce((total, line) => total + line.quantity, 0),
    subtotalKobo,
    unavailable,
    hasQuoteOnlyItems: lines.some((line) => line.requiresQuote),
  };
}

function toCartLine(item: CartItemRow, priced: PricedLine): CartLine {
  // Shared with order creation, so what the customer is shown here and what
  // they are charged there cannot drift apart. See src/lib/stock.ts.
  const stock = resolveQuantity(priced, item.quantity);

  return {
    itemId: item.id,
    productId: priced.productId,
    variantId: priced.variantId,
    categoryId: priced.categoryId,
    productSlug: item.product_slug,
    productName: priced.productName,
    variantName: priced.variantName,
    sku: priced.sku,
    imageCid: priced.imageCid,
    unitPriceKobo: priced.unitPriceKobo,
    compareAtKobo: priced.compareAtKobo,
    quantity: stock.quantity,
    lineTotalKobo: multiplyKobo(priced.unitPriceKobo, stock.quantity),
    available: stock.available,
    notice: stock.notice,
    maxQuantity: stock.maxQuantity,
    requiresQuote: priced.requiresQuote,
  };
}

/** Just the badge count, for the header. Cheap enough to call on every render. */
export async function cartItemCount(owner: CartOwner): Promise<number> {
  const cartId = await findCartId(owner);
  if (!cartId) return 0;
  const row = await queryMaybe<{ total: string | null }>(
    `SELECT sum(ci.quantity)::text AS total
       FROM cart_items ci JOIN products p ON p.id = ci.product_id
      WHERE ci.cart_id = $1 AND p.status = 'PUBLISHED'`,
    [cartId],
  );
  return Number(row?.total ?? 0);
}

/** Lowest configured free-delivery threshold across active zones.
 * Null means no active zone currently advertises a free-delivery threshold.
 * The storefront never invents a threshold when operations have not configured one.
 */
export async function freeDeliveryThresholdKobo(): Promise<number | null> {
  const row = await queryMaybe<{ threshold: string | null }>(
    `SELECT min(free_above_kobo)::text AS threshold
       FROM delivery_zones
      WHERE is_active AND free_above_kobo IS NOT NULL`,
  );
  return row?.threshold === null || row?.threshold === undefined ? null : Number(row.threshold);
}

/* -------------------------------------------------------------- mutation -- */

export type CartResult =
  | { ok: true; cart: CartView }
  | { ok: false; message: string };

/**
 * Add to cart, or increase an existing line.
 *
 * The quantity is validated against live stock before the write, and the write
 * itself uses ON CONFLICT so a double-click adds up rather than failing on the
 * (cart_id, product_id, variant_id) unique constraint.
 */
export async function addToCart(
  owner: CartOwner,
  input: { productId: string; variantId: string | null; quantity: number },
): Promise<CartResult> {
  const [priced] = await priceLines([input]);
  if (!priced) {
    return { ok: false, message: 'That item is not available' };
  }
  if (priced.requiresQuote) {
    return {
      ok: false,
      message: 'This item is made to order. Request a quote and we will contact you.',
    };
  }

  // Read an existing cart without creating one. A rejected add must not
  // leave a brand-new empty cart behind for the maintenance sweep to clean up.
  const existingCartId = await findCartId(owner);
  const existing = existingCartId
    ? await queryMaybe<{ quantity: number }>(
        `SELECT quantity FROM cart_items
          WHERE cart_id = $1 AND product_id = $2
            AND (variant_id = $3::uuid OR (variant_id IS NULL AND $3::uuid IS NULL))`,
        [existingCartId, input.productId, input.variantId],
      )
    : null;

  const desired = (existing?.quantity ?? 0) + input.quantity;
  const tracked = priced.trackInventory && !priced.allowBackorder;

  if (tracked && priced.availableQuantity <= 0) {
    return { ok: false, message: 'That item is out of stock' };
  }
  if (tracked && desired > priced.availableQuantity) {
    return {
      ok: false,
      message:
        existing && existing.quantity >= priced.availableQuantity
          ? `You already have all ${priced.availableQuantity} available in your cart`
          : `Only ${priced.availableQuantity} available`,
    };
  }
  // Mirrors quantitySchema's per-line cap; enforced here too because the cart
  // can be grown by repeated adds that each pass validation individually.
  if (desired > 99) {
    return { ok: false, message: 'For more than 99 units please request a trade quote' };
  }

  const cartId = existingCartId ?? (await getOrCreateCartId(owner));

  await query(
    `INSERT INTO cart_items (cart_id, product_id, variant_id, quantity)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT ON CONSTRAINT cart_items_unique_line
     DO UPDATE SET quantity = least(99, cart_items.quantity + EXCLUDED.quantity)`,
    [cartId, input.productId, input.variantId, input.quantity],
  );
  await touchCart(cartId);

  return { ok: true, cart: await getCart(owner) };
}

/**
 * Set an explicit quantity, or remove the line when it reaches zero.
 *
 * The item id is scoped to the caller's cart inside the UPDATE, so passing
 * somebody else's item id changes nothing rather than editing their cart.
 */
export async function updateCartItem(
  owner: CartOwner,
  itemId: string,
  quantity: number,
): Promise<CartResult> {
  const cartId = await findCartId(owner);
  if (!cartId) return { ok: false, message: 'Your cart is empty' };

  if (quantity <= 0) {
    await query(`DELETE FROM cart_items WHERE id = $1 AND cart_id = $2`, [itemId, cartId]);
    await touchCart(cartId);
    return { ok: true, cart: await getCart(owner) };
  }

  const item = await queryMaybe<{ product_id: string; variant_id: string | null }>(
    `SELECT product_id, variant_id FROM cart_items WHERE id = $1 AND cart_id = $2`,
    [itemId, cartId],
  );
  if (!item) return { ok: false, message: 'That item is no longer in your cart' };

  const [priced] = await priceLines([
    { productId: item.product_id, variantId: item.variant_id, quantity },
  ]);
  if (!priced) return { ok: false, message: 'That item is not available' };

  if (priced.trackInventory && !priced.allowBackorder && quantity > priced.availableQuantity) {
    return { ok: false, message: `Only ${priced.availableQuantity} available` };
  }

  await query(`UPDATE cart_items SET quantity = $3 WHERE id = $1 AND cart_id = $2`, [
    itemId,
    cartId,
    quantity,
  ]);
  await touchCart(cartId);

  return { ok: true, cart: await getCart(owner) };
}

export async function removeCartItem(owner: CartOwner, itemId: string): Promise<CartResult> {
  return updateCartItem(owner, itemId, 0);
}

export async function clearCart(owner: CartOwner): Promise<CartView> {
  const cartId = await findCartId(owner);
  if (cartId) {
    await query(`DELETE FROM cart_items WHERE cart_id = $1`, [cartId]);
    await touchCart(cartId);
  }
  return getCart(owner);
}

async function touchCart(cartId: string): Promise<void> {
  await query(
    `UPDATE carts SET updated_at = now(), expires_at = $2 WHERE id = $1`,
    [cartId, daysFromNow(commerceConfig().cartTtlDays)],
  );
}

/* ----------------------------------------------------------------- merge -- */

/**
 * Merge a guest cart into the user's cart on sign-in.
 *
 * Quantities add up, capped at the per-line limit. Runs in one transaction so an
 * interrupted merge cannot leave items in both carts or in neither.
 */
export async function mergeGuestCart(userId: string, guestToken: string | null): Promise<void> {
  if (!guestToken) return;

  await withTransaction(async (tx) => {
    const guestCart = await tx.queryMaybe<{ id: string }>(
      `SELECT id FROM carts WHERE session_id = $1 FOR UPDATE`,
      [guestToken],
    );
    if (!guestCart) return;

    const userCart = await tx.queryMaybe<{ id: string }>(
      `SELECT id FROM carts WHERE user_id = $1 FOR UPDATE`,
      [userId],
    );

    if (!userCart) {
      // No existing cart: adopt the guest cart wholesale. Clearing session_id
      // means the old cookie stops resolving to it.
      await tx.query(`UPDATE carts SET user_id = $1, session_id = NULL WHERE id = $2`, [
        userId,
        guestCart.id,
      ]);
      return;
    }

    await tx.query(
      `INSERT INTO cart_items (cart_id, product_id, variant_id, quantity)
       SELECT $1, product_id, variant_id, quantity FROM cart_items WHERE cart_id = $2
       ON CONFLICT ON CONSTRAINT cart_items_unique_line
       DO UPDATE SET quantity = least(99, cart_items.quantity + EXCLUDED.quantity)`,
      [userCart.id, guestCart.id],
    );

    await tx.query(`DELETE FROM carts WHERE id = $1`, [guestCart.id]);
    await tx.query(`UPDATE carts SET updated_at = now() WHERE id = $1`, [userCart.id]);
  });
}

/**
 * Remove expired guest carts. Called by the maintenance route, not on request
 * paths — a shopper should never pay the cost of somebody else's cleanup.
 */
export async function pruneExpiredCarts(): Promise<number> {
  const rows = await query<{ id: string }>(
    `DELETE FROM carts
      WHERE expires_at IS NOT NULL AND expires_at < now() AND user_id IS NULL
      RETURNING id`,
  );
  return rows.length;
}

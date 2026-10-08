/**
 * Order creation.
 *
 * An order exists before its payment does, and that sequencing is the whole
 * point of this file. A customer who abandons the payment page, or whose card
 * is declined, still leaves behind a real order with a real number — so
 * `UK-18092026-3` is something support can look up, read back over the phone,
 * and let the customer retry. Minting the number only once money had arrived
 * would leave every failed attempt anonymous, and the failed attempts are
 * exactly the ones somebody has to chase.
 *
 * Nothing here knows anything about a payment provider. This produces an order
 * in PENDING with stock reserved and a deadline to pay; the payment layer
 * attaches to it afterwards and moves it on.
 *
 * Money is never accepted from the caller. Unit prices, discount, delivery and
 * total are all re-derived here from the catalogue, the promotion table and the
 * delivery zones. `CreateOrderInput` has no field through which a client could
 * propose an amount, which is a stronger guarantee than validating one.
 */

import { commerceConfig, receiptTokenSecret } from '@/lib/config';
import { businessDay, daysFromNow, hoursFromNow } from '@/lib/dates';
import { query, queryMaybe, withTransaction, type Tx } from '@/lib/db';
import { koboFromDb } from '@/lib/money';
import type { FulfilmentState, PaymentState } from '@/lib/order-state';
import { resolveQuantity } from '@/lib/stock';
import type { AddressInput } from '@/lib/validation';
import { deriveVerificationToken } from '@/lib/verification';

import { priceLines, type PricedLine } from './catalogue';
import { EMAIL_TEMPLATE, queueOrderEmail } from './notifications';
import { allocateOrderNumber } from './order-number';
import { findOrder } from './order-view';
import { quoteOrder, type OrderQuote } from './pricing';

/* ------------------------------------------------------------------ types -- */

/**
 * A cart line resolved against the catalogue and capped by stock.
 *
 * `PricedLine` deliberately carries no quantity — it answers "what does this
 * cost", not "how many". The quantity is zipped back on here, after the stock
 * cap has been applied, so everything downstream prices the number of units
 * that will actually be shipped.
 */
interface OrderLine extends PricedLine {
  quantity: number;
}

export interface CreateOrderInput {
  /**
   * The cart being converted. Resolved by the caller from the session cookie —
   * this module never accepts an owner identity it would then have to trust.
   */
  cartId: string;
  /** Null for a guest checkout. */
  userId: string | null;
  /**
   * Scopes the idempotency key to one shopper. Idempotency keys are generated
   * by the browser, so two customers can pick the same one; without this, the
   * second would be handed the first one's order.
   */
  ownerKey: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  deliveryAddress: AddressInput;
  deliveryZoneId?: string | null;
  promoCode?: string | null;
  notes?: string | null;
  /** A double-tapped "Place order" must not mint two order numbers. */
  idempotencyKey: string;
  /** Injectable so tests can place an order on a chosen day. */
  now?: Date;
}

export interface CreatedOrder {
  /** Internal identity. Never shown to a customer, never sent to a provider. */
  id: string;
  /** Customer-facing identity: UK-DDMMYYYY-N. */
  orderNumber: string;
  paymentState: PaymentState;
  fulfilmentState: FulfilmentState;
  totalKobo: number;
  currency: 'NGN';
  /** Proves receipt authenticity to anyone holding the QR code. */
  verificationToken: string;
  /** After this, an unpaid order may be expired and its stock released. */
  paymentExpiresAt: Date | null;
  placedAt: Date;
}

export type CreateOrderFailure =
  /** Nothing in the cart the catalogue can still sell. */
  | 'EMPTY_CART'
  /** A made-to-order item; those are quoted by hand, not checked out. */
  | 'QUOTE_ONLY_ITEMS'
  /** A line the catalogue has stopped selling since it was added to the cart. */
  | 'PRODUCT_UNAVAILABLE'
  /** Stock ran out between the cart page and this transaction. */
  | 'OUT_OF_STOCK'
  /** The promotion hit its usage limit mid-checkout; the total is now stale. */
  | 'PROMOTION_UNAVAILABLE'
  /** The same idempotency key is already in flight, or belongs to someone else. */
  | 'IN_PROGRESS';

export type CreateOrderResult =
  | { ok: true; order: CreatedOrder; reused: boolean }
  | { ok: false; reason: CreateOrderFailure; message: string };

/** Event types written to `order_events`. Added to as later states are built. */
export const ORDER_EVENT = {
  CREATED: 'ORDER_CREATED',
} as const;

/**
 * Aborts the order transaction with a reportable reason.
 *
 * This has to be a throw rather than a return. `withTransaction` commits on
 * return and rolls back only on a throw, so returning a failure after stock had
 * been reserved would commit those reservations and quietly remove the units
 * from sale for an order that was never created.
 */
class OrderAbort extends Error {
  // Declared and assigned rather than written as a constructor parameter
  // property. A parameter property is the one TypeScript form that needs code
  // *generated*, not just types erased, so it fails outright under Node's
  // strip-only `--experimental-strip-types` — the mode every script in
  // scripts/ runs in. `StateTransitionError` in lib/order-state.ts avoids it
  // for the same reason.
  readonly reason: CreateOrderFailure;

  constructor(reason: CreateOrderFailure, message: string) {
    super(message);
    this.name = 'OrderAbort';
    this.reason = reason;
  }
}

const IN_PROGRESS_MESSAGE =
  'This order is already being placed. Give it a moment, then check your orders before trying again.';

/* ----------------------------------------------------------------- create -- */

interface CartItemRow {
  id: string;
  product_id: string;
  variant_id: string | null;
  quantity: number;
}

interface OrderRow {
  id: string;
  order_number: string;
  payment_state: PaymentState;
  fulfilment_state: FulfilmentState;
  total_kobo: string;
  verification_token: string;
  payment_expires_at: Date | null;
  placed_at: Date;
}

const ORDER_COLUMNS = `id, order_number, payment_state::text AS payment_state,
        fulfilment_state::text AS fulfilment_state, total_kobo::text AS total_kobo,
        verification_token, payment_expires_at, placed_at`;

function toCreatedOrder(row: OrderRow): CreatedOrder {
  return {
    id: row.id,
    orderNumber: row.order_number,
    paymentState: row.payment_state,
    fulfilmentState: row.fulfilment_state,
    totalKobo: koboFromDb(row.total_kobo, 'order total'),
    currency: 'NGN',
    verificationToken: row.verification_token,
    paymentExpiresAt: row.payment_expires_at,
    placedAt: row.placed_at,
  };
}

/**
 * The order a previous request with this idempotency key already produced.
 *
 * Null means the key is new and the checkout should proceed. A result means it
 * is not: either the finished order, or a refusal when the key is held by a
 * different shopper. Keys are generated by the browser, so two customers can
 * pick the same one; handing back the order would disclose it, and both
 * answers below are true of both cases and disclose neither.
 */
async function replayedOrder(
  idempotencyKey: string,
  ownerKey: string,
): Promise<CreateOrderResult | null> {
  const attempt = await queryMaybe<{ owner_key: string; order_id: string | null }>(
    `SELECT owner_key, order_id FROM checkout_attempts WHERE idempotency_key = $1`,
    [idempotencyKey],
  );
  if (!attempt) return null;

  if (attempt.owner_key !== ownerKey || attempt.order_id === null) {
    return { ok: false, reason: 'IN_PROGRESS', message: IN_PROGRESS_MESSAGE };
  }

  const row = await queryMaybe<OrderRow>(`SELECT ${ORDER_COLUMNS} FROM orders WHERE id = $1`, [
    attempt.order_id,
  ]);
  // The attempt row cascades with the order, so a missing order here means the
  // two were read across a deletion. Refusing is safer than starting over.
  if (!row) return { ok: false, reason: 'IN_PROGRESS', message: IN_PROGRESS_MESSAGE };

  return { ok: true, order: toCreatedOrder(row), reused: true };
}

/**
 * Turn a cart into an order.
 *
 * Returns a failure rather than throwing for anything the customer can act on —
 * an empty cart, a sold-out line, an expired promotion — because those are
 * outcomes of a normal checkout, not faults. Anything else (a broken
 * connection, a violated constraint) throws, because the customer cannot fix it
 * and the caller must not mistake it for a decision.
 */
export async function createOrder(input: CreateOrderInput): Promise<CreateOrderResult> {
  const now = input.now ?? new Date();

  // A replay is answered before anything else is read.
  //
  // This cannot wait for the claim inside the transaction. Placing the first
  // order empties the cart, so a second press of the same button arrives here
  // with nothing left to price and would be told "your cart is empty" — which
  // is both false and alarming, and is precisely the case the idempotency key
  // exists to absorb. The in-transaction claim still matters; it catches the
  // narrower race where the first request has not committed yet.
  const replay = await replayedOrder(input.idempotencyKey, input.ownerKey);
  if (replay) return replay;

  const items = await query<CartItemRow>(
    `SELECT id, product_id, variant_id, quantity
       FROM cart_items
      WHERE cart_id = $1
      ORDER BY created_at, id`,
    [input.cartId],
  );
  if (items.length === 0) {
    return { ok: false, reason: 'EMPTY_CART', message: 'Your cart is empty.' };
  }

  const priced = await priceLines(
    items.map((item) => ({
      productId: item.product_id,
      variantId: item.variant_id,
      quantity: item.quantity,
    })),
  );

  const lines: OrderLine[] = [];
  /** Cart rows whose product the catalogue will no longer price. See below. */
  const unsellable: string[] = [];
  for (const item of items) {
    const match = priced.find(
      (line) => line.productId === item.product_id && line.variantId === item.variant_id,
    );

    // Unpublished, archived, or otherwise no longer sellable since it was added.
    // Collected rather than skipped — the refusal is after the loop, so the
    // message can name every affected line instead of only the first.
    if (!match) {
      unsellable.push(item.product_id);
      continue;
    }

    if (match.requiresQuote) {
      return {
        ok: false,
        reason: 'QUOTE_ONLY_ITEMS',
        message: `${match.productName} is made to order and is priced by our team. Remove it and request a design.`,
      };
    }

    const stock = resolveQuantity(match, item.quantity);
    if (!stock.available) {
      return {
        ok: false,
        reason: 'OUT_OF_STOCK',
        message: `${match.productName} is out of stock. Remove it to continue.`,
      };
    }

    lines.push({ ...match, quantity: stock.quantity });
  }

  // An item the catalogue has stopped selling is not quietly dropped from an
  // order the customer is about to pay for.
  //
  // This branch used to `continue` past it, on the grounds that the cart page
  // had already said the line "will not be ordered". That notice is a
  // `role="status"` paragraph the customer need never have read: a product
  // disabled by the showroom while they were typing their address is announced
  // on a page they have already left. Nothing required an acknowledgement and
  // nothing recorded the omission, so the card was charged for the remaining
  // lines and the receipt looked entirely normal, one item short.
  //
  // Refusing is the honest answer. The customer goes back to the cart, where the
  // line is named and carries its own Remove button, and nothing is charged
  // until they have agreed to the smaller order.
  if (unsellable.length > 0) {
    const named = await query<{ name: string }>(
      `SELECT name FROM products WHERE id = ANY($1::uuid[]) ORDER BY name`,
      [unsellable],
    );
    const listed = named.map((row) => row.name).join(', ');
    return {
      ok: false,
      reason: 'PRODUCT_UNAVAILABLE',
      message:
        named.length === 0
          ? 'This item is no longer available. Remove it from your cart to continue.'
          : named.length === 1
            ? `${listed} is no longer available. Remove it from your cart to continue.`
            : `These items are no longer available: ${listed}. Remove them from your cart to continue.`,
    };
  }

  if (lines.length === 0) {
    return {
      ok: false,
      reason: 'EMPTY_CART',
      message: 'Nothing in your cart is available to order right now.',
    };
  }

  // One calculation. The figures it returns are written to `orders`, sent to
  // the payment provider, printed on the receipt and compared against the
  // webhook — so there is no second place for them to be computed differently.
  const quote = await quoteOrder<OrderLine>({
    lines,
    state: input.deliveryAddress.state,
    deliveryZoneId: input.deliveryZoneId ?? null,
    promoCode: input.promoCode ?? null,
    userId: input.userId,
    now,
  });

  try {
    return await withTransaction(async (tx) => {
      const order = await writeOrder(tx, input, quote, now);
      return order;
    });
  } catch (error) {
    if (error instanceof OrderAbort) {
      return { ok: false, reason: error.reason, message: error.message };
    }
    throw error;
  }
}

async function writeOrder(
  tx: Tx,
  input: CreateOrderInput,
  quote: OrderQuote<OrderLine>,
  now: Date,
): Promise<CreateOrderResult> {
  // 1. Claim the idempotency key before anything else is spent.
  //
  // `ON CONFLICT DO NOTHING` waits on a conflicting row that another
  // transaction has inserted but not yet committed, so a double-tap arrives
  // here second and finds the finished order rather than racing it.
  const claimed = await tx.queryMaybe<{ idempotency_key: string }>(
    `INSERT INTO checkout_attempts (idempotency_key, owner_key)
     VALUES ($1, $2)
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING idempotency_key`,
    [input.idempotencyKey, input.ownerKey],
  );

  if (!claimed) {
    const existing = await tx.queryMaybe<{ owner_key: string; order_id: string | null }>(
      `SELECT owner_key, order_id FROM checkout_attempts WHERE idempotency_key = $1`,
      [input.idempotencyKey],
    );

    // A key held by a different shopper is a collision, not a replay. Keys come
    // from the browser, so one customer could send another's; handing back the
    // order would disclose it. Both cases report the same thing, which is true
    // of both and discloses neither.
    if (!existing || existing.owner_key !== input.ownerKey || existing.order_id === null) {
      throw new OrderAbort('IN_PROGRESS', IN_PROGRESS_MESSAGE);
    }

    const row = await tx.queryMaybe<OrderRow>(
      `SELECT ${ORDER_COLUMNS} FROM orders WHERE id = $1`,
      [existing.order_id],
    );
    if (!row) throw new OrderAbort('IN_PROGRESS', IN_PROGRESS_MESSAGE);
    return { ok: true, order: toCreatedOrder(row), reused: true };
  }

  // 2. Take the stock, then take the number.
  //
  // Allocating the daily sequence locks today's counter row until this
  // transaction commits, so every other checkout placed today queues behind
  // this one. A checkout that is going to fail on stock anyway must find that
  // out before it is holding that lock, not while.
  //
  // `reserve_stock` decides for itself whether a line is constrained — it
  // ignores the guard for untracked and backorder-friendly products — so this
  // calls it for every line that has an inventory row and trusts the answer.
  for (const line of quote.lines) {
    if (line.inventoryId === null) continue;
    const reserved = await tx.queryOne<{ reserve_stock: boolean }>(
      `SELECT reserve_stock($1, $2) AS reserve_stock`,
      [line.inventoryId, line.quantity],
    );
    if (!reserved.reserve_stock) {
      throw new OrderAbort(
        'OUT_OF_STOCK',
        `${line.productName} sold out while you were checking out. Please review your cart.`,
      );
    }
  }

  // 3. Spend a promotion use, under the same lock that grants it.
  //
  // `resolvePromotion` checked the limit while quoting, which is a read — two
  // customers can pass that check with one use left between them. The guard in
  // this UPDATE is the one that actually decides, and a miss means the total
  // already quoted is no longer the price, so the order cannot proceed at it.
  if (quote.appliedPromotion) {
    const spent = await tx.query(
      `UPDATE promotions
          SET times_used = times_used + 1
        WHERE id = $1 AND (usage_limit IS NULL OR times_used < usage_limit)
      RETURNING id`,
      [quote.appliedPromotion.id],
    );
    if (spent.length === 0) {
      throw new OrderAbort(
        'PROMOTION_UNAVAILABLE',
        `Promotion ${quote.appliedPromotion.code} has just been fully claimed. Your total has changed.`,
      );
    }
  }

  // 4. The number. Concurrency-safe by construction — see order-number.ts.
  const reference = await allocateOrderNumber(tx, now);

  const verificationToken = deriveVerificationToken(reference.value, receiptTokenSecret());
  const paymentExpiresAt = hoursFromNow(commerceConfig().unpaidOrderTtlHours, now);

  // Estimates, not promises: they are the zone's own stated window measured
  // from today, and they are null when no zone covers this address rather than
  // a guess that would read as a commitment.
  const estimatedFrom = quote.delivery ? businessDay(daysFromNow(quote.delivery.minDays, now)) : null;
  const estimatedTo = quote.delivery ? businessDay(daysFromNow(quote.delivery.maxDays, now)) : null;

  const row = await tx.queryOne<OrderRow>(
    `INSERT INTO orders (
        order_number, user_id, guest_email, contact_name, contact_phone,
        subtotal_kobo, discount_kobo, delivery_kobo, tax_kobo, total_kobo,
        promotion_id, promotion_code,
        delivery_address, delivery_zone_id, delivery_method,
        estimated_delivery_from, estimated_delivery_to,
        verification_token, notes, placed_at, payment_expires_at
     ) VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9, $10,
        $11, $12,
        $13::jsonb, $14, $15,
        $16, $17,
        $18, $19, $20, $21
     )
     RETURNING ${ORDER_COLUMNS}`,
    [
      reference.value,
      input.userId,
      // Stored for signed-in customers too. This is the address the customer
      // asked us to use for *this* order, which is not necessarily the one on
      // their account, and it is where the receipt has to go.
      input.contactEmail,
      input.contactName,
      input.contactPhone,
      quote.subtotalKobo,
      quote.discountKobo,
      quote.deliveryKobo,
      quote.taxKobo,
      quote.totalKobo,
      quote.appliedPromotion?.id ?? null,
      quote.appliedPromotion?.code ?? null,
      JSON.stringify(input.deliveryAddress),
      quote.deliveryZone?.id ?? null,
      'DELIVERY',
      estimatedFrom,
      estimatedTo,
      verificationToken,
      input.notes?.trim() || null,
      now,
      paymentExpiresAt,
    ],
  );

  // 5. The items, as a snapshot. Names, SKUs and prices are copied rather than
  // referenced, so renaming or repricing a product later cannot rewrite what
  // somebody was charged. The product id is kept alongside and nulls out if the
  // product is deleted; the snapshot survives it.
  const itemValues: unknown[] = [];
  const itemTuples = quote.lines.map((line, index) => {
    const base = index * 10;
    itemValues.push(
      row.id,
      line.productId,
      line.variantId,
      line.productName,
      line.variantName,
      line.sku,
      line.imageCid,
      line.unitPriceKobo,
      line.quantity,
      line.lineTotalKobo,
    );
    return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10})`;
  });
  await tx.query(
    `INSERT INTO order_items (
        order_id, product_id, variant_id, product_name, variant_name,
        sku, image_cid, unit_price_kobo, quantity, line_total_kobo
     ) VALUES ${itemTuples.join(', ')}`,
    itemValues,
  );

  if (quote.appliedPromotion) {
    await tx.query(
      `INSERT INTO promotion_redemptions (promotion_id, order_id, user_id, amount_kobo)
       VALUES ($1, $2, $3, $4)`,
      [quote.appliedPromotion.id, row.id, input.userId, quote.promotionDiscountKobo],
    );
  }

  // 6. Point the idempotency key at the order it produced, so the replay above
  // has something to find.
  await tx.query(`UPDATE checkout_attempts SET order_id = $1 WHERE idempotency_key = $2`, [
    row.id,
    input.idempotencyKey,
  ]);

  await tx.query(
    `INSERT INTO order_events (order_id, event_type, to_state, message, metadata, actor_id)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
    [
      row.id,
      ORDER_EVENT.CREATED,
      'PENDING',
      'Order placed. Awaiting payment.',
      JSON.stringify({
        itemCount: quote.itemCount,
        totalKobo: quote.totalKobo,
        // Recorded because an order whose delivery could not be priced needs
        // a human to quote it, and the admin should not have to infer that
        // from a zero fee.
        deliveryConfigured: quote.deliveryConfigured,
        promotionCode: quote.appliedPromotion?.code ?? null,
      }),
      input.userId,
    ],
  );

  // 7. Empty the cart. The order is now the customer's copy of what they asked
  // for, and payment is retried from the order rather than from here, so a cart
  // left full would only offer them a way to buy it all twice.
  await tx.query(`DELETE FROM cart_items WHERE cart_id = $1`, [input.cartId]);
  // The order is now the durable copy of the basket. Drop the empty cart row so
  // abandoned checkout attempts do not accumulate forever; a replay is keyed by
  // checkout_attempts, not by the cart id.
  await tx.query(`DELETE FROM carts WHERE id = $1`, [input.cartId]);

  // 8. Record that the customer is owed a confirmation, in this same
  // transaction. If the order commits so does the obligation; if it rolls back
  // the obligation goes with it. Nothing is sent from here — an SMTP handshake
  // inside a transaction that holds stock reservations is exactly the wrong
  // place for a third party to be slow. `deliverPending()` drains it after.
  //
  // Read back through `tx` because the row is not visible outside it yet.
  const placed = await findOrder(reference.value, tx);
  if (placed !== null) {
    await queueOrderEmail(EMAIL_TEMPLATE.ORDER_CREATED, placed, { exec: tx });
  }

  return { ok: true, order: toCreatedOrder(row), reused: false };
}

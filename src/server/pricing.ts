/**
 * Loading the rules an order is priced against — server only.
 *
 * The arithmetic is not here. Every total is computed by `quote()` in
 * `lib/pricing.ts`, which is pure and directly tested. This module's whole job is
 * to turn four database tables — `delivery_zones`, `product_delivery_options`,
 * `promotions`, `promotion_redemptions` — plus the tax configuration into the
 * `DeliveryRule`, `PromotionRule` and `TaxRule` that calculator takes, hand them
 * over, and decorate the result with the few things only a database can answer.
 *
 * That split is deliberate, and it is the fix for a real defect. This file used
 * to carry its own copy of the arithmetic, and the two copies had drifted:
 *
 *   - it measured the free-delivery threshold against the *pre-discount*
 *     subtotal, while `lib/pricing.ts` measures it after the discount;
 *   - it taxed goods *plus delivery*, while `lib/pricing.ts` taxes goods only.
 *
 * Two answers to "what does this order cost" is one too many when one of them is
 * written to `orders.total_kobo` and the other is shown in the basket. There is
 * now exactly one implementation, and it is the one with tests — including the
 * one named "measures the free-delivery threshold after discount, not before".
 *
 * Nothing here accepts an amount from the caller. Prices come from the
 * catalogue, the delivery fee from `delivery_zones` (or, for a product that
 * configures its own, `product_delivery_options`), the discount from
 * `promotions`. A client that posts `discount_kobo: 500000` changes nothing,
 * because there is no parameter to receive it.
 */

import { commerceConfig } from '@/lib/config';
import { overrideZone, resolveProductDelivery } from './product-delivery';
import { query, queryMaybe } from '@/lib/db';
import { koboFromDb, subtractKobo } from '@/lib/money';
import {
  PROMOTION_REJECTION_MESSAGES,
  type DeliveryRule,
  type PriceableLine,
  type PromotionRejection,
  type PromotionRule,
  type Quote,
  type TaxRule,
  inclusiveTaxPortion,
  quote,
} from '@/lib/pricing';

/* -------------------------------------------------------------- rejections -- */

/**
 * `USER_LIMIT_REACHED` is the one rejection the pure calculator cannot reach. It
 * is a fact about this customer's redemption history rather than about the
 * basket, so it is decided here and the union is widened — rather than teaching
 * `lib/pricing.ts` about a database table and spoiling the property that makes it
 * testable.
 */
export type OrderPromotionRejection = PromotionRejection | 'USER_LIMIT_REACHED';

export const ORDER_PROMOTION_REJECTION_MESSAGES: Record<OrderPromotionRejection, string> = {
  ...PROMOTION_REJECTION_MESSAGES,
  USER_LIMIT_REACHED: 'You have already used that promo code.',
};

/* ---------------------------------------------------------------- delivery -- */

/**
 * A configured delivery zone.
 *
 * Extends `DeliveryRule` — what the calculator needs — with the two fields only
 * the UI uses, so a single row read serves both.
 */
export interface DeliveryZone extends DeliveryRule {
  states: string[];
  supportsPickup: boolean;
}

interface ZoneRow {
  id: string;
  name: string;
  states: string[];
  fee_kobo: string;
  free_above_kobo: string | null;
  min_days: number;
  max_days: number;
  supports_pickup: boolean;
}

const ZONE_COLUMNS =
  'id, name, states, fee_kobo, free_above_kobo, min_days, max_days, supports_pickup';

function toZone(row: ZoneRow): DeliveryZone {
  return {
    id: row.id,
    name: row.name,
    states: row.states,
    feeKobo: koboFromDb(row.fee_kobo, 'delivery fee'),
    freeAboveKobo:
      row.free_above_kobo === null
        ? null
        : koboFromDb(row.free_above_kobo, 'free delivery threshold'),
    minDays: row.min_days,
    maxDays: row.max_days,
    supportsPickup: row.supports_pickup,
  };
}

/**
 * The cheapest active zone covering a state, optionally restricted to one id.
 *
 * A zone naming the state wins over the nationwide catch-all — the `ORDER BY` on
 * the containment test, not the fee, decides that — and among equals the cheapest
 * wins, so a misconfiguration overcharges nobody.
 */
async function findZone(
  state: string,
  zoneId: string | null,
): Promise<DeliveryZone | null> {
  if (zoneId) {
    const row = await queryMaybe<ZoneRow>(
      `SELECT ${ZONE_COLUMNS}
         FROM delivery_zones
        WHERE is_active
          AND id = $2::uuid
          AND (states @> ARRAY[$1]::text[] OR cardinality(states) = 0)
        LIMIT 1`,
      [state, zoneId],
    );

    return row === null ? null : toZone(row);
  }

  const rows = await query<ZoneRow>(
    `SELECT ${ZONE_COLUMNS}
       FROM delivery_zones
      WHERE is_active
        AND (states @> ARRAY[$1]::text[] OR cardinality(states) = 0)
      ORDER BY fee_kobo ASC, name ASC`,
    [state],
  );

  if (rows.length === 0) return null;

  if (rows.length > 1) {
    throw new Error(
      `Ambiguous delivery configuration: ${state} is covered by ${rows.length} active delivery zones.`,
    );
  }

  return toZone(rows[0]);
}

/**
 * The zone an order to this state will be delivered by, or null when the
 * merchant has configured none.
 *
 * Null is an honest answer, not a failure: the checkout then shows that delivery
 * will be confirmed separately, which is the truth. Quoting an invented ₦0 fee
 * and calling it "Delivery" would put a number on a real receipt that nobody
 * agreed to.
 */
export async function resolveDeliveryZone(
  state: string,
  preferredZoneId?: string | null,
): Promise<DeliveryZone | null> {
  if (preferredZoneId) {
    const preferred = await findZone(state, preferredZoneId);
    // A zone the customer picked that does not actually cover this address must
    // not stand — otherwise a Lagos rate could be chosen for a Kano delivery.
    if (preferred) return preferred;
  }
  return findZone(state, null);
}

/** Every active zone, cheapest first — for the checkout selector and the admin. */
export async function listDeliveryZones(): Promise<DeliveryZone[]> {
  const rows = await query<ZoneRow>(
    `SELECT ${ZONE_COLUMNS} FROM delivery_zones WHERE is_active ORDER BY fee_kobo, name`,
  );
  return rows.map(toZone);
}

/* -------------------------------------------------------------- promotions -- */

interface PromotionRow {
  id: string;
  code: string;
  description: string | null;
  type: 'PERCENTAGE' | 'FIXED';
  /** `integer` in the schema — percent for PERCENTAGE, kobo for FIXED. */
  value: number;
  min_order_kobo: string;
  max_discount_kobo: string | null;
  applies_to_product_ids: string[];
  applies_to_category_ids: string[];
  starts_at: Date;
  ends_at: Date | null;
  usage_limit: number | null;
  usage_limit_per_user: number | null;
  times_used: number;
  is_active: boolean;
}

export type PromotionLookup =
  | { rule: PromotionRule; description: string | null }
  | { rejection: OrderPromotionRejection };

/**
 * Look up a promo code and apply the one eligibility rule the calculator cannot.
 *
 * Deliberately *not* checked here: active flag, window, total usage limit,
 * minimum order and scope. Those are all decidable from the rule plus the basket,
 * so `evaluatePromotion` owns them and this function passes the raw values
 * through untouched. Duplicating them is how the two modules drifted apart the
 * first time.
 *
 * Checked here: the per-customer limit, because "how many times has *this* person
 * used this code" is a query against `promotion_redemptions` and nothing else.
 * It can only be enforced for a signed-in customer; a guest checkout has no
 * identity to count against, which is a property of guest checkout rather than
 * an omission.
 *
 * The rejection reasons are specific — "minimum order not met" is far more
 * useful to an honest customer than "invalid code" — and an unknown code is
 * indistinguishable from any other unknown code, so the endpoint reveals nothing
 * about which codes exist. Rate limiting on the apply-code route is what bounds
 * guessing.
 */
export async function resolvePromotion(
  code: string,
  userId: string | null,
): Promise<PromotionLookup> {
  const row = await queryMaybe<PromotionRow>(
    `SELECT id, code, description, type::text AS type, value, min_order_kobo, max_discount_kobo,
            applies_to_product_ids, applies_to_category_ids, starts_at, ends_at,
            usage_limit, usage_limit_per_user, times_used, is_active
       FROM promotions
      WHERE code = $1`,
    [code.trim().toUpperCase()],
  );

  if (row === null) return { rejection: 'NOT_FOUND' };

  if (row.usage_limit_per_user !== null && userId !== null) {
    const used = await queryMaybe<{ count: string }>(
      `SELECT count(*)::text AS count
         FROM promotion_redemptions
        WHERE promotion_id = $1 AND user_id = $2`,
      [row.id, userId],
    );
    if (Number(used?.count ?? '0') >= row.usage_limit_per_user) {
      return { rejection: 'USER_LIMIT_REACHED' };
    }
  }

  return {
    description: row.description,
    rule: {
      id: row.id,
      code: row.code,
      type: row.type,
      value: row.value,
      minOrderKobo: koboFromDb(row.min_order_kobo, 'minimum order'),
      maxDiscountKobo:
        row.max_discount_kobo === null
          ? null
          : koboFromDb(row.max_discount_kobo, 'maximum discount'),
      appliesToProductIds: row.applies_to_product_ids,
      appliesToCategoryIds: row.applies_to_category_ids,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      usageLimit: row.usage_limit,
      timesUsed: row.times_used,
      isActive: row.is_active,
    },
  };
}

/* --------------------------------------------------------------------- tax -- */

/**
 * The configured tax rule, or null when tax is off.
 *
 * Nigerian VAT is 7.5%, but whether this merchant charges it, at what rate, and
 * whether displayed prices already include it is a business and tax decision. It
 * is therefore configuration (`TAX_PERCENT`, `TAX_LABEL`, `TAX_INCLUSIVE`) and
 * defaults to off. Inventing a tax line the merchant has not agreed to would put
 * a wrong number on a real receipt.
 */
export function taxRule(): TaxRule | null {
  const { taxPercent, taxLabel, taxInclusive } = commerceConfig();
  if (taxPercent <= 0) return null;
  return { percent: taxPercent, label: taxLabel, inclusive: taxInclusive };
}

/* ------------------------------------------------------------------- quote -- */

/** An input line with the two figures the calculator adds to it. */
type QuotedOf<L extends PriceableLine> = L & {
  lineTotalKobo: number;
  itemDiscountKobo: number;
};

export interface QuoteRequest<L extends PriceableLine = PriceableLine> {
  /**
   * The basket, already resolved against the catalogue. Every line must be
   * available at the quantity given: an out-of-stock line belongs in the
   * "removed" list the cart already produces, not in a total the customer is
   * asked to pay.
   */
  lines: L[];
  /** Nigerian state from the delivery address, used to pick the zone. */
  state: string;
  deliveryZoneId?: string | null;
  promoCode?: string | null;
  /** Null for a guest checkout; the per-customer promotion limit needs it. */
  userId: string | null;
  /** Injectable for tests and for pricing an order at the instant it was placed. */
  now?: Date;
}

export interface OrderQuote<L extends PriceableLine = PriceableLine>
  extends Omit<Quote, 'lines' | 'promotionRejection'> {
  lines: QuotedOf<L>[];
  promotionRejection: OrderPromotionRejection | null;
  /** Ready to show next to the promo field; null when nothing was rejected. */
  promotionRejectionMessage: string | null;
  /**
   * Tax already contained in the displayed prices. Informational — shown on the
   * receipt as "includes ₦x VAT" and never added to the total, because
   * `total = subtotal - discount + delivery + tax` is a CHECK constraint on
   * `orders` and adding inclusive tax again would both break it and overcharge.
   */
  taxIncludedKobo: number;
  deliveryZone: DeliveryZone | null;
  /** Set when the zone's threshold waived the fee. */
  deliveryFreeReason: string | null;
  /**
   * False when no zone covers this address. The total is still correct — it just
   * carries no delivery — and the UI must say the cost will be confirmed.
   */
  deliveryConfigured: boolean;
  deliveryWindow: string | null;
}

/**
 * The authoritative quote for an order.
 *
 * The figures this returns are what get written to `orders`, sent to the payment
 * provider, printed on the receipt, and compared against the webhook. One
 * calculation, used four times.
 */
export async function quoteOrder<L extends PriceableLine>(
  request: QuoteRequest<L>,
): Promise<OrderQuote<L>> {
  const now = request.now ?? new Date();
  const code = request.promoCode?.trim() ?? '';

  // Independent reads; no reason to pay for them in series.
  const [zone, lookup] = await Promise.all([
    resolveDeliveryZone(request.state, request.deliveryZoneId),
    code ? resolvePromotion(code, request.userId) : Promise.resolve(null),
  ]);

  const productDelivery = await resolveProductDelivery(
    request.lines.map((line) => line.productId),
    request.state,
    zone,
  );

  // A product configured for this state prices its own delivery; everything else
  // is priced by its zone exactly as before. The override is shaped as a
  // `DeliveryZone` on purpose — the calculator below, the free-delivery
  // threshold, the receipt and the webhook comparison then need no knowledge
  // that per-product delivery exists at all, which is the only way to keep one
  // delivery calculation rather than two.
  const delivery =
    productDelivery === null ? zone : overrideZone(zone, productDelivery, request.state);

  // A promotion rejected here is simply not handed to the calculator: `quote()`
  // decides only from rules it was given, and passing a rule it must then ignore
  // would put the eligibility logic in two places again.
  const serverRejection = lookup !== null && 'rejection' in lookup ? lookup.rejection : null;
  const rule = lookup !== null && 'rule' in lookup ? lookup.rule : null;

  const tax = taxRule();

  const base = quote({
    lines: request.lines,
    promotion: rule,
    promotionCodeSubmitted: code === '' ? null : code,
    delivery,
    tax,
    now,
  });

  const promotionRejection: OrderPromotionRejection | null =
    serverRejection ?? base.promotionRejection;

  const discountedSubtotal = subtractKobo(base.subtotalKobo, base.discountKobo);

  // Derived from the calculator's output rather than recomputed. Re-testing the
  // threshold here would be a second implementation of the exact rule this
  // rewrite exists to unify — and the one that was previously wrong.
  const deliveryFreeReason =
    delivery !== null && delivery.feeKobo > 0 && base.deliveryKobo === 0
      ? 'Free delivery on this order'
      : null;

  return {
    ...base,
    // `quote()` spreads each input line into its result, so every field the
    // caller supplied — sku, product name, image, inventory id — survives into
    // the quoted line. This restores in the type system what is already true at
    // runtime, which is what lets checkout hand these straight to the
    // order-items snapshot instead of re-joining them against the cart by key.
    lines: base.lines as unknown as QuotedOf<L>[],
    promotionRejection,
    promotionRejectionMessage:
      promotionRejection === null ? null : ORDER_PROMOTION_REJECTION_MESSAGES[promotionRejection],
    taxIncludedKobo:
      tax !== null && tax.inclusive ? inclusiveTaxPortion(discountedSubtotal, tax.percent) : 0,
    deliveryZone: delivery,
    deliveryFreeReason,
    deliveryConfigured: delivery !== null,
    deliveryWindow:
      productDelivery === null
        ? null
        : formatDeliveryWindow(
            productDelivery.minMinutes,
            productDelivery.maxMinutes,
          ),
  };
}

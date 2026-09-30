/**
 * Per-product, per-state delivery.
 *
 * `delivery_zones` groups states into a handful of zones and prices them in
 * whole days. That is the right shape for most of the catalogue and it stays
 * exactly as it is. What it cannot express is a specific product's specific
 * journey: a Kano-to-Katsina run is two to three HOURS, and the nearest thing
 * whole days can say is "0", which reads as "we do not deliver".
 *
 * `product_delivery_options` is the override. A product with no rows here
 * behaves precisely as it did before this module existed, which is why adding
 * it changed no existing quote.
 *
 * MINUTES ARE THE STORED UNIT. Hours and days are how people talk, and this
 * module converts for display, but '2-3 hours' is a sentence, not a duration:
 * you cannot compare it, add it, or sort by it. Everything below is integers.
 *
 * THERE IS ONE DELIVERY CALCULATION. This module does not price orders. It
 * resolves the rule that applies and hands it to `quoteOrder`, which is the
 * authoritative quote for checkout, the receipt, the provider and the webhook.
 * Nothing here re-implements the free-delivery threshold or the total.
 */

import { query, queryMaybe } from '@/lib/db';
import { koboFromDb } from '@/lib/money';
import type { DeliveryZone } from './pricing';

export type ProductDeliveryRule = {
  state: string;
  feeKobo: number;
  minMinutes: number;
  maxMinutes: number;
};

type RuleRow = {
  product_id: string;
  state: string;
  fee_kobo: string;
  min_duration_minutes: number;
  max_duration_minutes: number;
};

function toRule(row: RuleRow): ProductDeliveryRule {
  return {
    state: row.state,
    feeKobo: koboFromDb(row.fee_kobo, 'product delivery fee'),
    minMinutes: row.min_duration_minutes,
    maxMinutes: row.max_duration_minutes,
  };
}

const RULE_COLUMNS = 'product_id, state, fee_kobo, min_duration_minutes, max_duration_minutes';

/** Every rule configured for a product, for the admin editor and product page. */
export async function listProductDeliveryRules(productId: string): Promise<ProductDeliveryRule[]> {
  const rows = await query<RuleRow>(
    `SELECT ${RULE_COLUMNS} FROM product_delivery_options WHERE product_id = $1 ORDER BY state`,
    [productId],
  );
  return rows.map(toRule);
}

/** The rule for one product and one state, or null to fall back to the zone. */
export async function findProductDeliveryRule(
  productId: string,
  state: string,
): Promise<ProductDeliveryRule | null> {
  const row = await queryMaybe<RuleRow>(
    `SELECT ${RULE_COLUMNS} FROM product_delivery_options WHERE product_id = $1 AND state = $2`,
    [productId, state],
  );
  return row === null ? null : toRule(row);
}

/* ------------------------------------------------------------- resolution -- */

export type ResolvedProductDelivery = {
  feeKobo: number;
  minMinutes: number;
  maxMinutes: number;
  /** How many of the order's products carried a rule for this state. */
  covered: number;
};

/**
 * Combines the per-product rules in a basket into one order-level rule.
 *
 * An order is one delivery, so the rules have to collapse to a single fee and a
 * single window, and how they collapse is a business decision worth stating.
 *
 * FEE IS THE MAXIMUM, NOT THE SUM. One van makes one trip; charging the Kano
 * fee twice because the basket holds two Kano-configured items would bill the
 * customer for a journey nobody makes. Taking the highest applicable fee also
 * means a misconfigured row can only ever undercharge us, never overcharge
 * them — the same direction `findZone` already chose when it prefers the
 * cheapest matching zone.
 *
 * THE WINDOW IS THE SLOWEST ITEM. An order arrives when its last item arrives,
 * so both ends of the window take the maximum. Promising the fastest item's
 * window would make the estimate wrong for every mixed basket.
 *
 * Returns null when no product in the basket has a rule for this state, which
 * leaves the zone system entirely in charge.
 */
export async function resolveProductDelivery(
  productIds: readonly string[],
  state: string,
  fallbackZone: {
    feeKobo: number;
    minDays: number;
    maxDays: number;
  } | null,
): Promise<ResolvedProductDelivery | null> {
  if (productIds.length === 0) return null;

  const ids = [...new Set(productIds)];

  const rows = await query<RuleRow>(
    `SELECT ${RULE_COLUMNS}
       FROM product_delivery_options
      WHERE state = $2
        AND product_id = ANY($1::uuid[])`,
    [ids, state],
  );

  const byProduct = new Map(
    rows.map((row) => [row.product_id, toRule(row)]),
  );

  /*
   * Resolve every product independently.
   *
   * Override exists:
   *   product-specific delivery wins.
   *
   * No override:
   *   the product falls back to the state delivery zone.
   *
   * The application currently represents one order as one shipment,
   * therefore the aggregate is:
   *
   *   fee    = highest applicable fee
   *   window = slowest applicable window
   */
  const resolved = ids.map((productId) => {
    const override = byProduct.get(productId);

    if (override) {
      return {
        feeKobo: override.feeKobo,
        minMinutes: override.minMinutes,
        maxMinutes: override.maxMinutes,
      };
    }

    if (!fallbackZone) {
      return null;
    }

    return {
      feeKobo: fallbackZone.feeKobo,
      minMinutes: fallbackZone.minDays * 1440,
      maxMinutes: fallbackZone.maxDays * 1440,
    };
  });

  /*
   * If there is no delivery configuration at all, retain the existing
   * null/undetermined behaviour.
   */
  if (resolved.length === 0 || resolved.some((value) => value === null)) {
    return null;
  }

  return {
    feeKobo: Math.max(...resolved.map((rule) => rule!.feeKobo)),
    minMinutes: Math.max(...resolved.map((rule) => rule!.minMinutes)),
    maxMinutes: Math.max(...resolved.map((rule) => rule!.maxMinutes)),
    covered: rows.length,
  };
}

/**
 * Presents a per-product override as the `DeliveryZone` the calculator already
 * understands.
 *
 * This is the whole integration. `quote()` in src/lib/pricing.ts takes a
 * delivery rule and applies the fee, the free-above threshold and the window;
 * by handing it a rule built from `product_delivery_options` instead of from
 * `delivery_zones`, per-product delivery gets the existing, tested calculation
 * rather than a second copy of it.
 *
 * The covering zone's identity is kept when there is one. `orders` records
 * which zone an order was delivered under and the order page joins on it, so
 * throwing that away to signal "an override applied" would cost real
 * information; the fee and window are what the override is for. When no zone
 * covers the address at all, the returned id is a sentinel — the column has no
 * foreign key, by design, and the order's own `delivery_fee_kobo` is what the
 * receipt and the webhook are reconciled against.
 *
 * `freeAboveKobo` is inherited from the zone rather than invented. A per-state
 * fee says what the journey costs, not whether the merchant waives it, and
 * making up a threshold here would silently change the discount on every order
 * that used an override.
 */
export function overrideZone(
  zone: DeliveryZone | null,
  override: ResolvedProductDelivery,
  state: string,
): DeliveryZone {
  return {
    id: zone?.id ?? PRODUCT_DELIVERY_SENTINEL_ID,
    name: zone?.name ?? `${state} delivery`,
    states: zone?.states ?? [state],
    feeKobo: override.feeKobo,
    freeAboveKobo: zone?.freeAboveKobo ?? null,
    minDays: minutesToDays(override.minMinutes),
    maxDays: minutesToDays(override.maxMinutes),
    supportsPickup: zone?.supportsPickup ?? false,
  };
}

/**
 * A recognisable non-zone id, used when an override applies to an address no
 * zone covers. `orders.delivery_zone_id` has no foreign key and the order page
 * LEFT JOINs it, so this shows as "no zone" rather than breaking a read.
 */
export const PRODUCT_DELIVERY_SENTINEL_ID = '00000000-0000-0000-0000-0000000000de';

/* -------------------------------------------------------------- formatting -- */

/**
 * Minutes to whole days, rounded UP, never below one.
 *
 * `orders.estimated_delivery_from` and `_to` are DATE columns, so an order's
 * stored estimate cannot hold an hour-level window — a two-hour delivery is
 * "today" in a date column and there is no honest way to make it finer without
 * migrating two columns that 172 live orders and every receipt already use.
 *
 * Rounding up is the safe direction: it is better to say "by tomorrow" and
 * arrive this afternoon than the reverse. The precise window is not lost — it
 * is in `product_delivery_options` in minutes, and `formatDeliveryWindow`
 * renders it on the admin's delivery table.
 *
 * WHAT THE CUSTOMER SEES IS STILL WHOLE DAYS. Checkout prices the override
 * correctly — the fee is exact and the quote is the authoritative one — but the
 * estimate it shows comes through these two DATE columns, so a two-hour run
 * reads as "1 day" on the checkout summary and nothing on the product page
 * mentions the window at all. That is a gap, not a decision: closing it means
 * either rendering `formatDeliveryWindow` beside the delivery estimate on the
 * storefront, or migrating `estimated_delivery_from`/`_to` to timestamptz,
 * which 172 live orders and every receipt already read. It is recorded here
 * rather than half-done, because a promise shown to a customer is one the
 * business then has to keep.
 */
export function minutesToDays(minutes: number): number {
  return Math.max(1, Math.ceil(minutes / 1440));
}

/**
 * The human sentence for a window: "2–3 hours", "about 90 minutes", "1–2 days".
 *
 * Derived, never stored. The database holds the integers; this is the only
 * place that decides how to say them, so the product page, the checkout and the
 * admin table cannot drift into three different phrasings.
 */
/**
 * Puts a stored window back into the unit an admin would have typed it in.
 *
 * Every rule created through the admin UI is a whole number of hours or days,
 * because that is all `durationToMinutes` produces, so this round-trips exactly
 * for anything the application wrote. A value poked in by hand that is not a
 * multiple of an hour — 90 minutes, say — is shown rounded to the nearest hour,
 * and re-saving the row would store the rounded figure. That is a deliberate
 * trade: the alternative is a third unit in every dropdown to serve a case the
 * application cannot create.
 */
export function displayDuration(
  minMinutes: number,
  maxMinutes: number,
): { unit: 'hours' | 'days'; min: number; max: number } {
  const wholeDays = minMinutes % 1440 === 0 && maxMinutes % 1440 === 0 && maxMinutes >= 1440;
  const divisor = wholeDays ? 1440 : 60;
  return {
    unit: wholeDays ? 'days' : 'hours',
    min: Math.max(1, Math.round(minMinutes / divisor)),
    max: Math.max(1, Math.round(maxMinutes / divisor)),
  };
}

export function formatDeliveryWindow(minMinutes: number, maxMinutes: number): string {
  const unit = maxMinutes < 1440 ? 'hour' : 'day';
  const divisor = unit === 'hour' ? 60 : 1440;

  // Under two hours, minutes read better than a fraction of an hour.
  if (maxMinutes < 120) {
    return minMinutes === maxMinutes
      ? `about ${minMinutes} minutes`
      : `${minMinutes}–${maxMinutes} minutes`;
  }

  const low = Math.round((minMinutes / divisor) * 10) / 10;
  const high = Math.round((maxMinutes / divisor) * 10) / 10;
  const plural = (value: number) => (value === 1 ? unit : `${unit}s`);

  return low === high ? `about ${high} ${plural(high)}` : `${low}–${high} ${plural(high)}`;
}

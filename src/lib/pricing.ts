/**
 * Server-authoritative pricing.
 *
 * Nothing in this module accepts a price from the client. Callers resolve
 * products and variants from the database, pass them in here, and the result
 * is what gets written to the order and sent to Paystack. The checkout request
 * body carries product ids, quantities and a promotion code — never money.
 *
 * This is the single place order totals are computed, so the amount on the
 * order, the amount in the payment request, the amount on the receipt and the
 * amount checked against the webhook all come from one calculation.
 */

import {
  addKobo,
  assertKobo,
  multiplyKobo,
  percentageOfKobo,
  subtractKobo,
} from './money';

export interface PriceableLine {
  productId: string;
  variantId: string | null;
  categoryId: string;
  /** Resolved server-side from products.price_kobo / variants.price_kobo. */
  unitPriceKobo: number;
  /** Original price, when the item is on sale. Used for the "you saved" line. */
  compareAtKobo: number | null;
  quantity: number;
}

export interface QuotedLine extends PriceableLine {
  lineTotalKobo: number;
  /** Difference between compare-at and actual price, across the whole line. */
  itemDiscountKobo: number;
}

export type PromotionType = 'PERCENTAGE' | 'FIXED';

export interface PromotionRule {
  id: string;
  code: string;
  type: PromotionType;
  /** Percent (1-100) for PERCENTAGE, kobo for FIXED. */
  value: number;
  minOrderKobo: number;
  maxDiscountKobo: number | null;
  /** Empty arrays mean "applies to the whole order". */
  appliesToProductIds: string[];
  appliesToCategoryIds: string[];
  startsAt: Date;
  endsAt: Date | null;
  usageLimit: number | null;
  timesUsed: number;
  isActive: boolean;
}

export interface DeliveryRule {
  id: string;
  name: string;
  feeKobo: number;
  /** Order subtotal above which delivery is free. Null disables the threshold. */
  freeAboveKobo: number | null;
  minDays: number;
  maxDays: number;
}

export interface TaxRule {
  /** Percentage applied to (subtotal - discount). Zero disables tax entirely. */
  percent: number;
  label: string;
  /** When true the quoted prices already include tax; we only display it. */
  inclusive: boolean;
}

export type PromotionRejection =
  | 'NOT_FOUND'
  | 'INACTIVE'
  | 'NOT_STARTED'
  | 'EXPIRED'
  | 'USAGE_LIMIT_REACHED'
  | 'MINIMUM_NOT_MET'
  | 'NOT_APPLICABLE';

export interface Quote {
  lines: QuotedLine[];
  itemCount: number;
  subtotalKobo: number;
  itemDiscountKobo: number;
  promotionDiscountKobo: number;
  discountKobo: number;
  deliveryKobo: number;
  taxKobo: number;
  totalKobo: number;
  currency: 'NGN';
  appliedPromotion: { id: string; code: string } | null;
  promotionRejection: PromotionRejection | null;
  delivery: { id: string; name: string; minDays: number; maxDays: number } | null;
  tax: { label: string; percent: number; inclusive: boolean } | null;
}

export interface QuoteInput {
  lines: PriceableLine[];
  promotion?: PromotionRule | null;
  /** Set when a code was submitted but no matching promotion row was found. */
  promotionCodeSubmitted?: string | null;
  delivery?: DeliveryRule | null;
  tax?: TaxRule | null;
  now?: Date;
}

/**
 * Check whether a promotion may be applied to this basket.
 * Returns null when it applies, or the reason it does not.
 */
export function evaluatePromotion(
  promotion: PromotionRule,
  lines: PriceableLine[],
  eligibleSubtotalKobo: number,
  now: Date,
): PromotionRejection | null {
  if (!promotion.isActive) return 'INACTIVE';
  if (promotion.startsAt.getTime() > now.getTime()) return 'NOT_STARTED';
  if (promotion.endsAt && promotion.endsAt.getTime() <= now.getTime()) return 'EXPIRED';
  if (promotion.usageLimit !== null && promotion.timesUsed >= promotion.usageLimit) {
    return 'USAGE_LIMIT_REACHED';
  }
  if (eligibleSubtotalKobo <= 0) return 'NOT_APPLICABLE';
  // The minimum is measured against the whole basket, not just eligible items —
  // "spend ₦100,000 to get 10% off kitchen taps" is the usual intent.
  const basketSubtotal = lines.reduce(
    (sum, line) => sum + multiplyKobo(line.unitPriceKobo, line.quantity),
    0,
  );
  if (basketSubtotal < promotion.minOrderKobo) return 'MINIMUM_NOT_MET';
  return null;
}

/** Lines a promotion applies to. Empty scope arrays mean the whole basket. */
export function eligibleLines(promotion: PromotionRule, lines: PriceableLine[]): PriceableLine[] {
  const scoped =
    promotion.appliesToProductIds.length > 0 || promotion.appliesToCategoryIds.length > 0;
  if (!scoped) return lines;
  return lines.filter(
    (line) =>
      promotion.appliesToProductIds.includes(line.productId) ||
      promotion.appliesToCategoryIds.includes(line.categoryId),
  );
}

/**
 * Compute a complete quote. Pure and deterministic: the same inputs always
 * produce the same totals, which is what lets the checkout handler recompute
 * and compare rather than trusting anything the browser sent.
 */
export function quote(input: QuoteInput): Quote {
  const now = input.now ?? new Date();

  const lines: QuotedLine[] = input.lines.map((line) => {
    assertKobo(line.unitPriceKobo, 'unit price');
    if (!Number.isInteger(line.quantity) || line.quantity < 1) {
      throw new RangeError(`quantity must be a positive whole number, received ${line.quantity}`);
    }
    const lineTotalKobo = multiplyKobo(line.unitPriceKobo, line.quantity);
    const itemDiscountKobo =
      line.compareAtKobo && line.compareAtKobo > line.unitPriceKobo
        ? multiplyKobo(line.compareAtKobo - line.unitPriceKobo, line.quantity)
        : 0;
    return { ...line, lineTotalKobo, itemDiscountKobo };
  });

  const subtotalKobo = lines.length ? addKobo(...lines.map((l) => l.lineTotalKobo)) : 0;
  const itemDiscountKobo = lines.length ? addKobo(...lines.map((l) => l.itemDiscountKobo)) : 0;
  const itemCount = lines.reduce((sum, line) => sum + line.quantity, 0);

  let promotionDiscountKobo = 0;
  let appliedPromotion: Quote['appliedPromotion'] = null;
  let promotionRejection: PromotionRejection | null = null;

  if (input.promotion) {
    const scopedLines = eligibleLines(input.promotion, lines);
    const eligibleSubtotal = scopedLines.length
      ? addKobo(...scopedLines.map((l) => multiplyKobo(l.unitPriceKobo, l.quantity)))
      : 0;
    promotionRejection = evaluatePromotion(input.promotion, lines, eligibleSubtotal, now);

    if (!promotionRejection) {
      promotionDiscountKobo =
        input.promotion.type === 'PERCENTAGE'
          ? percentageOfKobo(eligibleSubtotal, input.promotion.value)
          : Math.min(input.promotion.value, eligibleSubtotal);

      if (input.promotion.maxDiscountKobo !== null) {
        promotionDiscountKobo = Math.min(promotionDiscountKobo, input.promotion.maxDiscountKobo);
      }
      // A discount can never exceed the basket.
      promotionDiscountKobo = Math.min(promotionDiscountKobo, subtotalKobo);
      appliedPromotion = { id: input.promotion.id, code: input.promotion.code };
    }
  } else if (input.promotionCodeSubmitted) {
    promotionRejection = 'NOT_FOUND';
  }

  const discountedSubtotal = subtractKobo(subtotalKobo, promotionDiscountKobo);

  let deliveryKobo = 0;
  let delivery: Quote['delivery'] = null;
  if (input.delivery) {
    const qualifiesForFree =
      input.delivery.freeAboveKobo !== null && discountedSubtotal >= input.delivery.freeAboveKobo;
    deliveryKobo = qualifiesForFree ? 0 : input.delivery.feeKobo;
    delivery = {
      id: input.delivery.id,
      name: input.delivery.name,
      minDays: input.delivery.minDays,
      maxDays: input.delivery.maxDays,
    };
  }

  let taxKobo = 0;
  let tax: Quote['tax'] = null;
  if (input.tax && input.tax.percent > 0) {
    tax = { label: input.tax.label, percent: input.tax.percent, inclusive: input.tax.inclusive };
    // Inclusive tax is already inside the listed price: show it, don't add it.
    taxKobo = input.tax.inclusive ? 0 : percentageOfKobo(discountedSubtotal, input.tax.percent);
  }

  const totalKobo = addKobo(discountedSubtotal, deliveryKobo, taxKobo);

  return {
    lines,
    itemCount,
    subtotalKobo,
    itemDiscountKobo,
    promotionDiscountKobo,
    discountKobo: promotionDiscountKobo,
    deliveryKobo,
    taxKobo,
    totalKobo,
    currency: 'NGN',
    appliedPromotion,
    promotionRejection,
    delivery,
    tax,
  };
}

/**
 * The tax figure to display when tax is inclusive — the portion of the
 * discounted subtotal that is already tax. Display only; never added.
 */
export function inclusiveTaxPortion(discountedSubtotalKobo: number, percent: number): number {
  assertKobo(discountedSubtotalKobo);
  if (percent <= 0) return 0;
  return Math.round(discountedSubtotalKobo - discountedSubtotalKobo / (1 + percent / 100));
}

export const PROMOTION_REJECTION_MESSAGES: Record<PromotionRejection, string> = {
  NOT_FOUND: 'That promo code was not recognised.',
  INACTIVE: 'That promo code is no longer active.',
  NOT_STARTED: 'That promo code is not active yet.',
  EXPIRED: 'That promo code has expired.',
  USAGE_LIMIT_REACHED: 'That promo code has reached its usage limit.',
  MINIMUM_NOT_MET: 'Your order does not meet the minimum for this promo code.',
  NOT_APPLICABLE: 'That promo code does not apply to the items in your basket.',
};

/**
 * The state the checkout page and its action both need: what is in the cart,
 * and what it costs to the state the customer has chosen.
 *
 * It exists so those two callers cannot disagree. The page renders a total on
 * first paint; the action re-renders it every time the delivery state or the
 * promo code changes; and the figure the customer finally commits to is
 * produced by `createOrder` from the same `quoteOrder` call. Three surfaces,
 * one calculation.
 *
 * Nothing here writes. The summary is a view — it is never sent back up when
 * the order is placed, because `createOrder` re-derives every figure from the
 * catalogue rather than accepting one.
 */

import { emptySummary, type CheckoutSummary } from '@/lib/checkout-state';

import { getCart, type CartView } from './cart';
import { quoteOrder } from './pricing';
import type { CartOwner } from './session';

/**
 * Why checkout cannot proceed.
 *
 * These are the same four conditions `createOrder` refuses on, and the cart
 * page already explains each one and offers the fix. So the checkout page
 * sends the customer back there rather than growing its own copy of that
 * wording — one explanation, in the place where the offending line is visible
 * and removable.
 *
 * `UNAVAILABLE` is the one that is not about the line's quantity or its pricing
 * model but about the product itself: the showroom disabled it while the cart
 * sat. It blocks for the same reason `createOrder` refuses on it — a line the
 * catalogue will not sell must not be dropped out from under a customer who is
 * about to pay.
 */
export type CheckoutBlock = 'EMPTY' | 'SOLD_OUT' | 'QUOTE_ONLY' | 'UNAVAILABLE';

export interface CheckoutContext {
  cart: CartView;
  summary: CheckoutSummary;
  blocked: CheckoutBlock | null;
}

export interface CheckoutQuoteInput {
  /** Empty until the customer has chosen one; the summary then omits delivery. */
  state: string | null;
  deliveryZoneId?: string | null;
  promoCode?: string | null;
  /** Null for a guest; the per-customer promotion limit needs it. */
  userId: string | null;
  now?: Date;
}

function blockFor(cart: CartView): CheckoutBlock | null {
  if (cart.lines.length === 0) return 'EMPTY';
  // Not in `cart.lines` at all — these have no price, so they are invisible to
  // every check below and were, until this was fixed, invisible to checkout too.
  if (cart.unavailable.length > 0) return 'UNAVAILABLE';
  if (cart.lines.some((line) => !line.available)) return 'SOLD_OUT';
  if (cart.lines.some((line) => line.requiresQuote)) return 'QUOTE_ONLY';
  return null;
}

/**
 * Price the cart for a chosen delivery state.
 *
 * Only lines that can actually be bought are priced. A line that ran out of
 * stock while the customer was filling in their address is excluded from the
 * total rather than silently included, because `createOrder` will refuse to
 * sell it — a summary that counted it would be quoting for goods the next
 * click cannot buy.
 */
export async function summariseCart(
  cart: CartView,
  input: CheckoutQuoteInput,
): Promise<CheckoutSummary> {
  const lines = cart.lines.filter((line) => line.available && !line.requiresQuote);
  if (lines.length === 0) return emptySummary(0, 0);

  const subtotal = lines.reduce((sum, line) => sum + line.lineTotalKobo, 0);
  const itemCount = lines.reduce((sum, line) => sum + line.quantity, 0);

  // No state, no zone, no delivery figure. Quoting against a default state
  // would show a Lagos fee to someone in Kano and change it under them at the
  // last step, so the summary stays honestly incomplete until it is asked.
  if (!input.state) return emptySummary(subtotal, itemCount);

  const quote = await quoteOrder({
    lines,
    state: input.state,
    deliveryZoneId: input.deliveryZoneId ?? null,
    promoCode: input.promoCode ?? null,
    userId: input.userId,
    ...(input.now ? { now: input.now } : {}),
  });

  return {
    itemCount: quote.itemCount,
    subtotalKobo: quote.subtotalKobo,
    discountKobo: quote.discountKobo,
    promotionDiscountKobo: quote.promotionDiscountKobo,
    deliveryKobo: quote.deliveryKobo,
    taxKobo: quote.taxKobo,
    taxLabel: quote.tax?.label ?? null,
    taxIncludedKobo: quote.taxIncludedKobo,
    totalKobo: quote.totalKobo,
    deliveryConfigured: quote.deliveryConfigured,
    deliveryZoneName: quote.deliveryZone?.name ?? null,
    deliveryFreeReason: quote.deliveryFreeReason,
    minDays: quote.deliveryZone?.minDays ?? null,
    maxDays: quote.deliveryZone?.maxDays ?? null,
    deliveryWindow: quote.deliveryWindow,
    appliedPromotionCode: quote.appliedPromotion?.code ?? null,
    promotionMessage: quote.promotionRejectionMessage,
  };
}

/** The cart and its priced summary in one read, for the page and the action. */
export async function checkoutContext(
  owner: CartOwner,
  input: CheckoutQuoteInput,
): Promise<CheckoutContext> {
  const cart = await getCart(owner);
  return { cart, summary: await summariseCart(cart, input), blocked: blockFor(cart) };
}

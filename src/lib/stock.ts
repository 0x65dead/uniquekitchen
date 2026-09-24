/**
 * How much of a line can actually be bought right now.
 *
 * The cart and order creation must agree on this to the unit. The cart caps a
 * line at the stock on hand and shows a line total computed from the capped
 * figure; an order that then charged the uncapped quantity would bill for goods
 * the customer was never shown. So the rule lives here, once, and both callers
 * use it rather than each keeping its own copy.
 *
 * This is a display and pricing decision, not a guarantee. Stock read here can
 * be gone by the time the order is written, which is why the authoritative
 * check is the `reserve_stock` function in the order transaction — it either
 * takes the units or reports that it could not, atomically. What follows makes
 * the customer's screen truthful; it does not make the sale safe.
 */

export interface StockPosition {
  trackInventory: boolean;
  allowBackorder: boolean;
  /** Units on hand less units already reserved by other open orders. */
  availableQuantity: number;
}

export interface ResolvedQuantity {
  /** The requested quantity, capped by stock where stock is tracked. */
  quantity: number;
  /** False when nothing is available. The line is still shown, but not sold. */
  available: boolean;
  /** Set when the request could not be met in full. Written for the customer. */
  notice: string | null;
  /** Ceiling for a quantity stepper, or null where stock is not tracked. */
  maxQuantity: number | null;
}

export function resolveQuantity(
  position: StockPosition,
  requested: number,
): ResolvedQuantity {
  // Backorder-friendly and untracked lines have no ceiling: the merchant has
  // said they can supply beyond what the shelf shows.
  const tracked = position.trackInventory && !position.allowBackorder;
  const maxQuantity = tracked ? position.availableQuantity : null;

  if (!tracked) {
    return { quantity: requested, available: true, notice: null, maxQuantity };
  }

  if (position.availableQuantity <= 0) {
    // The quantity is deliberately left at what was asked for rather than
    // dropped to zero. The row still says "2 × Lagos Oak Island" with a clear
    // out-of-stock notice, which reads as a thing to resolve; a row silently
    // rewritten to 0 reads as a bug.
    return { quantity: requested, available: false, notice: 'Out of stock', maxQuantity };
  }

  if (requested > position.availableQuantity) {
    return {
      quantity: position.availableQuantity,
      available: true,
      notice: `Only ${position.availableQuantity} left — quantity reduced`,
      maxQuantity,
    };
  }

  return { quantity: requested, available: true, notice: null, maxQuantity };
}

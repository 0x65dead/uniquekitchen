/**
 * The stock cap, which the cart and order creation both depend on.
 *
 * These cases exist because the two callers must agree to the unit: the cart
 * shows a quantity and a line total derived from it, and the order charges for
 * it. A change here that looked harmless in one caller would silently bill for
 * the other, so the boundaries are pinned rather than left to inspection.
 */

import { describe, expect, it } from 'vitest';

import { resolveQuantity } from '@/lib/stock';

const tracked = { trackInventory: true, allowBackorder: false };

describe('resolveQuantity', () => {
  it('grants the request when there is enough', () => {
    expect(resolveQuantity({ ...tracked, availableQuantity: 5 }, 3)).toEqual({
      quantity: 3,
      available: true,
      notice: null,
      maxQuantity: 5,
    });
  });

  it('grants exactly the last unit without a notice', () => {
    // An off-by-one here would either refuse a sale that is fine or warn about
    // a shortage that does not exist.
    expect(resolveQuantity({ ...tracked, availableQuantity: 3 }, 3)).toEqual({
      quantity: 3,
      available: true,
      notice: null,
      maxQuantity: 3,
    });
  });

  it('caps the request and says so', () => {
    expect(resolveQuantity({ ...tracked, availableQuantity: 2 }, 5)).toEqual({
      quantity: 2,
      available: true,
      notice: 'Only 2 left — quantity reduced',
      maxQuantity: 2,
    });
  });

  it('marks a sold-out line unavailable but keeps the requested quantity', () => {
    // The row still reads "2 × …" with an out-of-stock notice, which reads as
    // something to resolve. Rewriting it to 0 would read as a bug.
    expect(resolveQuantity({ ...tracked, availableQuantity: 0 }, 2)).toEqual({
      quantity: 2,
      available: false,
      notice: 'Out of stock',
      maxQuantity: 0,
    });
  });

  it('treats negative availability as sold out rather than as a cap', () => {
    const result = resolveQuantity({ ...tracked, availableQuantity: -1 }, 1);
    expect(result.available).toBe(false);
    expect(result.quantity).toBe(1);
  });

  it('imposes no ceiling when inventory is not tracked', () => {
    expect(resolveQuantity({ trackInventory: false, allowBackorder: false, availableQuantity: 0 }, 9)).toEqual({
      quantity: 9,
      available: true,
      notice: null,
      maxQuantity: null,
    });
  });

  it('imposes no ceiling when backorders are allowed', () => {
    // The merchant has said they can supply beyond the shelf, so a shortfall
    // is not the customer's problem to solve at the cart.
    expect(resolveQuantity({ trackInventory: true, allowBackorder: true, availableQuantity: 0 }, 4)).toEqual({
      quantity: 4,
      available: true,
      notice: null,
      maxQuantity: null,
    });
  });
});

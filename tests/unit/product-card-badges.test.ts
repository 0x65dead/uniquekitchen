import { describe, expect, it } from 'vitest';

import {
  getProductCardBadgeState,
  LOW_STOCK_THRESHOLD,
  SHOW_SOLD_COUNT,
  type ProductCardBadgeInput,
} from '@/lib/product-card-badges';

const now = Date.parse('2026-10-25T12:00:00.000Z');

const product: ProductCardBadgeInput = {
  priceKobo: 10_000,
  compareAtKobo: 12_000,
  discountPercent: 17,
  availableQuantity: LOW_STOCK_THRESHOLD,
  inStock: true,
  requiresQuote: false,
  isNewArrival: true,
  isBestseller: true,
  ratingCount: 1,
  dealEndsAt: '2026-10-25T12:01:00.000Z',
  soldCount: 60,
};

describe('getProductCardBadgeState', () => {
  it('shows only evidence-backed discount, stock, flag, rating and live-deal states', () => {
    expect(getProductCardBadgeState(product, now)).toEqual({
      discounted: true,
      showDiscountPercent: true,
      fewLeft: true,
      soldOut: false,
      newArrival: true,
      bestSeller: true,
      hasRating: true,
      liveDeal: true,
      showSoldCount: false,
    });
  });

  it('does not treat a non-higher compare-at price as a discount', () => {
    expect(
      getProductCardBadgeState({ ...product, compareAtKobo: product.priceKobo }, now).discounted,
    ).toBe(false);
    expect(
      getProductCardBadgeState({ ...product, compareAtKobo: product.priceKobo - 1 }, now)
        .showDiscountPercent,
    ).toBe(false);
  });

  it('does not show a discount percentage when the catalogue has none', () => {
    expect(
      getProductCardBadgeState({ ...product, discountPercent: null }, now).showDiscountPercent,
    ).toBe(false);
  });

  it('uses the current low-stock threshold and does not treat null as zero', () => {
    expect(getProductCardBadgeState({ ...product, availableQuantity: LOW_STOCK_THRESHOLD }, now).fewLeft)
      .toBe(true);
    expect(getProductCardBadgeState({ ...product, availableQuantity: LOW_STOCK_THRESHOLD + 1 }, now).fewLeft)
      .toBe(false);
    expect(getProductCardBadgeState({ ...product, availableQuantity: null }, now).fewLeft).toBe(false);
  });

  it('shows sold out for unavailable non-quote products, not quote-only products', () => {
    expect(getProductCardBadgeState({ ...product, inStock: false }, now).soldOut).toBe(true);
    expect(getProductCardBadgeState({ ...product, inStock: false, requiresQuote: true }, now).soldOut)
      .toBe(false);
  });

  it('uses the admin flags and only reports a rating when review count is positive', () => {
    const state = getProductCardBadgeState({
      ...product,
      isNewArrival: false,
      isBestseller: false,
      soldCount: 0,
      ratingCount: 0,
    }, now);
    expect(state.newArrival).toBe(false);
    expect(state.bestSeller).toBe(false);
    expect(state.hasRating).toBe(false);
  });

  it('shows a deal timer only while dealEndsAt is in the future', () => {
    expect(
      getProductCardBadgeState({ ...product, dealEndsAt: '2026-10-25T11:59:59.000Z' }, now).liveDeal,
    ).toBe(false);
    expect(getProductCardBadgeState({ ...product, dealEndsAt: null }, now).liveDeal).toBe(false);
    expect(getProductCardBadgeState({ ...product, dealEndsAt: 'not-a-date' }, now).liveDeal).toBe(false);
  });

  it('keeps the sold-count display disabled even for large counts', () => {
    expect(SHOW_SOLD_COUNT).toBe(false);
    expect(getProductCardBadgeState({ ...product, soldCount: 60 }, now).showSoldCount).toBe(false);
    expect(getProductCardBadgeState({ ...product, soldCount: 0 }, now).showSoldCount).toBe(false);
  });
});

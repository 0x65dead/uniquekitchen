import type { ProductSummary } from '@/server/catalogue';

/** Match the stock notice already used on product cards. */
export const LOW_STOCK_THRESHOLD = 5;

/** Hold social-proof counts off until the owner approves trustworthy order data. */
export const SHOW_SOLD_COUNT = false;

export type ProductCardBadgeInput = Pick<
  ProductSummary,
  | 'priceKobo'
  | 'compareAtKobo'
  | 'discountPercent'
  | 'availableQuantity'
  | 'inStock'
  | 'requiresQuote'
  | 'isNewArrival'
  | 'isBestseller'
  | 'ratingCount'
  | 'dealEndsAt'
  | 'soldCount'
>;

export interface ProductCardBadgeState {
  discounted: boolean;
  showDiscountPercent: boolean;
  fewLeft: boolean;
  soldOut: boolean;
  newArrival: boolean;
  /** Keep the existing positive-sold safeguard behind the admin's bestseller flag. */
  bestSeller: boolean;
  hasRating: boolean;
  liveDeal: boolean;
  showSoldCount: boolean;
}

/**
 * Pure presentation decisions for web listing cards.
 *
 * Pass the current time explicitly so expired deals are deterministic in tests.
 * This module never performs I/O and does not mutate the product.
 */
export function getProductCardBadgeState(
  product: ProductCardBadgeInput,
  now: number,
): ProductCardBadgeState {
  const discounted =
    product.compareAtKobo !== null && product.compareAtKobo > product.priceKobo;
  const soldOut = !product.inStock && !product.requiresQuote;
  const dealEndsAt = product.dealEndsAt === null ? Number.NaN : Date.parse(product.dealEndsAt);

  return {
    discounted,
    showDiscountPercent: discounted && product.discountPercent !== null && product.discountPercent > 0,
    fewLeft:
      !soldOut &&
      product.availableQuantity !== null &&
      product.availableQuantity > 0 &&
      product.availableQuantity <= LOW_STOCK_THRESHOLD,
    soldOut,
    newArrival: product.isNewArrival,
    bestSeller: product.isBestseller && product.soldCount > 0,
    hasRating: product.ratingCount > 0,
    liveDeal: Number.isFinite(dealEndsAt) && dealEndsAt > now,
    showSoldCount: SHOW_SOLD_COUNT && product.soldCount > 0,
  };
}

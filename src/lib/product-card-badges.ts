/** Match the stock notice already used on product cards. */
export const LOW_STOCK_THRESHOLD = 5;

/** Hold social-proof counts off until the owner approves trustworthy order data. */
export const SHOW_SOLD_COUNT = false;

/**
 * The product fields the badge decisions read, declared structurally.
 *
 * This module is in `src/lib` — the pure, client-safe layer — so it must
 * not import from `src/server` (enforced by no-restricted-imports), not
 * even for a type. The shape mirrors the same fields on
 * `ProductSummary` in `src/server/catalogue.ts`; a `ProductSummary` is
 * assignable to this interface field-for-field, so callers pass products
 * unchanged. If a field's type changes there, change it here too.
 */
export interface ProductCardBadgeInput {
  priceKobo: number;
  compareAtKobo: number | null;
  discountPercent: number | null;
  availableQuantity: number | null;
  inStock: boolean;
  requiresQuote: boolean;
  isNewArrival: boolean;
  isBestseller: boolean;
  ratingCount: number;
  dealEndsAt: string | null;
  soldCount: number;
}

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

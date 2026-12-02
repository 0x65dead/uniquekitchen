/**
 * Recently viewed products, remembered on the device.
 *
 * The store has no account-level browsing history, and inventing one would
 * mean sending every product view to the server. A short list in
 * `localStorage` gives a returning visitor their own trail — nothing leaves
 * the phone, nothing is tracked for anyone else, and a signed-out shopper
 * gets the same rail as a signed-in one.
 *
 * Only what a card needs is stored: enough to render a name, a price and a
 * picture without a database round trip. Prices can move after a view, so
 * the rail labels nothing about them beyond the figure itself — the product
 * page remains the price of record.
 */

export const RECENTLY_VIEWED_KEY = 'uk-recently-viewed-v1';

/** A rail longer than this is a history page, not a reminder. */
export const RECENTLY_VIEWED_LIMIT = 12;

export interface RecentProduct {
  id: string;
  slug: string;
  name: string;
  priceKobo: number;
  imageCid: string | null;
  categoryName: string;
}

function isRecentProduct(value: unknown): value is RecentProduct {
  if (value === null || typeof value !== 'object') return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.id === 'string' &&
    typeof entry.slug === 'string' &&
    typeof entry.name === 'string' &&
    typeof entry.priceKobo === 'number' &&
    (typeof entry.imageCid === 'string' || entry.imageCid === null) &&
    typeof entry.categoryName === 'string'
  );
}

/** Parse a stored list, dropping anything that is not shaped like a product. */
export function parseRecentlyViewed(raw: string | null): RecentProduct[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isRecentProduct).slice(0, RECENTLY_VIEWED_LIMIT);
  } catch {
    return [];
  }
}

/** Most recent first, the viewed product moved to the front, capped. */
export function pushRecentlyViewed(
  list: RecentProduct[],
  product: RecentProduct,
): RecentProduct[] {
  return [product, ...list.filter((entry) => entry.id !== product.id)].slice(
    0,
    RECENTLY_VIEWED_LIMIT,
  );
}

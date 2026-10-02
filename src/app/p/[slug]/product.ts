import { cache } from 'react';

import { getProductBySlug, type ProductDetail } from '@/server/catalogue';
import { readCatalogue } from '@/server/health';

/**
 * The product, read once per request.
 *
 * Its own module because three callers need it and one of them is a layout:
 * Next only permits a known set of exports from `layout.tsx`, so a loader
 * shared with the page cannot live there.
 *
 * `cache()` dedupes within a request, so the layout's existence check,
 * `generateMetadata` and the page body are one query between them — which is
 * what the page's own loader already did before the layout needed it too.
 */
export const loadProduct = cache(
  async (slug: string): Promise<ProductDetail | null> =>
    readCatalogue<ProductDetail | null>(null, () => getProductBySlug(slug)),
);

'use client';

import { useEffect } from 'react';

import {
  RECENTLY_VIEWED_KEY,
  parseRecentlyViewed,
  pushRecentlyViewed,
} from '@/lib/recently-viewed';

const KEY = 'uk-personalization-v1';

export function ProductViewTracker({
  productId,
  productName,
  category,
  categoryName,
  slug,
  priceKobo,
  imageCid,
}: {
  productId: string;
  productName: string;
  category: string;
  categoryName: string;
  slug: string;
  priceKobo: number;
  imageCid: string | null;
}) {
  useEffect(() => {
    try {
      window.localStorage.setItem(
        KEY,
        JSON.stringify({
          product: productId,
          productName,
          category,
          categoryName,
          seenAt: Date.now(),
        }),
      );
    } catch {
      // Personalization is optional and must never interfere with shopping.
    }

    // The recently-viewed trail: a short, on-device history the homepage
    // and product pages render back as a rail. Kept under its own key so
    // the single-product memory above — and everything that reads it —
    // behaves exactly as it did before the trail existed.
    try {
      const next = pushRecentlyViewed(
        parseRecentlyViewed(window.localStorage.getItem(RECENTLY_VIEWED_KEY)),
        {
          id: productId,
          slug,
          name: productName,
          priceKobo,
          imageCid,
          categoryName,
        },
      );
      window.localStorage.setItem(RECENTLY_VIEWED_KEY, JSON.stringify(next));
    } catch {
      // Same rule: the trail is a nicety, never a reason to break a page.
    }
  }, [productId, productName, category, categoryName, slug, priceKobo, imageCid]);

  return null;
}

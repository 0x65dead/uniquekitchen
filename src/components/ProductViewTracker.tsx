'use client';

import { useEffect } from 'react';

const KEY = 'uk-personalization-v1';

export function ProductViewTracker({
  productId,
  productName,
  category,
  categoryName,
}: {
  productId: string;
  productName: string;
  category: string;
  categoryName: string;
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
  }, [productId, productName, category, categoryName]);

  return null;
}

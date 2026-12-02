'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';

import type { ProductSummary } from '@/server/catalogue';
import { getProductCardBadgeState } from '@/lib/product-card-badges';
import { formatNaira } from '@/lib/money';
import { publicImageUrl } from '@/lib/media';

import { QuickAddToCart } from './QuickAddToCart';
import styles from './RecommendedGrid.module.css';

function RecommendedCard({ product }: { product: ProductSummary }) {
  // The clock is read once, when the card mounts, and kept in state: badge
  // state (only `liveDeal` depends on it) is then stable across re-renders
  // instead of being recomputed — and potentially flipping — on every one.
  const [now] = useState(() => Date.now());
  const badges = getProductCardBadgeState(product, now);
  const soldOut = badges.soldOut;
  const canQuickAdd = !soldOut && !product.requiresQuote && product.variantCount <= 1;
  const discounted = badges.discounted;
  const image = publicImageUrl(product.primaryImageCid);

  return (
    <article className={styles.card}>
      <div className={styles.media}>
        {/*
          The photograph is a link to the product, as it is in `ProductCard`
          and `LightningDeals`. This card was the one that did not do it, which
          made the two-line title the only way into the product and the only
          touch target on the card — 150x31px, and nothing at all happened when
          a thumb landed on the picture. `QuickAddToCart` stays a sibling of
          this link rather than a child of it, so the two targets do not nest.
        */}
        <Link
          className={styles.mediaLink}
          href={'/p/' + product.slug}
          aria-label={`View ${product.name}`}
        >
          {image ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element -- remote IPFS gateway already provides the optimized asset */}
              <img src={image} alt={product.primaryImageAlt ?? product.name} loading="lazy" decoding="async" />
            </>
          ) : (
            <div className={styles.placeholder} aria-hidden="true">{product.name.charAt(0).toUpperCase()}</div>
          )}
        </Link>
        {badges.showDiscountPercent ? <span className={styles.badge}>−{product.discountPercent}%</span> : null}
        {!soldOut && !product.requiresQuote && canQuickAdd ? (
          <QuickAddToCart productId={product.id} variantId={product.quickAddVariantId} />
        ) : null}
      </div>
      <div className={styles.body}>
        <Link href={'/p/' + product.slug} className={styles.name}>{product.name}</Link>
        {product.requiresQuote ? (
          <strong className={styles.price}>Request a quote</strong>
        ) : (
          <div className={styles.priceRow}>
            <strong className={styles.price}>{formatNaira(product.priceKobo)}</strong>
            {discounted ? <s className={styles.was}>{formatNaira(product.compareAtKobo!)}</s> : null}
          </div>
        )}
        <div className={styles.meta}>
          {badges.hasRating ? <span>★ {product.ratingAvg.toFixed(1)} ({product.ratingCount})</span> : null}
          {badges.showSoldCount ? <span>{product.soldCount.toLocaleString('en-NG')} sold</span> : null}
        </div>
      </div>
    </article>
  );
}

export function RecommendedGrid({
  initialProducts,
  initialPage,
  initialPageCount,
}: {
  initialProducts: ProductSummary[];
  initialPage: number;
  initialPageCount: number;
}) {
  const [products, setProducts] = useState(initialProducts);
  const [page, setPage] = useState(initialPage);
  const [pageCount, setPageCount] = useState(initialPageCount);
  const [loading, setLoading] = useState(false);
  const sentinel = useRef<HTMLDivElement | null>(null);

  const loadNext = useCallback(async () => {
    if (loading || page >= pageCount) return;
    setLoading(true);
    try {
      const response = await fetch('/api/recommendations?page=' + String(page + 1), { credentials: 'same-origin' });
      if (!response.ok) return;
      const next = (await response.json()) as { items: ProductSummary[]; page: number; pageCount: number };
      setProducts((current) => [
        ...current,
        ...next.items.filter((item) => !current.some((existing) => existing.id === item.id)),
      ]);
      setPage(next.page);
      setPageCount(next.pageCount);
    } finally {
      setLoading(false);
    }
  }, [loading, page, pageCount]);

  useEffect(() => {
    const node = sentinel.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) void loadNext();
      },
      { rootMargin: '500px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [loadNext]);

  return (
    <>
      <ul className={styles.grid} aria-label="Recommended products">
        {products.map((product) => <li key={product.id}><RecommendedCard product={product} /></li>)}
      </ul>
      <div ref={sentinel} className={styles.sentinel} aria-hidden="true" />
      {loading ? <p className={styles.status}>Loading more products…</p> : null}
    </>
  );
}

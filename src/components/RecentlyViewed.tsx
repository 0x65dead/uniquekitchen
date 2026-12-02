'use client';

/**
 * The "Recently viewed" rail.
 *
 * Reads the on-device trail written by `ProductViewTracker` and renders it
 * as a row of small, bouncy cards. Renders nothing when the trail is empty
 * (or holds only the product being looked at) — a heading over a blank
 * strip would be worse than the section not existing.
 *
 * The snapshot pattern mirrors `PersonalizationCue`: the parsed list is
 * cached so `useSyncExternalStore` sees a stable reference, and a `storage`
 * listener keeps another tab's browsing in step with this one.
 */

import { useSyncExternalStore } from 'react';
import Link from 'next/link';

import { formatNaira } from '@/lib/money';
import {
  RECENTLY_VIEWED_KEY,
  parseRecentlyViewed,
  type RecentProduct,
} from '@/lib/recently-viewed';

import { ProductImage } from './ProductImage';
import styles from './RecentlyViewed.module.css';

let cachedList: RecentProduct[] = [];
let listWasRead = false;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const listener of listeners) listener();
}

function readSnapshot(): RecentProduct[] {
  if (typeof window === 'undefined') return cachedList;
  if (!listWasRead) {
    listWasRead = true;
    try {
      cachedList = parseRecentlyViewed(window.localStorage.getItem(RECENTLY_VIEWED_KEY));
    } catch {
      cachedList = [];
    }
  }
  return cachedList;
}

function handleStorageChange(event: StorageEvent): void {
  if (event.key !== RECENTLY_VIEWED_KEY && event.key !== null) return;
  listWasRead = false;
  notifyListeners();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window !== 'undefined') window.addEventListener('storage', handleStorageChange);
  return () => {
    listeners.delete(listener);
    if (typeof window !== 'undefined' && listeners.size === 0) {
      window.removeEventListener('storage', handleStorageChange);
    }
  };
}

const EMPTY: RecentProduct[] = [];

export function RecentlyViewed({ excludeSlug }: { excludeSlug?: string }) {
  const viewed = useSyncExternalStore(subscribe, readSnapshot, () => EMPTY);
  const items = excludeSlug ? viewed.filter((entry) => entry.slug !== excludeSlug) : viewed;

  if (items.length === 0) return null;

  return (
    <section className={styles.section} aria-labelledby="recently-viewed-title">
      <div className={styles.head}>
        <h2 id="recently-viewed-title" className={styles.title}>
          Recently viewed
        </h2>
        <span className={styles.hint}>Your trail, saved on this device</span>
      </div>
      <ul className={styles.rail}>
        {items.map((product) => (
          <li key={product.id} className={styles.item}>
            <Link className={styles.card} href={`/p/${product.slug}`}>
              <span className={styles.media}>
                <ProductImage
                  cid={product.imageCid}
                  alt=""
                  seed={product.name || product.id}
                  sizes="10rem"
                />
              </span>
              <span className={styles.name}>{product.name}</span>
              <span className={styles.category}>{product.categoryName}</span>
              <span className={styles.price}>{formatNaira(product.priceKobo)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

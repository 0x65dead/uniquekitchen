'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

import type { ProductSummary } from '@/server/catalogue';
import { formatNaira } from '@/lib/money';
import { publicImageUrl } from '@/lib/media';
import { QuickAddToCart } from './QuickAddToCart';

import styles from './LightningDeals.module.css';

function remaining(end: string): string {
  const ms = Math.max(0, new Date(end).getTime() - Date.now());
  const total = Math.floor(ms / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return hours > 0
    ? [hours, minutes, seconds].map((v, i) => i === 0 ? String(v).padStart(2, '0') : String(v).padStart(2, '0')).join(':')
    : [minutes, seconds].map((v) => String(v).padStart(2, '0')).join(':');
}

export function LightningDeals({ products }: { products: ProductSummary[] }) {
  const [tick, setTick] = useState(Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const live = products.filter((product) => product.dealEndsAt && new Date(product.dealEndsAt).getTime() > tick);
  if (!live.length) return null;

  return (
    <section className={styles.section} aria-labelledby="lightning-title">
      <div className={styles.head}>
        <div>
          <p className="uk-eyebrow">Limited-time catalogue deals</p>
          <h2 id="lightning-title">Lightning deals</h2>
        </div>
        <span className={styles.timer}>Ends in live time</span>
      </div>
      <ul className={styles.rail}>
        {live.map((product) => (
          <li key={product.id} className={styles.card}>
            <Link href={'/p/' + product.slug} className={styles.media}>
              {product.primaryImageCid ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element -- remote IPFS gateway already provides the optimized asset */}
                  <img src={publicImageUrl(product.primaryImageCid) ?? ''} alt="" loading="lazy" decoding="async" />
                </>
              ) : <span aria-hidden="true">{product.name.charAt(0)}</span>}
              {product.discountPercent ? <b>−{product.discountPercent}%</b> : null}
            </Link>
            <div className={styles.body}>
              <p className={styles.countdown}>{remaining(product.dealEndsAt!)}</p>
              <Link href={'/p/' + product.slug} className={styles.name}>{product.name}</Link>
              <strong>{formatNaira(product.priceKobo)}</strong>
              {product.compareAtKobo ? <s>{formatNaira(product.compareAtKobo)}</s> : null}
              {!product.requiresQuote && product.variantCount <= 1 && product.inStock ? (
                <QuickAddToCart productId={product.id} variantId={product.quickAddVariantId} />
              ) : null}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

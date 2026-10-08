'use client';

import { useRef, useState } from 'react';

import { publicImageUrl } from '@/lib/media';
import type { ProductSummary } from '@/server/catalogue';

import styles from './SpatialShowcase.module.css';

export function SpatialShowcase({ product }: { product: ProductSummary }) {
  const ref = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(false);

  const image = publicImageUrl(product.primaryImageCid, {
    width: 1200,
    format: 'auto',
    fit: 'cover',
  });

  function move(clientX: number, clientY: number) {
    const node = ref.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width - 0.5) * 2;
    const y = ((clientY - rect.top) / rect.height - 0.5) * 2;
    node.style.setProperty('--sx', (x * 5).toFixed(2) + 'deg');
    node.style.setProperty('--sy', (y * -4).toFixed(2) + 'deg');
    node.style.setProperty('--mx', (50 + x * 22).toFixed(1) + '%');
    node.style.setProperty('--my', (50 + y * 18).toFixed(1) + '%');
  }

  function reset() {
    setActive(false);
    const node = ref.current;
    if (!node) return;
    node.style.setProperty('--sx', '0deg');
    node.style.setProperty('--sy', '0deg');
    node.style.setProperty('--mx', '50%');
    node.style.setProperty('--my', '35%');
  }

  return (
    <section className={styles.section} aria-label="Featured product showcase">
      <div className={styles.copy}>
        <p className={styles.eyebrow}>A closer look</p>
        <h2>See the piece before you open it.</h2>
        <p>
          Move across the showcase on desktop, or press and drag on a phone. The product stays
          grounded while the light shifts with you.
        </p>
      </div>

      <a
        className={styles.stageLink}
        href={`/p/${product.slug}`}
        aria-label={`View ${product.name}`}
      >
        <div
          ref={ref}
          className={styles.stage}
          data-active={active}
          onPointerEnter={(event) => {
            if (event.pointerType === 'mouse') setActive(true);
          }}
          onPointerMove={(event) => {
            if (event.pointerType === 'mouse') move(event.clientX, event.clientY);
          }}
          onPointerLeave={reset}
          onPointerDown={(event) => {
            setActive(true);
            move(event.clientX, event.clientY);
          }}
          onPointerUp={reset}
          onPointerCancel={reset}
        >
          <div className={styles.glow} />
          <div className={styles.arch} aria-hidden="true" />
          <div className={styles.product}>
            {image ? (
              /* eslint-disable-next-line @next/next/no-img-element -- Pinata gateway URL */
              <img src={image} alt="" loading="lazy" decoding="async" />
            ) : (
              <div className={styles.fallback} aria-hidden="true">
                {product.name.slice(0, 1)}
              </div>
            )}
          </div>

          <span className={styles.index}>01 <i /> 03</span>
          <span className={styles.pill}>Interactive showcase</span>
          <span className={styles.arrow} aria-hidden="true">↗</span>

          <div className={styles.caption}>
            <span>{product.categoryName}</span>
            <strong>{product.name}</strong>
          </div>
        </div>
      </a>
    </section>
  );
}

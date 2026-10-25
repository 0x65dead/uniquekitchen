import Link from 'next/link';

import type { ProductSummary } from '@/server/catalogue';

import { ProductCard } from './ProductCard';
import { getWishlistMembership } from '@/server/wishlist';
import styles from './ProductGrid.module.css';

export async function ProductGrid({
  title,
  products,
  href,
  hrefLabel = 'View all',
  priorityCount = 4,
}: {
  title: string;
  products: ProductSummary[];
  href?: string;
  hrefLabel?: string;
  priorityCount?: number;
}) {
  if (!products.length) return null;
  const wishlist = await getWishlistMembership();
  const headingId = 'product-grid-' + title.toLowerCase().replace(/[^a-z0-9]+/g, '-');

  return (
    <section className={styles.section} aria-labelledby={headingId}>
      <div className={styles.head}>
        <div>
          <p className="uk-eyebrow">Shop the collection</p>
          <h2 id={headingId}>{title}</h2>
        </div>
        {href ? (
          <Link className={styles.more} href={href}>
            {hrefLabel} <span aria-hidden="true">→</span>
          </Link>
        ) : null}
      </div>
      <ul className={styles.grid}>
        {products.map((product, index) => (
          <li key={product.id}>
            <ProductCard
              product={product}
              priority={index < priorityCount}
              sizes="(min-width: 80rem) 16vw, (min-width: 64rem) 20vw, (min-width: 48rem) 30vw, 45vw"
              wishlist={{ signedIn: wishlist.signedIn, isSaved: wishlist.productIds.has(product.id) }}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

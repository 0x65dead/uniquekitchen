import Link from 'next/link';

import type { ProductSummary } from '@/server/catalogue';

import { ChevronRightIcon } from './icons';
import { ProductCard } from './ProductCard';
import styles from './ProductRail.module.css';

/**
 * A curated row of products.
 *
 * Scrolls horizontally with snap points on a phone and becomes a grid from
 * tablet up. Renders nothing at all when the set is empty — a heading over a
 * blank strip is worse than the section simply not being there.
 */
export function ProductRail({
  title,
  description,
  products,
  href,
  hrefLabel = 'See all',
  priority = false,
}: {
  title: string;
  description?: string;
  products: ProductSummary[];
  href?: string;
  hrefLabel?: string;
  priority?: boolean;
}) {
  if (products.length === 0) return null;

  return (
    <section className={styles.section}>
      <div className={styles.head}>
        <div>
          <h2 className={styles.title}>{title}</h2>
          {description ? <p className={styles.description}>{description}</p> : null}
        </div>
        {href ? (
          <Link className={styles.more} href={href}>
            {hrefLabel}
            <ChevronRightIcon size={16} />
          </Link>
        ) : null}
      </div>

      <ul className={styles.rail}>
        {products.map((product, index) => (
          <li key={product.id}>
            <ProductCard
              product={product}
              priority={priority && index < 2}
              sizes="(min-width: 64rem) 20rem, (min-width: 40rem) 30vw, 60vw"
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

import Link from 'next/link';

import type { ProductSummary } from '@/server/catalogue';

import { Price } from './Price';
import { ProductImage } from './ProductImage';
import styles from './ProductCard.module.css';

/**
 * A product in a grid or a rail.
 *
 * The whole card is one link. The stretched-link technique — a pseudo-element
 * over the card from the anchor inside it — keeps the tap target at card size
 * while the accessible name stays just the product name, rather than the image,
 * price and every badge read out as one run-on link label.
 */
export function ProductCard({
  product,
  priority = false,
  sizes,
}: {
  product: ProductSummary;
  priority?: boolean;
  sizes?: string;
}) {
  const soldOut = !product.inStock && !product.requiresQuote;

  return (
    <article className={styles.card} data-testid="product-card">
      <div className={styles.media}>
        <ProductImage
          cid={product.primaryImageCid}
          alt={product.primaryImageAlt ?? product.name}
          seed={product.name || product.id}
          priority={priority}
          {...(sizes ? { sizes } : {})}
        />
        <div className={styles.flags}>
          {product.isNewArrival ? <span data-tone="new">New</span> : null}
          {/* `is_bestseller` is a flag the showroom sets by hand, not a sales
              figure — there is no paid-order history behind it. "Bestseller"
              would assert sales the data cannot support, so the badge says
              what the flag actually means. See DECISIONS D9. */}
          {product.isBestseller ? <span data-tone="best">Showroom pick</span> : null}
          {soldOut ? <span data-tone="out">Sold out</span> : null}
        </div>
      </div>

      <div className={styles.body}>
        <p className={styles.category}>{product.categoryName}</p>
        <h3 className={styles.name}>
          <Link className={styles.link} href={`/p/${product.slug}`}>
            {product.name}
          </Link>
        </h3>

        {product.requiresQuote ? (
          <p className={styles.quote}>Made to measure — request a quote</p>
        ) : (
          <Price
            kobo={product.priceKobo}
            compareAtKobo={product.compareAtKobo}
            discountPercent={product.discountPercent}
            size="sm"
          />
        )}

        {product.ratingCount > 0 ? (
          <p className={styles.rating}>
            <span aria-hidden="true">★</span> {product.ratingAvg.toFixed(1)}
            <span className={styles.ratingCount}>
              ({product.ratingCount}
              <span className="uk-visually-hidden"> reviews</span>)
            </span>
          </p>
        ) : null}
      </div>
    </article>
  );
}

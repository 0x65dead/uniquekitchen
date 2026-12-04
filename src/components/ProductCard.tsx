import Link from 'next/link';

import { getProductCardBadgeState } from '@/lib/product-card-badges';
import { WishlistToggle } from './WishlistToggle';
import type { ProductSummary } from '@/server/catalogue';

import { Price } from './Price';
import { ProductImage } from './ProductImage';
import { QuickAddToCart } from './QuickAddToCart';
import styles from './ProductCard.module.css';

function formatSoldCount(count: number): string {
  if (count < 1) return '';
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(count >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}m sold`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(count >= 10_000 ? 0 : 1).replace(/\.0$/, '')}k sold`;
  return `${count} sold`;
}

function hasTag(product: ProductSummary, value: string): boolean {
  return product.tags.some((tag) => tag.trim().toLowerCase() === value);
}

/**
 * Badge state for one card, evaluated against the clock at render time.
 *
 * Kept outside the component body (the same shape the order page uses for
 * its payment-window check) so the impure clock read is a named, testable
 * step rather than an inline call during render. The read still happens
 * exactly once per card render, at the same moment as before.
 */
function badgeStateFor(product: ProductSummary) {
  return getProductCardBadgeState(product, Date.now());
}

export function ProductCard({
  product,
  priority = false,
  sizes,
  wishlist,
}: {
  product: ProductSummary;
  priority?: boolean;
  sizes?: string;
  wishlist?: { signedIn: boolean; isSaved: boolean };
}) {
  const badges = badgeStateFor(product);
  const soldOut = badges.soldOut;
  const sold = badges.showSoldCount ? formatSoldCount(product.soldCount) : '';
  const canQuickAdd = !soldOut && !product.requiresQuote && product.variantCount <= 1;
  const showFreeDelivery = hasTag(product, 'free-delivery');
  const showLowestPrice = hasTag(product, 'lowest-price');

  return (
    <article className={`${styles.card}${soldOut ? ` ${styles.soldOut}` : ''}`} data-testid="product-card">
      <div className={styles.media}>
        <Link
          className={styles.mediaLink}
          href={`/p/${product.slug}`}
          data-testid="product-media-link"
          aria-label={`View ${product.name}`}
        >
          <ProductImage
            cid={product.primaryImageCid}
            alt={product.primaryImageAlt ?? product.name}
            seed={product.name || product.id}
            priority={priority}
            {...(sizes ? { sizes } : {})}
          />
        </Link>
        {wishlist ? (
          <WishlistToggle
            productId={product.id}
            productName={product.name}
            productHref={'/p/' + product.slug}
            signedIn={wishlist.signedIn}
            initiallySaved={wishlist.isSaved}
          />
        ) : null}
        <div className={styles.flags}>
          {badges.newArrival ? <span data-tone="new">New</span> : null}
          {showFreeDelivery ? <span data-tone="delivery">Free delivery</span> : null}
          {showLowestPrice ? <span data-tone="price">Lowest price</span> : null}
          {badges.fewLeft ? <span data-tone="stock">Few left</span> : null}
          {badges.bestSeller ? (
            <span data-tone="best">Showroom pick</span>
          ) : null}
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

        {/*
          The buy row, as in the Shop flow video: the price and the action
          side by side at the bottom of the card body — a labelled yellow
          "Add to cart" pill for a one-tap add, a "Choose options" pill to
          the product page when a choice is required — instead of a "+"
          overlaying the photograph, where it competed with the wishlist
          toggle and the flags. Sold-out and quote-only cards get no action,
          exactly as before.
        */}
        <div className={styles.buyRow}>
          {product.requiresQuote ? (
            <p className={styles.quote}>Made to measure — request a quote</p>
          ) : (
            <Price
              kobo={product.priceKobo}
              compareAtKobo={badges.discounted ? product.compareAtKobo : null}
              discountPercent={badges.discounted ? product.discountPercent : null}
              size="sm"
            />
          )}

          {!soldOut && !product.requiresQuote ? (
            canQuickAdd ? (
              <QuickAddToCart
                productId={product.id}
                variantId={product.quickAddVariantId}
                pill
              />
            ) : (
              <Link
                className={styles.quickOptions}
                href={`/p/${product.slug}`}
                aria-label={`Choose options for ${product.name}`}
                title="Choose options"
              >
                Choose options
              </Link>
            )
          ) : null}
        </div>

        <div className={styles.meta}>
          {badges.hasRating ? (
            <span className={styles.rating}>
              <span aria-hidden="true">★</span> {product.ratingAvg.toFixed(1)}
              <span className={styles.ratingCount}>
                ({product.ratingCount})
              </span>
            </span>
          ) : null}
          {sold ? <span className={styles.sold}>{sold}</span> : null}
        </div>
      </div>
    </article>
  );
}

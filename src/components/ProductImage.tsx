/* eslint-disable @next/next/no-img-element --
 * Product imagery is resized by the IPFS gateway, which `publicImageSrcSet`
 * already drives with a width ladder. Routing it through next/image would proxy
 * every byte back through our own server to repeat work the gateway has done,
 * adding latency and egress cost for no gain. The two things next/image is
 * really buying — a srcSet and reserved space — are both provided here.
 */

import {
  CARD_IMAGE_WIDTHS,
  IMAGE_WIDTHS,
  placeholderTint,
  publicImageSrcSet,
  publicImageUrl,
} from '@/lib/media';

import styles from './ProductImage.module.css';

interface ProductImageProps {
  cid: string | null;
  alt: string;
  /** Seeds the placeholder tint and its initial. Use the product name or id. */
  seed: string;
  /** `sizes` for the responsive ladder. Defaults to a card in a grid. */
  sizes?: string;
  ratio?: 'square' | 'portrait' | 'landscape';
  priority?: boolean;
  /**
   * `full` serves the gallery ladder. The default is the card ladder, which
   * stops at 800px — a thumbnail has no use for more and the upper rungs only
   * exist to be picked by accident.
   */
  scale?: 'card' | 'full';
}

/**
 * A product image, or an honest placeholder.
 *
 * There are two reasons a product has no picture: the merchant has not uploaded
 * one, or the media gateway is not configured. Both land here, and both get a
 * tinted panel carrying the product's initial rather than a broken-image icon
 * or a grey void.
 */
export function ProductImage({
  cid,
  alt,
  seed,
  sizes = '(min-width: 64rem) 22rem, (min-width: 40rem) 33vw, 45vw',
  ratio = 'square',
  priority = false,
  scale = 'card',
}: ProductImageProps) {
  const widths = scale === 'full' ? IMAGE_WIDTHS : CARD_IMAGE_WIDTHS;
  // The `src` fallback matches the top of the ladder in use, so a browser that
  // ignores `srcSet` is not handed a larger file than the ladder would pick.
  const src = publicImageUrl(cid, { width: widths[widths.length - 1], fit: 'cover' });
  const srcSet = publicImageSrcSet(cid, widths);

  if (!src) {
    const initial = seed.trim().charAt(0).toUpperCase() || '·';
    return (
      <div
        className={styles.frame}
        data-ratio={ratio}
        data-placeholder="true"
        style={{ background: placeholderTint(seed) }}
        role="img"
        aria-label={alt}
      >
        <span className={styles.initial} aria-hidden="true">
          {initial}
        </span>
      </div>
    );
  }

  return (
    <div className={styles.frame} data-ratio={ratio}>
      <img
        className={styles.image}
        src={src}
        srcSet={srcSet ?? undefined}
        sizes={srcSet ? sizes : undefined}
        alt={alt}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        decoding="async"
      />
    </div>
  );
}

import { ProductImage } from './ProductImage';
import { publicMediaUrl } from '@/lib/media';
import type { ProductImage as ProductImageRecord } from '@/server/catalogue';

import styles from './ProductGallery.module.css';

interface ProductGalleryProps {
  images: ProductImageRecord[];
  productName: string;
  /** Used when the product has no gallery rows at all. */
  fallbackCid: string | null;
}

/**
 * The product gallery, built with no JavaScript at all.
 *
 * The images are a scroll-snapping strip and the thumbnails are ordinary
 * in-page anchors. Following an anchor scrolls its nearest scrollable
 * ancestor, which is the strip — so the thumbnails work on first paint, keep
 * working with scripting disabled, and the strip can still be swiped directly.
 * A carousel with a JavaScript index would do the same job, later and worse.
 */
export function ProductGallery({ images, productName, fallbackCid }: ProductGalleryProps) {
  const slides = images.length
    ? images
    : [
        {
          mediaId: 'primary',
          cid: fallbackCid,
          mimeType: 'image/jpeg',
          altText: null,
          position: 0,
          width: null,
          height: null,
        },
      ];

  return (
    <div className={styles.gallery}>
      <div className={styles.strip} tabIndex={0} role="group" aria-label={`${productName} media`}>
        {slides.map((image, index) => (
          <figure
            key={image.mediaId}
            id={`product-image-${index + 1}`}
            className={styles.slide}
            aria-label={`${image.mimeType.startsWith('video/') ? 'Video' : 'Image'} ${index + 1} of ${slides.length}`}
          >
            {image.mimeType.startsWith('video/') ? (() => {
              const videoUrl = publicMediaUrl(image.cid);
              return (
                <video
                  className={styles.video}
                  controls
                  playsInline
                  preload={index === 0 ? 'metadata' : 'none'}
                  aria-label={image.altText ?? `${productName} — video ${index + 1}`}
                >
                  {videoUrl ? (
                    <>
                      <source src={videoUrl} type={image.mimeType} />
                      <p className={styles.videoFallback}>
                        This video could not be played here.{' '}
                        <a href={videoUrl}>Open the video</a>.
                      </p>
                    </>
                  ) : (
                    <p className={styles.videoFallback}>
                      Video is temporarily unavailable because media storage is not configured.
                    </p>
                  )}
                </video>
              );
            })() : (
              <ProductImage
                cid={image.cid}
                alt={image.altText ?? `${productName} — view ${index + 1}`}
                seed={productName}
                ratio="square"
                sizes="(min-width: 64rem) 34rem, (min-width: 48rem) 50vw, 100vw"
                priority={index === 0}
                scale="full"
              />
            )}
          </figure>
        ))}
      </div>

      {slides.length > 1 ? (
        <nav className={styles.thumbs} aria-label="Choose product media">
          <ul>
            {slides.map((image, index) => (
              <li key={image.mediaId}>
                <a className={styles.thumb} href={`#product-image-${index + 1}`}>
                  {image.mimeType.startsWith('video/') ? (
                    <span className={styles.videoThumb} aria-hidden="true">▶</span>
                  ) : (
                    <ProductImage
                      cid={image.cid}
                      alt={`View image ${index + 1}`}
                      seed={productName}
                      ratio="square"
                      sizes="72px"
                    />
                  )}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
    </div>
  );
}

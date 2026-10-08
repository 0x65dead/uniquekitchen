import Link from 'next/link';

import { CategoryIllustration } from '@/components/CategoryIllustration';
import { placeholderTint, publicImageUrl } from '@/lib/media';

import styles from './CategoryTile.module.css';

/**
 * A department tile for the home page grid.
 *
 * Takes a CID when the merchant has uploaded category art and a tint when they
 * have not, so the grid is complete and deliberate from the first day of
 * trading rather than waiting on a photo shoot.
 */
export function CategoryTile({
  name,
  slug,
  blurb,
  imageCid = null,
  size = 'sm',
}: {
  name: string;
  slug: string;
  blurb?: string | null;
  imageCid?: string | null;
  size?: 'sm' | 'lg';
}) {
  const image = publicImageUrl(imageCid, { width: 640, format: 'auto', fit: 'cover' });

  return (
    <Link
      className={styles.tile}
      data-size={size}
      href={`/c/${slug}`}
      style={image ? undefined : { background: placeholderTint(slug) }}
    >
      {!image ? <CategoryIllustration slug={slug} /> : null}\n      {image ? (
        /* eslint-disable-next-line @next/next/no-img-element -- gateway-resized; see ProductImage */
        <img className={styles.image} src={image} alt="" loading="lazy" decoding="async" />
      ) : null}
      <span className={styles.body}>
        <span className={styles.name}>{name}</span>
        {blurb ? <span className={styles.blurb}>{blurb}</span> : null}
      </span>
    </Link>
  );
}

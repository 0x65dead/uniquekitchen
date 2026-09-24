import { formatNaira } from '@/lib/money';

import styles from './Price.module.css';

interface PriceProps {
  kobo: number;
  compareAtKobo?: number | null;
  /** Percentage off, when the catalogue has already computed it. */
  discountPercent?: number | null;
  size?: 'sm' | 'md' | 'lg';
}

/**
 * A price, with its pre-sale price when there is one.
 *
 * The struck-through figure is marked up as `<s>` and given a visually hidden
 * label, because "₦60,000 ₦45,000" read aloud in sequence is actively
 * misleading to anyone using a screen reader.
 */
export function Price({ kobo, compareAtKobo, discountPercent, size = 'md' }: PriceProps) {
  const discounted = compareAtKobo !== null && compareAtKobo !== undefined && compareAtKobo > kobo;

  return (
    <p className={styles.price} data-size={size}>
      <span className={styles.current}>{formatNaira(kobo)}</span>
      {discounted ? (
        <>
          <s className={styles.was}>
            <span className="uk-visually-hidden">Was </span>
            {formatNaira(compareAtKobo)}
          </s>
          {discountPercent ? (
            <span className={styles.off}>−{Math.round(discountPercent)}%</span>
          ) : null}
        </>
      ) : null}
    </p>
  );
}

/**
 * Loading shapes.
 *
 * Skeletons rather than spinners, for the reason globals.css already gives: on
 * a slow connection a spinner communicates nothing, while a skeleton holds the
 * layout so the page does not jump when the content lands. These are the
 * shapes, built from the `.uk-skeleton` primitive that already exists.
 *
 * Each one mirrors the real component's box model closely enough that the swap
 * is invisible in the CLS number — which is the whole test of whether a
 * skeleton is honest. A skeleton that is the wrong height is worse than none:
 * it promises a layout and then moves it.
 *
 * Server components on purpose. A loading state that had to hydrate before it
 * could be seen would arrive after the thing it is standing in for.
 */

import styles from './Skeleton.module.css';

/** One line of text. `w` is a percentage of the container. */
export function SkeletonLine({ w = 100, h = '1em' }: { w?: number; h?: string }) {
  return <span className={`uk-skeleton ${styles.line}`} style={{ width: `${w}%`, height: h }} />;
}

export function SkeletonCard() {
  return (
    <article className={styles.card} aria-hidden="true">
      <span className={`uk-skeleton ${styles.thumb}`} />
      <span className={styles.lines}>
        <SkeletonLine w={45} h="0.7em" />
        <SkeletonLine w={90} />
        <SkeletonLine w={35} h="1.1em" />
      </span>
    </article>
  );
}

/**
 * A grid of cards. Twelve by default — the same page size the shop uses, so the
 * skeleton is the length of the thing that replaces it rather than a guess that
 * leaves the footer jumping up the screen.
 */
export function SkeletonGrid({ count = 12 }: { count?: number }) {
  return (
    <div className={styles.grid} aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <SkeletonCard key={index} />
      ))}
    </div>
  );
}

/**
 * A horizontal row of cards, shaped like `ProductRail`.
 *
 * Three by default, which is `MIN_RAIL_ITEMS` — the fewest a rail is ever
 * rendered with, so the skeleton can never promise more content than the page
 * is allowed to show.
 */
export function SkeletonRail({ count = 3 }: { count?: number }) {
  return (
    <div className={styles.rail} aria-hidden="true">
      <SkeletonLine w={38} h="1.6em" />
      <div className={styles.railCards}>
        {Array.from({ length: count }, (_, index) => (
          <SkeletonCard key={index} />
        ))}
      </div>
    </div>
  );
}

/**
 * The announcement that goes with any of the above.
 *
 * The shapes are `aria-hidden`, because a screen reader reading out twelve
 * empty cards is worse than silence. This is what it hears instead.
 */
export function SkeletonStatus({ label = 'Loading' }: { label?: string }) {
  return (
    <p className="uk-visually-hidden" role="status" aria-live="polite">
      {label}
    </p>
  );
}

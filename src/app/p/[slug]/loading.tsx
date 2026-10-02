import { SkeletonLine, SkeletonStatus } from '@/components/Skeleton';

import styles from './page.module.css';

/**
 * The product page's own two-column layout, empty.
 *
 * The square gallery block is the important part: it is the tallest thing on
 * the page and the element the browser measures LCP against, so a skeleton that
 * reserves the wrong height moves the buy box the moment the photo lands.
 */
export default function ProductLoading() {
  return (
    <div className={`uk-container ${styles.page}`}>
      <SkeletonStatus label="Loading product" />
      <div className={styles.breadcrumbRow}>
        <SkeletonLine w={55} h="0.9rem" />
      </div>

      <div className={styles.layout}>
        <span
          className="uk-skeleton"
          aria-hidden="true"
          style={{ display: 'block', width: '100%', aspectRatio: 1, borderRadius: 'var(--uk-radius-lg)' }}
        />

        <div className={styles.buyBox} aria-hidden="true">
          <SkeletonLine w={30} h="0.8rem" />
          <SkeletonLine w={85} h="2rem" />
          <SkeletonLine w={40} h="1.6rem" />
          <SkeletonLine w={55} />
          <SkeletonLine w={100} h="3rem" />
          <SkeletonLine w={95} />
          <SkeletonLine w={90} />
        </div>
      </div>
    </div>
  );
}

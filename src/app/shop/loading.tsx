import { SkeletonGrid, SkeletonLine, SkeletonStatus } from '@/components/Skeleton';

import styles from '@/styles/browse.module.css';

/**
 * Shown the instant a navigation to the shop starts, before the server has
 * answered. The container and the heading block are the real ones, so the only
 * thing that changes when the data lands is the grid filling in.
 */
export default function ShopLoading() {
  return (
    <div className={`uk-container ${styles.page}`}>
      <SkeletonStatus label="Loading products" />
      <header className={styles.header}>
        <SkeletonLine w={40} h="2rem" />
        <SkeletonLine w={70} h="1rem" />
      </header>
      <SkeletonGrid />
    </div>
  );
}

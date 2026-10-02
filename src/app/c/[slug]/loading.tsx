import { SkeletonGrid, SkeletonLine, SkeletonStatus } from '@/components/Skeleton';

import styles from '@/styles/browse.module.css';

/** The category page shares the browse layout, so it shares its shape. */
export default function CategoryLoading() {
  return (
    <div className={`uk-container ${styles.page}`}>
      <SkeletonStatus label="Loading category" />
      <header className={styles.header}>
        <SkeletonLine w={30} h="0.9rem" />
        <SkeletonLine w={50} h="2rem" />
      </header>
      <SkeletonGrid />
    </div>
  );
}

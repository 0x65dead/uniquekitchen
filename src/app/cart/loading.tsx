import { SkeletonLine, SkeletonStatus } from '@/components/Skeleton';

/**
 * Three line-items' worth of shape. The cart is usually short, and a skeleton
 * longer than the real thing would push the page down and then pull it back.
 */
export default function CartLoading() {
  return (
    <div className="uk-container">
      <SkeletonStatus label="Loading your cart" />
      <div style={{ paddingBlock: 'var(--uk-space-8)', display: 'grid', gap: 'var(--uk-space-6)' }}>
        <SkeletonLine w={35} h="2rem" />
        {[0, 1, 2].map((row) => (
          <div key={row} style={{ display: 'flex', gap: 'var(--uk-space-4)' }}>
            <span
              className="uk-skeleton"
              style={{ width: '5rem', aspectRatio: 1, borderRadius: 'var(--uk-radius-md)', flex: 'none' }}
            />
            <span style={{ display: 'grid', gap: 'var(--uk-space-2)', flex: '1 1 auto' }}>
              <SkeletonLine w={80} />
              <SkeletonLine w={30} />
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

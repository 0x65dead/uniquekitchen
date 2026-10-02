import { SkeletonLine, SkeletonStatus } from '@/components/Skeleton';

export default function AccountLoading() {
  return (
    <div className="uk-container uk-container--wide">
      <SkeletonStatus label="Loading your account" />
      <div style={{ paddingBlock: 'var(--uk-space-8)', display: 'grid', gap: 'var(--uk-space-5)' }}>
        <SkeletonLine w={45} h="2rem" />
        <SkeletonLine w={60} />
        <SkeletonLine w={100} h="8rem" />
      </div>
    </div>
  );
}

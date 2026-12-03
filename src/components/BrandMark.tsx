/**
 * The Unique Kitchen logo.
 *
 * The logo from the owner's brand video, adopted 2026-12-03: the
 * "Unique Kitchen" wordmark (green "Unique", gold "Kitchen") with the
 * chef-hat shopping cart. The artwork is a cut-out of the video's final
 * frame with the linen background removed, carried as a WebP inside
 * `public/brand/logo.svg` so it stays a single text asset in the repo.
 * This component is the one place that references it.
 */
export function BrandMark({ height = 40 }: { height?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- brand asset, fixed height
    <img
      src="/brand/logo.svg"
      alt="Unique Kitchen"
      style={{ height, width: 'auto', display: 'block' }}
    />
  );
}

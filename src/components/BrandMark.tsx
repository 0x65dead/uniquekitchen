/**
 * The Unique Kitchen mark.
 *
 * An arch with a centre stile and a brass pull — a cabinet door reduced to
 * three strokes. It reads at 20px in a header and at 200px on a receipt, needs
 * no font, and carries no photographic asset, which matters when the media
 * gateway is not configured yet.
 */

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M5 29V13.5a11 11 0 0 1 22 0V29"
        stroke="currentColor"
        strokeWidth="2.25"
        strokeLinecap="round"
      />
      <path d="M16 3.2V29" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" />
      <circle cx="12.4" cy="19" r="1.5" fill="var(--uk-brass)" />
      <circle cx="19.6" cy="19" r="1.5" fill="var(--uk-brass)" />
    </svg>
  );
}

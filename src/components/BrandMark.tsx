/**
 * The Unique Kitchen mark.
 *
 * The Evolution logo chosen on 2026-12-02: the shopping bag + U from the
 * original orange logo, recoloured to the new palette — dark green square,
 * cream bag, yellow/green awning, dark-green U. The full logo (with the
 * "Unique" wordmark) lives at `public/brand/logo.svg`; this is the
 * icon-only version, drawn inline so it reads at 20px in a footer and at
 * 200px on a receipt with no asset request. It needs no font.
 */

export function BrandMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="16" y="16" width="480" height="480" rx="116" fill="#0C513F" />
      <path
        d="M194 232a62 62 0 0 1 124 0"
        stroke="#FFF4D4"
        strokeWidth="28"
        strokeLinecap="round"
      />
      <rect x="132" y="228" width="248" height="182" rx="28" fill="#FFF4D4" />
      <path d="M132 228h62v32a31 31 0 0 1-62 0z" fill="#FFC501" />
      <path d="M194 228h62v32a31 31 0 0 1-62 0z" fill="#00AD5E" />
      <path d="M256 228h62v32a31 31 0 0 1-62 0z" fill="#FFC501" />
      <path d="M318 228h62v32a31 31 0 0 1-62 0z" fill="#00AD5E" />
      <path
        d="M200 306v42a56 56 0 0 0 112 0v-42"
        stroke="#0C513F"
        strokeWidth="36"
        strokeLinecap="round"
      />
    </svg>
  );
}

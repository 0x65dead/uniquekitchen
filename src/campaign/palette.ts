/*
 * "A Home That Feels Like You" — campaign palette, specified by the brief.
 *
 * These are NOT the product design tokens. The brief names its own three
 * colours, and forest #12352A is a little deeper than the product's #16362c
 * while cream #F4EFE6 is warmer than the product's #faf7f2. They live here
 * rather than in src/brand/tokens.ts so the design system is not quietly
 * rewritten by a campaign.
 *
 * Contrast, computed:
 *   cream  on forest   11.69:1  pass
 *   orange on forest    6.03:1  pass
 *   forest on cream    11.69:1  pass
 *   forest on orange    6.03:1  pass
 *   orange on cream     1.94:1  FAIL  <- never used for text
 */
export const ORANGE = '#FB9600';
export const FOREST = '#12352A';
export const CREAM = '#F4EFE6';

/** Deeper forest for grounding layers behind the base forest. */
export const FOREST_DEEP = '#0C2419';
/** A warmer cream for paper-like panels. */
export const CREAM_WARM = '#FBF7F0';

export const INK = '#171310';

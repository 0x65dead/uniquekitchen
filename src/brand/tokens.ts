import {cssTokens} from './tokens.generated';

/*
 * The film's palette is the product's palette — not a lookalike. Everything
 * here is read from tokens.css via scripts/sync-tokens.mjs.
 *
 * The contrast rules in that file are obeyed rather than admired:
 *   - brass (#b08240) is 3.1:1 on chalk, so it paints rules and marks ONLY.
 *   - brass TEXT uses brassInk (#855f26), which passes AA on chalk.
 *   - anything sitting on a forest ground takes its foreground from the
 *     onDark trio, never from chalk.
 */
const need = (key: keyof typeof cssTokens): string => {
  const value = cssTokens[key];
  if (!value) throw new Error(`Design token --uk-${String(key)} is missing; re-run pnpm sync-tokens`);
  return value;
};

export const color = {
  forest: need('forest'),
  forest600: need('forest600'),
  forest700: need('forest700'),
  forest800: need('forest800'),
  forestSoft: need('forestSoft'),
  brass: need('brass'),
  brassInk: need('brassInk'),
  brassSoft: need('brassSoft'),
  clay: need('clay'),
  chalk: need('chalk'),
  surface: need('surface'),
  surfaceSunken: need('surfaceSunken'),
  ink: need('ink'),
  inkStrong: need('inkStrong'),
  inkMuted: need('inkMuted'),
  onDark: need('onDark'),
  onDarkMuted: need('onDarkMuted'),
  onDarkAccent: need('onDarkAccent'),
} as const;

/** Film-scale radii in px. The token rem values are UI-scale; 1rem = 16px. */
export const radius = {
  sm: 4,
  md: 12,
  lg: 18,
  xl: 24,
  pill: 999,
} as const;

/** 3D depth, taken straight from --uk-perspective. */
export const perspective = Number.parseFloat(need('perspective'));

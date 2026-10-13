/*
 * Every word that appears on screen, with where it came from.
 *
 * Nothing in this file was written for the film. If a line is not traceable to
 * the product, it does not belong here — that is the whole point of the file,
 * and BRAND-FILM.md is generated from these notes.
 */
export interface Line {
  readonly text: string;
  /** Where the words come from. */
  readonly source: string;
  /** Any change made to the source wording, so it can be audited. */
  readonly edit?: string;
}

export const COPY = {
  headlineA: {
    text: 'A kitchen built for your room,',
    source: 'src/app/kitchen — fitted-kitchen flow heading (verbatim, first clause)',
  },
  headlineB: {
    text: 'not for a catalogue.',
    source: 'src/app/kitchen — same heading (verbatim, second clause)',
  },
  naira: {
    text: 'Priced in naira, delivered across Nigeria.',
    source: 'src/app/page.tsx — marketplace subhead',
    edit:
      'Source reads "…everyday pieces — priced in naira and delivered across Nigeria." ' +
      'Lifted the trailing clause and capitalised it; "and" became a comma. No new claim.',
  },
  fittedQ: {
    text: 'Need a fitted kitchen?',
    source: 'src/app/page.tsx — fitted-kitchen prompt (verbatim)',
  },
  fittedA: {
    text: 'Start with eight short questions.',
    source: 'src/app/page.tsx — same prompt (verbatim)',
  },
  wordmark: {
    text: 'Unique Kitchen',
    source: 'public/brand/unique-kitchen-logo.png + site title',
  },
} as const satisfies Record<string, Line>;

/*
 * The real category names, from the categories table of the live database.
 *
 * Deliberately NOT the homepage's "kitchen, bedroom, décor, fashion,
 * electronics and everyday pieces": that line promises bedroom and electronics,
 * which the published catalogue does not currently carry. A film outlives a
 * catalogue, so it says only what is true on the day it renders.
 */
export const CATEGORIES = [
  'Dining',
  'Bakeware',
  'Cookware',
  'Home & Living',
  "Women's Fashion",
  'Ready-to-wear',
] as const;

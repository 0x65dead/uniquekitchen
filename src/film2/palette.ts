/*
 * Film two's palette. The amber is NOT a product token — #FB9600 was specified
 * for this film, so it lives here rather than being smuggled into
 * src/brand/tokens.ts and pretending the design system grew a colour.
 *
 * Contrast, computed rather than eyeballed:
 *   ink   on amber   8.32:1   PASS
 *   amber on ink     8.32:1   PASS
 *   chalk on ink    17.28:1   PASS
 *   amber on chalk   2.08:1   FAIL  <- never
 *   chalk on amber   2.08:1   FAIL  <- never
 *
 * Which is a constraint, not a note: every amber field in this film carries
 * near-black type, and amber only ever sets type on ink.
 */
export const AMBER = '#FB9600';
export const INK = '#171310';
export const CHALK = '#faf7f2';

export type Field = 'ink' | 'amber' | 'chalk';

export const fieldColor: Record<Field, string> = {
  ink: INK,
  amber: AMBER,
  chalk: CHALK,
};

/** The only legal foreground for each field. */
export const onField: Record<
  Field,
  {primary: string; accent: string; hairline: string; track: string}
> = {
  // `hairline` is the grid, which should whisper. `track` is the ticker's
  // unfilled run, which has to read as a strip or the device looks like a
  // stray dash — at 0.10 on ink it did.
  ink: {primary: CHALK, accent: AMBER, hairline: 'rgba(250,247,242,0.10)', track: 'rgba(250,247,242,0.24)'},
  amber: {primary: INK, accent: INK, hairline: 'rgba(23,19,16,0.16)', track: 'rgba(23,19,16,0.28)'},
  chalk: {primary: INK, accent: INK, hairline: 'rgba(23,19,16,0.10)', track: 'rgba(23,19,16,0.20)'},
};

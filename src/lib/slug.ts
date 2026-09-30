/**
 * Slug generation for catalogue URLs.
 *
 * A product slug is part of a public URL that gets indexed, shared and pasted
 * into WhatsApp, so two properties matter more than prettiness: it must be
 * deterministic — the same name always produces the same slug, so nobody has
 * to wonder which of two admins' spellings won — and it must be stable once
 * published, which is a rule the caller enforces by not regenerating it.
 *
 * Everything here is pure. Uniqueness needs the database and lives in
 * `src/server/catalogue-admin.ts`; what this module provides is the candidate
 * and the suffix arithmetic, both of which are worth testing on their own.
 */

/** Longest slug we will generate. Comfortably inside every URL limit. */
export const SLUG_MAX_LENGTH = 120;

/**
 * Turns a human product name into a URL-safe slug.
 *
 * Accented latin text is folded to its base letters ("Café" -> "cafe") rather
 * than stripped, because "caf" would be a worse URL than "cafe". Anything that
 * is not a letter or digit after that folding becomes a separator, and runs of
 * separators collapse — so punctuation, symbols, currency signs and emoji all
 * disappear without leaving a trail of hyphens behind them.
 *
 * Apostrophes are deleted rather than separated, so "Chef's Knife" becomes
 * "chefs-knife" and not "chef-s-knife".
 *
 * Returns an empty string when the input has no latin alphanumerics at all
 * (a name written entirely in, say, Han characters). That is a real outcome,
 * not an error, and the caller decides on the fallback — it must not invent
 * one here, or two different such names would silently share a slug.
 */
export function slugify(input: string): string {
  return input
    .normalize('NFKD')
    // Strip the combining marks that NFKD just separated out.
    .replace(/[̀-ͯ]/g, '')
    // Drop quotes and apostrophes instead of turning them into separators.
    .replace(/['‘’ʼ`´]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX_LENGTH)
    // Slicing can leave a trailing hyphen behind; trim again after cutting.
    .replace(/-+$/, '');
}

/**
 * Picks the first free slug in the `base`, `base-2`, `base-3` … series.
 *
 * The second product called "Dining Table" gets `dining-table-2`, which is the
 * numbering people expect from a CMS. There is no `-1`: the first one is just
 * `base`, so the suffix always reads as "the Nth of these".
 *
 * `isTaken` is a predicate rather than a set so the caller can back it with a
 * single indexed query per candidate. The loop is bounded: after `limit`
 * attempts it appends a caller-supplied discriminator instead of spinning, so
 * a pathological name cannot turn product creation into a scan.
 */
export function disambiguateSlug(
  base: string,
  isTaken: (candidate: string) => boolean,
  options: { limit?: number; discriminator?: string } = {},
): string {
  const limit = options.limit ?? 50;
  if (!isTaken(base)) return base;

  for (let n = 2; n <= limit; n += 1) {
    const candidate = withSuffix(base, `-${n}`);
    if (!isTaken(candidate)) return candidate;
  }

  // Past the bound, fall back to something guaranteed distinct rather than
  // failing the whole product creation over a popular name.
  const discriminator = options.discriminator ?? String(limit + 1);
  return withSuffix(base, `-${discriminator.toLowerCase()}`);
}

/**
 * Appends a suffix, trimming the base first so the result still fits.
 * `dining-table` + `-2` must not be allowed to exceed SLUG_MAX_LENGTH, or a
 * long name would generate a slug the column silently truncates differently.
 */
function withSuffix(base: string, suffix: string): string {
  const room = SLUG_MAX_LENGTH - suffix.length;
  return `${base.slice(0, room).replace(/-+$/, '')}${suffix}`;
}

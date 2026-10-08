/**
 * Browse state: the bridge between a URL's query string and `SearchInput`.
 *
 * The catalogue is navigated entirely through the URL. Every filter, sort and
 * page is a plain link or a GET form, which means browse state is shareable,
 * bookmarkable, survives a back button, and works before any JavaScript has
 * loaded. That is worth more on a Nigerian mobile connection than a snappier
 * client-side filter would be.
 *
 * This module is pure — no database, no `process.env`, no React. It is imported
 * by both server components and the filter form.
 */

import { searchSchema, type SearchInput } from './validation';

/** Next 15 hands `searchParams` through as a promise of this shape. */
export type RawSearchParams = Record<string, string | string[] | undefined>;

export const SORT_OPTIONS = [
  { value: 'relevance', label: 'Best match' },
  { value: 'newest', label: 'Newest' },
  { value: 'price-asc', label: 'Price: low to high' },
  { value: 'price-desc', label: 'Price: high to low' },
  { value: 'best-selling', label: 'Best selling' },
  { value: 'rating', label: 'Top rated' },
] as const satisfies readonly { value: SearchInput['sort']; label: string }[];

/** Naira, as typed into the price inputs — converted to kobo for the query. */
const KOBO_PER_NAIRA = 100;

function first(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = raw?.trim();
  return trimmed ? trimmed : undefined;
}

function all(value: string | string[] | undefined): string[] {
  const list = Array.isArray(value) ? value : value === undefined ? [] : [value];
  return list.flatMap((entry) => entry.split(',')).map((entry) => entry.trim()).filter(Boolean);
}

/**
 * A checkbox posts `on`; a link we build posts `true`. Anything else — including
 * the empty string an untouched form field sends — means "not filtered".
 *
 * This is deliberate rather than deferred to Zod: `z.coerce.boolean()` follows
 * JavaScript truthiness, so the string `"false"` would coerce to `true` and an
 * in-stock filter would be impossible to switch off from the URL.
 */
function flag(value: string | string[] | undefined): true | undefined {
  const raw = first(value)?.toLowerCase();
  return raw === 'on' || raw === 'true' || raw === '1' ? true : undefined;
}

function nairaToFilterKobo(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const naira = Number(value.replace(/[^\d.]/g, ''));
  if (!Number.isFinite(naira) || naira < 0) return undefined;
  return Math.round(naira * KOBO_PER_NAIRA);
}

/**
 * Read a query string into a validated `SearchInput`.
 *
 * Invalid input is dropped rather than rejected. A hand-edited URL with
 * `?page=abc` should show page one, not an error page — the query string is a
 * navigation surface, not a form submission, and there is nothing a visitor
 * could do with a validation message about it.
 */
export function parseBrowseParams(raw: RawSearchParams): SearchInput {
  const candidate = {
    q: first(raw.q),
    category: first(raw.category),
    minPrice: nairaToFilterKobo(first(raw.minPrice)),
    maxPrice: nairaToFilterKobo(first(raw.maxPrice)),
    tags: all(raw.tags).slice(0, 10),
    inStock: flag(raw.inStock),
    sort: first(raw.sort),
    page: first(raw.page),
    perPage: first(raw.perPage),
  };

  const parsed = searchSchema.safeParse(candidate);
  if (parsed.success) return normalise(parsed.data);

  // Retry with only the fields that survive on their own, so one bad filter
  // does not discard a perfectly good search term.
  return normalise(
    searchSchema.parse({
      q: candidate.q,
      category: candidate.category,
      sort: SORT_OPTIONS.some((option) => option.value === candidate.sort)
        ? candidate.sort
        : undefined,
    }),
  );
}

/** Drop an inverted price range and an empty tag list, so links stay tidy. */
function normalise(input: SearchInput): SearchInput {
  const { minPrice, maxPrice } = input;
  const inverted = minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice;
  return {
    ...input,
    minPrice: inverted ? maxPrice : minPrice,
    maxPrice: inverted ? minPrice : maxPrice,
    tags: input.tags?.length ? input.tags : undefined,
  };
}

/**
 * The sort options, labelled for the current state.
 *
 * `relevance` has no search term to rank against on a plain listing, so the
 * catalogue falls back to merchant promotion — featured and bestsellers first.
 * Calling that "Best match" would be a lie about what the button does.
 */
export function sortOptionsFor(
  input: SearchInput,
  context: { ratedProducts: number } = { ratedProducts: 0 },
): readonly { value: SearchInput['sort']; label: string }[] {
  // Same reasoning as the relabel below, one step further: with no reviews in
  // the catalogue, `rating` orders by `rating_avg DESC` over a column that is
  // 0.0 for every row, so the tie-break decides and "Top rated" silently
  // returns the catalogue in alphabetical order. A control that claims to rank
  // by quality and actually sorts by name is not offered at all. It returns on
  // its own the moment one product has a review.
  const available =
    context.ratedProducts > 0
      ? SORT_OPTIONS
      : SORT_OPTIONS.filter((option) => option.value !== 'rating');

  if (input.q) return available;
  return available.map((option) =>
    option.value === 'relevance' ? { value: option.value, label: 'Featured' } : option,
  );
}

/** True when anything narrows the catalogue beyond a plain sorted listing. */
export function hasActiveFilters(input: SearchInput): boolean {
  return Boolean(
    input.category ||
      input.minPrice !== undefined ||
      input.maxPrice !== undefined ||
      input.tags?.length ||
      input.inStock,
  );
}

export function koboToNairaField(kobo: number | undefined): string {
  return kobo === undefined ? '' : String(Math.round(kobo / KOBO_PER_NAIRA));
}

type BrowsePatch = Partial<Omit<SearchInput, 'tags'>> & { tags?: string[] | undefined };

/**
 * Build a browse URL from the current state plus a patch.
 *
 * Any change other than paging resets to page one — a visitor on page 7 of
 * "beds" who ticks "in stock" wants the first page of the narrower result set,
 * not page 7 of it, which may not exist.
 */
export function browseHref(path: string, current: SearchInput, patch: BrowsePatch = {}): string {
  const next: SearchInput = { ...current, ...patch };
  const resetsPage = Object.keys(patch).some((key) => key !== 'page');
  const page = resetsPage ? 1 : next.page;

  const params = new URLSearchParams();
  if (next.q) params.set('q', next.q);
  if (next.category) params.set('category', next.category);
  if (next.minPrice !== undefined) params.set('minPrice', koboToNairaField(next.minPrice));
  if (next.maxPrice !== undefined) params.set('maxPrice', koboToNairaField(next.maxPrice));
  for (const tag of next.tags ?? []) params.append('tags', tag);
  if (next.inStock) params.set('inStock', 'true');
  if (next.sort !== 'relevance') params.set('sort', next.sort);
  if (page > 1) params.set('page', String(page));
  if (next.perPage !== searchSchema.shape.perPage.parse(undefined)) {
    params.set('perPage', String(next.perPage));
  }

  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

/** The href that adds a tag if absent, or removes it if present. */
export function toggleTagHref(path: string, current: SearchInput, tag: string): string {
  const tags = current.tags ?? [];
  const next = tags.includes(tag) ? tags.filter((entry) => entry !== tag) : [...tags, tag];
  return browseHref(path, current, { tags: next.length ? next : undefined });
}

/**
 * Page numbers to render, with `null` marking an elision.
 *
 * Always shows the first and last page plus a window around the current one, so
 * the control stays a fixed width whether there are 3 pages or 300.
 */
export function paginationRange(page: number, pageCount: number, span = 1): (number | null)[] {
  if (pageCount <= 1) return [];
  const wanted = new Set<number>([1, pageCount]);
  for (let offset = -span; offset <= span; offset += 1) {
    const candidate = page + offset;
    if (candidate >= 1 && candidate <= pageCount) wanted.add(candidate);
  }

  const sorted = [...wanted].sort((a, b) => a - b);
  const output: (number | null)[] = [];
  let previous = 0;
  for (const value of sorted) {
    if (previous && value - previous > 1) output.push(null);
    output.push(value);
    previous = value;
  }
  return output;
}

/**
 * Content honesty.
 *
 * The brief forbids fake urgency, stock, reviews, ratings and testimonials. The
 * failure mode is not malice, it is merchandising copy written before the data
 * exists: the homepage shipped a "Bestsellers — What Nigerian homes are buying
 * most" rail, and a "Top rated" sort, against a database with 0 paid orders and
 * 0 reviews. Both read as ordinary marketing in review. Neither was true.
 *
 * Two guards here. The first is behavioural: a ranking control is only offered
 * when it can actually rank. The second is a copy tripwire for the specific
 * claims that were removed, so they cannot drift back in.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import { describe, expect, it } from 'vitest';

import { SORT_OPTIONS, sortOptionsFor } from '@/lib/browse';
import type { SearchInput } from '@/lib/validation';

const SRC = join(process.cwd(), 'src');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

/** Comments are where the reasoning lives; only shipped copy is in scope. */
function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, '$1');
}

const baseInput = (over: Partial<SearchInput> = {}): SearchInput =>
  ({ sort: 'relevance', page: 1, ...over }) as SearchInput;

describe('ranking controls are only offered when they can rank', () => {
  it('withholds "Top rated" while no product has a review', () => {
    const labels = sortOptionsFor(baseInput(), { ratedProducts: 0 }).map((o) => o.value);
    expect(labels).not.toContain('rating');
    // The rest of the controls are unaffected.
    expect(labels).toContain('newest');
    expect(labels).toContain('price-asc');
    expect(labels).toContain('price-desc');
  });

  it('offers "Top rated" as soon as one product has a review', () => {
    const options = sortOptionsFor(baseInput(), { ratedProducts: 1 });
    expect(options.map((o) => o.value)).toContain('rating');
    expect(options.find((o) => o.value === 'rating')?.label).toBe('Top rated');
  });

  it('defaults to withholding it when the caller supplies no count', () => {
    // Fail safe: a new call site that forgets the argument must not resurrect
    // a control that ranks by a column of zeroes.
    expect(sortOptionsFor(baseInput()).map((o) => o.value)).not.toContain('rating');
  });

  it('still relabels relevance to "Featured" on a plain listing', () => {
    // The pre-existing honesty fix in the same function must survive.
    const plain = sortOptionsFor(baseInput(), { ratedProducts: 3 });
    expect(plain.find((o) => o.value === 'relevance')?.label).toBe('Featured');
    const searched = sortOptionsFor(baseInput({ q: 'kettle' }), { ratedProducts: 3 });
    expect(searched.find((o) => o.value === 'relevance')?.label).toBe('Best match');
  });

  it('keeps every sort value a value the parser accepts', () => {
    // Withholding an option must never mean emitting one the route rejects.
    const offered = sortOptionsFor(baseInput({ q: 'x' }), { ratedProducts: 1 });
    for (const option of offered) {
      expect(SORT_OPTIONS.some((known) => known.value === option.value)).toBe(true);
    }
  });
});

describe('no UI copy asserts sales or ratings the data cannot support', () => {
  /**
   * Each phrase claims something only real orders or real reviews could
   * establish. `is_bestseller` is an owner-set editorial flag with no
   * paid-order history behind it, so "Bestseller" is not a label it can carry.
   */
  const FORBIDDEN = [
    'bestseller',
    'best seller',
    'best-selling',
    'buying most',
    'most popular',
    'customers love',
    'flying off',
    'selling fast',
    'almost gone',
    'everyone is buying',
  ];

  it('has no unsupported sales claim in a rendered string', () => {
    const sources = walk(SRC).filter((f) => f.endsWith('.tsx'));
    const offences: string[] = [];

    for (const file of sources) {
      const lines = stripComments(readFileSync(file, 'utf8')).split('\n');
      lines.forEach((line, index) => {
        // Copy positions only. `listCurated('bestseller', 8)` passes a DB
        // curation key, not a sentence, so scanning every string literal
        // would flag the data layer for the copy's sins.
        const copy = [
          // title="…", description="…", label="…", alt="…", placeholder="…"
          ...line.matchAll(
            /\b(?:title|description|label|aria-label|alt|placeholder|heading|eyebrow)\s*=\s*["']([^"'{}]{4,})["']/g,
          ),
          // JSX text between tags
          ...line.matchAll(/>([^<>{}]{4,})</g),
        ].map((m) => m[1] ?? '');

        for (const text of copy) {
          for (const phrase of FORBIDDEN) {
            if (text.toLowerCase().includes(phrase)) {
              offences.push(
                `${relative(process.cwd(), file)}:${index + 1} — "${text.trim()}" (${phrase})`,
              );
            }
          }
        }
      });
    }

    expect([...new Set(offences)]).toEqual([]);
  });

  it('scans the files it means to scan', () => {
    // Non-vacuity: the homepage and the product card are the two surfaces the
    // removed claims lived on, so the walk must reach both.
    const scanned = walk(SRC)
      .filter((f) => f.endsWith('.tsx'))
      .map((f) => relative(SRC, f).split(sep).join('/'));
    expect(scanned).toContain('app/page.tsx');
    expect(scanned).toContain('components/ProductCard.tsx');
    expect(scanned.length).toBeGreaterThan(15);
  });
});

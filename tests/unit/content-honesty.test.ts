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

import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { SORT_OPTIONS, sortOptionsFor } from '@/lib/browse';
import { appConfig, brandConfig, emailConfig, inspectConfig } from '@/lib/config';
import { contactLine } from '@/lib/email';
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
    'buying most',
    'most popular',
    'customers love',
    'flying off',
    'selling fast',
    'almost gone',
    'everyone is buying',
  ];

  it('backs the best-seller rail with recorded order history', () => {
    // The Customer picks rail lives in the mobile API home payload now; the
    // web landing page carries no product rails at all (owner's ruling,
    // 2026-12 — products live on /shop). Wherever the rail does appear, its
    // claim still has to be earned by real, paid order history — never by
    // the editorial is_bestseller flag.
    const home = stripComments(readFileSync(join(SRC, 'app/api/mobile/v1/home/route.ts'), 'utf8'));
    expect(home).toContain('listBestSellers');
    expect(home).toContain("title: 'Customer picks'");
    const catalogue = readFileSync(join(SRC, 'server/catalogue.ts'), 'utf8');
    expect(catalogue).toContain("o.payment_state IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED')");
    expect(catalogue).toContain('AND EXISTS');
  });

  it('keeps product rails off the web landing page', () => {
    const landing = stripComments(readFileSync(join(SRC, 'app/page.tsx'), 'utf8'));
    expect(landing).not.toContain('ProductGrid');
    expect(landing).not.toContain('RecommendedGrid');
    expect(landing).not.toContain('RecentlyViewed');
    expect(landing).not.toContain('listBestSellers');
    expect(landing).not.toContain('listFreeDeliveryPicks');
    expect(landing).not.toContain('listRecommendedProducts');
  });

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

/**
 * The guard above scans `.tsx` copy positions, which is the right shape for
 * merchandising claims but blind to the other way fake data ships: a literal in
 * a `.ts` file that looks like configuration. `support@uniquekitchen.ng` was
 * one — a fallback in `config.ts`, documented as a placeholder, rendered on the
 * site footer, the verify page, every transactional email and the PDF receipt a
 * customer keeps. Nothing in the suite objected, because it was never copy.
 *
 * So these scan every source file for invented business data, and assert that
 * the unconfigured case omits the detail rather than inventing one.
 */
describe('no invented business data ships in src/', () => {
  const sources = walk(SRC).filter((f) => f.endsWith('.ts') || f.endsWith('.tsx'));

  it('contains no hard-coded email address', () => {
    // A support inbox, a From address and a contact address are all things only
    // the business can supply. Any literal here is either a placeholder that
    // will reach a customer, or a real address that belongs in the environment.
    const offences: string[] = [];
    for (const file of sources) {
      stripComments(readFileSync(file, 'utf8'))
        .split('\n')
        .forEach((line, index) => {
          for (const match of line.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) {
            offences.push(`${relative(process.cwd(), file)}:${index + 1} — ${match[0]}`);
          }
        });
    }
    expect(offences).toEqual([]);
  });

  it('contains no unfinished-work markers', () => {
    // `placeholder` is deliberately not a marker: it is an HTML attribute on
    // every search and number field, and `ProductImage` renders an honest
    // placeholder for a product with no photograph, which is a real empty state.
    const markers = /\b(?:TODO|FIXME|HACK|XXX)\b|\blorem ipsum\b|\bdummy\b|\bmock(?:ed)?\s+data\b/i;
    const offences: string[] = [];
    for (const file of sources) {
      stripComments(readFileSync(file, 'utf8'))
        .split('\n')
        .forEach((line, index) => {
          if (markers.test(line)) {
            offences.push(`${relative(process.cwd(), file)}:${index + 1} — ${line.trim()}`);
          }
        });
    }
    expect(offences).toEqual([]);
  });

  it('scans .ts files too, not only .tsx', () => {
    // Non-vacuity, and the specific gap this block exists to close: the file
    // the invented address lived in has to be in scope.
    const scanned = sources.map((f) => relative(SRC, f).split(sep).join('/'));
    expect(scanned).toContain('lib/config.ts');
    expect(scanned).toContain('server/receipt.ts');
    expect(scanned.filter((f) => f.endsWith('.ts')).length).toBeGreaterThan(20);
  });
});

describe('contact details that are not configured are omitted, not invented', () => {
  const KEYS = ['SUPPORT_EMAIL', 'SUPPORT_PHONE', 'SMTP_HOST', 'EMAIL_FROM', 'APP_URL'] as const;
  const original = new Map(KEYS.map((key) => [key, process.env[key]]));

  beforeEach(() => {
    for (const key of KEYS) delete process.env[key];
  });

  afterAll(() => {
    for (const [key, value] of original) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  it('reports no support address rather than a fallback one', () => {
    expect(brandConfig().supportEmail).toBeNull();
    // Both readers carried the same fallback, so both are asserted. `appConfig`
    // needs an origin before it will return anything at all.
    process.env.APP_URL = 'https://shop.test';
    expect(appConfig().supportEmail).toBeNull();
  });

  it('renders an email footer with no contact line at all', () => {
    const brand = { supportEmail: null, supportPhone: null };
    expect(contactLine(brand)).toBeNull();
  });

  it('joins only the channels that are actually set', () => {
    expect(contactLine({ supportEmail: 'help@shop.test', supportPhone: null })).toBe(
      'help@shop.test',
    );
    expect(contactLine({ supportEmail: null, supportPhone: '0801 000 0000' })).toBe('0801 000 0000');
    expect(contactLine({ supportEmail: 'help@shop.test', supportPhone: '0801 000 0000' })).toBe(
      'help@shop.test · 0801 000 0000',
    );
  });

  it('treats a relay without a From address as not configured', () => {
    // The dangerous shape: mail would be sent under a domain the business does
    // not own, so the relay rejects it or files it as spam while every queue row
    // reads SENT. Holding the queue is the honest outcome.
    process.env.SMTP_HOST = 'smtp.relay.test';
    const config = emailConfig();
    expect(config.configured).toBe(false);
    expect(config.fromMissing).toBe(true);
    expect(config.from).toBeNull();
    expect(inspectConfig()).toContainEqual(
      expect.objectContaining({ variable: 'EMAIL_FROM', severity: 'error' }),
    );
  });

  it('is configured once both halves are present', () => {
    process.env.SMTP_HOST = 'smtp.relay.test';
    process.env.EMAIL_FROM = 'Shop <no-reply@shop.test>';
    const config = emailConfig();
    expect(config.configured).toBe(true);
    expect(config.fromMissing).toBe(false);
  });

  it('warns that customers have no documented way to reach the business', () => {
    expect(inspectConfig()).toContainEqual(
      expect.objectContaining({ variable: 'SUPPORT_EMAIL', severity: 'warning' }),
    );
  });
});

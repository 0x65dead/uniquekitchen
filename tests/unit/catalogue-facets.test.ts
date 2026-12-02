import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/db', () => ({
  query: vi.fn(),
  queryMaybe: vi.fn(),
}));

const { query, queryMaybe } = await import('@/lib/db');
const { catalogueFacets } = await import('@/server/catalogue');

/**
 * Characterization tests for `catalogueFacets` (optimization engagement,
 * Phase 5 safety net). These pin the function's CURRENT output and its
 * facet-exclusion behaviour against a mocked query layer, so a later
 * restructuring of how the queries are scheduled can be proven not to
 * change what callers receive. Written against the unmodified
 * implementation; they must pass before and after any such change.
 */

const CATEGORY_ID = '22222222-2222-4222-8222-222222222222';
const CHILD_ID = '33333333-3333-4333-8333-333333333333';

type Captured = { priceSql: string[]; categorySql: string[]; tagSql: string[] };

let captured: Captured;
let priceRows: unknown[];
let categoryRows: unknown[];
let tagRows: unknown[];
let categoryLookup: { id: string } | null;

function routeQuery(sql: string): unknown[] {
  if (sql.includes('WITH RECURSIVE tree')) {
    return [{ id: CATEGORY_ID }, { id: CHILD_ID }];
  }
  if (sql.includes('min(p.price_kobo)')) {
    captured.priceSql.push(sql);
    return priceRows;
  }
  if (sql.includes('GROUP BY c.id, c.name, c.slug')) {
    captured.categorySql.push(sql);
    return categoryRows;
  }
  if (sql.includes('unnest(p.tags) AS tag')) {
    captured.tagSql.push(sql);
    return tagRows;
  }
  throw new Error(`unexpected query in catalogueFacets test: ${sql.slice(0, 80)}`);
}

beforeEach(() => {
  vi.mocked(query).mockReset();
  vi.mocked(queryMaybe).mockReset();
  captured = { priceSql: [], categorySql: [], tagSql: [] };
  priceRows = [{ min_price: '150000', max_price: '4250500', rated: '7' }];
  categoryRows = [
    { id: CATEGORY_ID, name: 'Cookware', slug: 'cookware', count: '12' },
    { id: CHILD_ID, name: 'Pots', slug: 'pots', count: '5' },
  ];
  tagRows = [
    { tag: 'non-stick', count: '9' },
    { tag: 'steel', count: '4' },
  ];
  categoryLookup = { id: CATEGORY_ID };
  vi.mocked(query).mockImplementation(async (sql: string) => routeQuery(sql) as never);
  vi.mocked(queryMaybe).mockImplementation(async () => categoryLookup as never);
});

const BASE_INPUT = { sort: 'relevance' as const, page: 1, perPage: 24 };

describe('catalogueFacets (characterization)', () => {
  it('maps the three aggregate results into the facet shape, converting db strings', async () => {
    const facets = await catalogueFacets({ ...BASE_INPUT });

    expect(facets).toEqual({
      minPriceKobo: 150000,
      maxPriceKobo: 4250500,
      categories: [
        { id: CATEGORY_ID, name: 'Cookware', slug: 'cookware', count: 12 },
        { id: CHILD_ID, name: 'Pots', slug: 'pots', count: 5 },
      ],
      tags: [
        { tag: 'non-stick', count: 9 },
        { tag: 'steel', count: 4 },
      ],
      ratedProducts: 7,
    });
  });

  it('returns zeroes and empty lists when the catalogue matches nothing', async () => {
    priceRows = [{ min_price: null, max_price: null, rated: '0' }];
    categoryRows = [];
    tagRows = [];

    const facets = await catalogueFacets({ ...BASE_INPUT });

    expect(facets).toEqual({
      minPriceKobo: 0,
      maxPriceKobo: 0,
      categories: [],
      tags: [],
      ratedProducts: 0,
    });
  });

  it('excludes each facet dimension from its own query but applies it to the others', async () => {
    await catalogueFacets({
      ...BASE_INPUT,
      category: 'cookware',
      minPrice: 1000,
      maxPrice: 9000,
      tags: ['steel'],
    });

    // Category facet: computed WITHOUT the category filter, so shoppers
    // still see the other categories' counts.
    expect(captured.categorySql).toHaveLength(1);
    expect(captured.categorySql[0]).not.toContain('p.category_id = ANY');
    // Price facet: computed WITH the category filter (and the tag filter),
    // but without the price bounds themselves.
    expect(captured.priceSql).toHaveLength(1);
    expect(captured.priceSql[0]).toContain('p.category_id = ANY');
    expect(captured.priceSql[0]).not.toContain('p.price_kobo >=');
    expect(captured.priceSql[0]).not.toContain('p.price_kobo <=');
    // Tag facet: computed WITHOUT the tag filter, WITH the category filter.
    expect(captured.tagSql).toHaveLength(1);
    expect(captured.tagSql[0]).toContain('p.category_id = ANY');
    expect(captured.tagSql[0]).not.toContain('p.tags &&');
  });

  it('matches nothing (never everything) for an unknown category slug', async () => {
    categoryLookup = null;

    await catalogueFacets({ ...BASE_INPUT, category: 'no-such-category' });

    expect(captured.priceSql[0]).toContain('false');
    expect(captured.categorySql[0]).not.toContain('false');
    expect(captured.tagSql[0]).toContain('false');
  });
});

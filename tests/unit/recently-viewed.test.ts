import { describe, expect, it } from 'vitest';

import {
  RECENTLY_VIEWED_LIMIT,
  parseRecentlyViewed,
  pushRecentlyViewed,
  type RecentProduct,
} from '@/lib/recently-viewed';

function product(id: string): RecentProduct {
  return {
    id,
    slug: `product-${id}`,
    name: `Product ${id}`,
    priceKobo: 150_000,
    imageCid: null,
    categoryName: 'Kitchens & Cabinets',
  };
}

describe('recently viewed trail', () => {
  it('parses a stored list and drops malformed entries', () => {
    const raw = JSON.stringify([product('1'), { id: 2 }, null, 'nope', product('2')]);
    expect(parseRecentlyViewed(raw).map((entry) => entry.id)).toEqual(['1', '2']);
  });

  it('treats missing or corrupt storage as an empty trail', () => {
    expect(parseRecentlyViewed(null)).toEqual([]);
    expect(parseRecentlyViewed('{not json')).toEqual([]);
    expect(parseRecentlyViewed('{"a":1}')).toEqual([]);
  });

  it('moves a re-viewed product to the front without duplicating it', () => {
    const list = pushRecentlyViewed([product('1'), product('2')], product('2'));
    expect(list.map((entry) => entry.id)).toEqual(['2', '1']);
  });

  it('caps the trail at the limit, newest first', () => {
    let list: RecentProduct[] = [];
    for (let i = 0; i < RECENTLY_VIEWED_LIMIT + 3; i += 1) {
      list = pushRecentlyViewed(list, product(String(i)));
    }
    expect(list).toHaveLength(RECENTLY_VIEWED_LIMIT);
    expect(list[0]?.id).toBe(String(RECENTLY_VIEWED_LIMIT + 2));
  });
});

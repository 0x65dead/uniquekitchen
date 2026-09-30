/**
 * The two identifiers an admin is never allowed to type.
 *
 * A product's SKU is quoted by customers, printed on packing lists and filed
 * against deliveries; its slug is a public URL that gets indexed and pasted into
 * WhatsApp. Both used to come out of a text box, which is how the catalogue
 * acquired a `UK-POT-0001` that belongs to no department and why two admins
 * saving in the same minute could collide on a number.
 *
 * Both are now generated. What is testable without a database is the *shape* of
 * what gets generated — the department code, the formatting, the folding of a
 * human name into a URL, and the collision suffix arithmetic. That the number
 * itself is handed out atomically is a property of the database and is proven in
 * `tests/integration/catalogue-sku.test.ts`.
 */

import { describe, expect, it } from 'vitest';

import { SKU_DIGITS, SKU_NAMESPACE, formatSku, parseSku } from '@/lib/sku';
import { SLUG_MAX_LENGTH, disambiguateSlug, slugify } from '@/lib/slug';
import {
  CATEGORY_SKU_PREFIX,
  CATEGORY_TAXONOMY,
  FALLBACK_SKU_PREFIX,
  skuPrefixForRootSlug,
} from '@/lib/taxonomy';

describe('SKU shape', () => {
  it('formats a department code and a counter value the way the database does', () => {
    // The assertion that matters: this must agree with allocate_product_sku(),
    // whose SQL is `'UK-' || prefix || '-' || lpad(value::text, 4, '0')`. The
    // browser previews with this function and the database writes with that one,
    // so a disagreement would show the admin a SKU they never receive.
    expect(formatSku('FUR', 6)).toBe('UK-FUR-0006');
    expect(formatSku('KIT', 1)).toBe('UK-KIT-0001');
    expect(formatSku('STO', 1234)).toBe('UK-STO-1234');
  });

  it('widens past four digits rather than wrapping', () => {
    // A wider SKU is a cosmetic problem. A reused SKU would send a customer
    // quoting an old code to a different product, so the number never wraps.
    expect(formatSku('FUR', 10_000)).toBe('UK-FUR-10000');
    expect(formatSku('FUR', 99_999)).toBe('UK-FUR-99999');
  });

  it('round-trips through parseSku', () => {
    for (const value of [1, 9, 42, 999, 1000, 54_321]) {
      expect(parseSku(formatSku('BED', value))).toEqual({ prefix: 'BED', value });
    }
  });

  it('refuses anything that is not one of ours', () => {
    // A near-miss is a different identifier, not a sloppy version of this one.
    // Accepting these would let a lookup silently match the wrong product.
    for (const bad of [
      '',
      'FUR-0006',
      'UK-FUR',
      'UK-FUR-006',
      'UK-fur-0006',
      'UK-FURNITURE-0006',
      'UK-FUR-0006-A',
      'XX-FUR-0006',
      'UK--0006',
    ]) {
      expect(parseSku(bad), bad).toBeNull();
    }
  });

  it('tolerates surrounding whitespace, because a pasted SKU carries it', () => {
    expect(parseSku('  UK-FUR-0006\n')).toEqual({ prefix: 'FUR', value: 6 });
  });

  it('agrees with its own constants', () => {
    expect(SKU_NAMESPACE).toBe('UK');
    expect(formatSku('FUR', 1).split('-')[2]).toHaveLength(SKU_DIGITS);
  });
});

describe('department codes', () => {
  it('gives every root department in the taxonomy a code', () => {
    // A department missing from the map does not break product creation — it
    // falls back to GEN — but it does mean every product in it shares one
    // number series, so the gap is worth failing a test over.
    const roots = CATEGORY_TAXONOMY.map((category) => category.slug);
    const missing = roots.filter((slug) => !(slug in CATEGORY_SKU_PREFIX));
    expect(missing).toEqual([]);
  });

  it('issues no code twice', () => {
    // Two departments sharing a code would interleave their numbering, and the
    // SKU would no longer say which department a product is in.
    const codes = Object.values(CATEGORY_SKU_PREFIX);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('uses codes the allocator will accept', () => {
    // allocate_product_sku() rejects anything but ^[A-Z]{2,4}$ before it
    // touches the counter, so a lowercase or five-letter code here would be a
    // runtime failure at the moment an admin saves.
    for (const code of [...Object.values(CATEGORY_SKU_PREFIX), FALLBACK_SKU_PREFIX]) {
      expect(code, code).toMatch(/^[A-Z]{2,4}$/);
    }
  });

  it('maps the departments named in the brief', () => {
    expect(skuPrefixForRootSlug('furniture')).toBe('FUR');
    expect(skuPrefixForRootSlug('kitchens-cabinets')).toBe('KIT');
    expect(skuPrefixForRootSlug('beds-bedroom')).toBe('BED');
    expect(skuPrefixForRootSlug('room-decorations')).toBe('DEC');
    expect(skuPrefixForRootSlug('womens-fashion')).toBe('FSH');
    expect(skuPrefixForRootSlug('home-electronics')).toBe('ELC');
    expect(skuPrefixForRootSlug('home-living')).toBe('HOM');
    expect(skuPrefixForRootSlug('kitchen-utensils')).toBe('UTN');
    expect(skuPrefixForRootSlug('appliances')).toBe('APP');
    expect(skuPrefixForRootSlug('lighting')).toBe('LGT');
    expect(skuPrefixForRootSlug('storage-organization')).toBe('STO');
  });

  it('falls back rather than throwing for a department created at runtime', () => {
    // Admins can add categories. Refusing to allocate a SKU would block product
    // creation outright; inventing a code from the slug would risk a silent
    // collision with an existing department.
    expect(skuPrefixForRootSlug('seasonal-2027')).toBe(FALLBACK_SKU_PREFIX);
    expect(skuPrefixForRootSlug(null)).toBe(FALLBACK_SKU_PREFIX);
    expect(skuPrefixForRootSlug(undefined)).toBe(FALLBACK_SKU_PREFIX);
    expect(skuPrefixForRootSlug('')).toBe(FALLBACK_SKU_PREFIX);
  });
});

describe('slugify', () => {
  it('produces the URL the brief asks for', () => {
    expect(slugify('Modern 6-Seater Dining Table')).toBe('modern-6-seater-dining-table');
  });

  it('lowercases and hyphenates', () => {
    expect(slugify('Solid Oak Sideboard')).toBe('solid-oak-sideboard');
  });

  it('is deterministic', () => {
    // Two admins typing the same name must get the same slug, so that nobody
    // has to work out which spelling won.
    const name = 'Hand-Thrown Stoneware Bowl';
    expect(slugify(name)).toBe(slugify(name));
  });

  it('strips punctuation without leaving a trail of hyphens', () => {
    expect(slugify('Chef’s Knife (8", Japanese Steel) — Special!!')).toBe(
      'chefs-knife-8-japanese-steel-special',
    );
    expect(slugify('Sofa // Two Seater')).toBe('sofa-two-seater');
    expect(slugify('50% Off — While Stocks Last')).toBe('50-off-while-stocks-last');
  });

  it('deletes apostrophes instead of separating on them', () => {
    // "chef-s-knife" would be a worse URL, and a worse thing to read aloud.
    expect(slugify("Chef's Knife")).toBe('chefs-knife');
    expect(slugify('Chef‘s Knife')).toBe('chefs-knife');
    expect(slugify('Chefʼs Knife')).toBe('chefs-knife');
  });

  it('folds accented latin to its base letters rather than dropping them', () => {
    // "caf" would be a worse URL than "cafe", and "Café" is a name a Nigerian
    // showroom really does use.
    expect(slugify('Café Table')).toBe('cafe-table');
    expect(slugify('Ọ̀ṣun Décor Piece')).toBe('osun-decor-piece');
    expect(slugify('Naïve Crème Lamp')).toBe('naive-creme-lamp');
  });

  it('collapses whitespace and trims the edges', () => {
    expect(slugify('   Dining    Table   ')).toBe('dining-table');
    expect(slugify('\tDining\nTable\r\n')).toBe('dining-table');
    expect(slugify('---Dining Table---')).toBe('dining-table');
  });

  it('drops emoji and symbols', () => {
    expect(slugify('Dining Table 🔥🔥 ₦450,000')).toBe('dining-table-450-000');
  });

  it('returns an empty string when a name has no latin alphanumerics at all', () => {
    // A real outcome, not an error. The caller decides the fallback, because if
    // this invented one, two such names would silently share a slug.
    expect(slugify('食卓')).toBe('');
    expect(slugify('—— ¡!? ——')).toBe('');
    expect(slugify('')).toBe('');
  });

  it('never emits a leading, trailing or doubled hyphen', () => {
    const names = [
      'Modern 6-Seater Dining Table',
      '   ...Leading And Trailing...   ',
      'A -- B -- C',
      'Ẹ̀kó Style Bench!!!',
      '₦₦₦ Bargain ₦₦₦',
    ];
    for (const name of names) {
      const slug = slugify(name);
      if (slug === '') continue;
      expect(slug, name).not.toMatch(/^-|-$|--/);
      expect(slug, name).toMatch(/^[a-z0-9-]+$/);
    }
  });

  it('bounds the length, and does not leave a hyphen at the cut', () => {
    // The column would otherwise truncate differently from the uniqueness
    // check, which is how two products end up fighting over one URL.
    const slug = slugify(`${'Very Long Product Name '.repeat(20)}End`);
    expect(slug.length).toBeLessThanOrEqual(SLUG_MAX_LENGTH);
    expect(slug).not.toMatch(/-$/);
  });
});

describe('disambiguateSlug', () => {
  it('leaves a free slug alone — there is no -1', () => {
    expect(disambiguateSlug('dining-table', () => false)).toBe('dining-table');
  });

  it('numbers the second one -2, which is what people expect from a CMS', () => {
    const taken = new Set(['dining-table']);
    expect(disambiguateSlug('dining-table', (c) => taken.has(c))).toBe('dining-table-2');
  });

  it('keeps counting past the first collision', () => {
    const taken = new Set(['dining-table', 'dining-table-2', 'dining-table-3']);
    expect(disambiguateSlug('dining-table', (c) => taken.has(c))).toBe('dining-table-4');
  });

  it('keeps the suffixed slug inside the length limit', () => {
    // Appending to a slug already at the limit would push it over, and the
    // column would truncate it back onto the slug it was trying to avoid.
    const base = slugify('x'.repeat(SLUG_MAX_LENGTH + 40));
    expect(base).toHaveLength(SLUG_MAX_LENGTH);
    const result = disambiguateSlug(base, (candidate) => candidate === base);
    expect(result.length).toBeLessThanOrEqual(SLUG_MAX_LENGTH);
    expect(result).toMatch(/-2$/);
  });

  it('stops rather than scanning forever, and still returns something distinct', () => {
    // A pathological name must not turn one product creation into a full scan.
    const result = disambiguateSlug('popular', () => true, {
      limit: 5,
      discriminator: 'A1B2C3',
    });
    expect(result).toBe('popular-a1b2c3');
  });

  it('asks about each candidate exactly once', () => {
    const asked: string[] = [];
    disambiguateSlug('bench', (candidate) => {
      asked.push(candidate);
      return candidate !== 'bench-3';
    });
    expect(asked).toEqual(['bench', 'bench-2', 'bench-3']);
  });
});

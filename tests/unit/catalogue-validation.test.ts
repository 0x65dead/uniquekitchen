/**
 * What the catalogue's server actions will and will not accept.
 *
 * Every one of these schemas sits on an HTTP endpoint. The admin form validates
 * too, but that is a courtesy to the admin — the browser is not on the code path
 * when someone POSTs a scraped action id by hand, so these are the checks that
 * actually hold, and they are worth testing as the security boundary they are.
 *
 * Two properties are asserted repeatedly and deliberately:
 *
 *   - `sku` and `slug` are absent from the product schemas. Not rejected —
 *     absent, so an injected identifier is dropped on the floor rather than
 *     trusted. An admin cannot type a SKU any more than a customer can type a
 *     total.
 *   - a bad number is a *shape* failure with a sentence an admin can act on,
 *     rather than something that reaches the database and comes back as a CHECK
 *     constraint violation naming a column.
 */

import { describe, expect, it } from 'vitest';

import { nairaToKobo } from '@/lib/money';
import {
  MAX_DELIVERY_MINUTES,
  durationToMinutes,
  inventoryQuantitySchema,
  productCreateSchema,
  productDeliveryOptionSchema,
  productUpdateSchema,
  specificationsSchema,
  tagsSchema,
} from '@/lib/validation';

const CATEGORY = '4f1d4f8e-7b7a-4a4b-9f3f-2a2b1c0d0e0f';
const PRODUCT = 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e';

/** The happy-path body the create form posts. */
function createBody(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Modern 6-Seater Dining Table',
    categoryId: CATEGORY,
    priceNaira: '450000',
    quantity: '10',
    description: 'Solid oak, seats six.',
    status: 'DRAFT',
    ...overrides,
  };
}

describe('productCreateSchema', () => {
  it('accepts the form the admin actually fills in', () => {
    const parsed = productCreateSchema.safeParse(createBody());
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data.name).toBe('Modern 6-Seater Dining Table');
    expect(parsed.data.priceNaira).toBe('450000');
    expect(parsed.data.quantity).toBe(10);
    expect(parsed.data.status).toBe('DRAFT');
  });

  it('has no field to receive a SKU or a slug', () => {
    // The enforcement is the absence. A posted `sku` does not fail validation —
    // it simply is not in the parsed output, so there is nothing downstream to
    // write it from.
    const parsed = productCreateSchema.safeParse(
      createBody({ sku: 'UK-FUR-0001', slug: 'i-chose-this' }),
    );
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(parsed.data).not.toHaveProperty('sku');
    expect(parsed.data).not.toHaveProperty('slug');
  });

  it('defaults a new product to DRAFT', () => {
    // Never auto-publish. A product with no photographs and no delivery rules
    // must not become buyable because a field was missing from a form body.
    const parsed = productCreateSchema.safeParse({
      name: 'Bench',
      categoryId: CATEGORY,
      priceNaira: '1000',
      quantity: '1',
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.status).toBe('DRAFT');
  });

  it('refuses to create a product straight into ARCHIVED', () => {
    // Archiving is something you do to a product that exists; it is not a state
    // you can be born in, and allowing it would make "disabled" ambiguous.
    expect(productCreateSchema.safeParse(createBody({ status: 'ARCHIVED' })).success).toBe(false);
    expect(productCreateSchema.safeParse(createBody({ status: 'DELETED' })).success).toBe(false);
  });

  it('requires a name of at least two characters', () => {
    for (const name of ['', ' ', 'x', '   ']) {
      const parsed = productCreateSchema.safeParse(createBody({ name }));
      expect(parsed.success, JSON.stringify(name)).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.issues[0]?.message).toBe('Enter the product name');
      }
    }
  });

  it('trims the name, so a trailing space cannot make two products look different', () => {
    const parsed = productCreateSchema.safeParse(createBody({ name: '  Dining Table  ' }));
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.name).toBe('Dining Table');
  });

  it('requires a real category id, not a name or an arbitrary string', () => {
    for (const categoryId of ['', 'furniture', '1', 'not-a-uuid', "' OR 1=1 --"]) {
      expect(productCreateSchema.safeParse(createBody({ categoryId })).success, categoryId).toBe(
        false,
      );
    }
  });

  describe('price', () => {
    it('accepts whole naira and two decimal places', () => {
      for (const priceNaira of ['0', '1', '450000', '1234.56', '1234.5', '9999999999']) {
        expect(
          productCreateSchema.safeParse(createBody({ priceNaira })).success,
          priceNaira,
        ).toBe(true);
      }
    });

    it('rejects a negative price as a shape failure, not a CHECK violation', () => {
      // The regex carries no sign, so this never reaches the database. An admin
      // reading "Enter an amount in naira, like 450000" can fix it; an admin
      // reading a constraint name cannot.
      const parsed = productCreateSchema.safeParse(createBody({ priceNaira: '-1' }));
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.issues[0]?.message).toContain('Enter an amount in naira');
      }
    });

    it('rejects anything that is not a plain decimal number', () => {
      for (const priceNaira of [
        '',
        'free',
        '450,000',
        '₦450000',
        '450000 ',
        '4.5e5',
        'Infinity',
        'NaN',
        '1.234',
        '0x10',
        '1 000',
      ]) {
        const body = createBody({ priceNaira });
        // '450000 ' is trimmed before the regex, so it is the one that passes —
        // asserting it explicitly rather than pretending the list is uniform.
        const expected = priceNaira.trim() === '450000';
        expect(productCreateSchema.safeParse(body).success, JSON.stringify(priceNaira)).toBe(
          expected,
        );
      }
    });

    it('bounds the price below MAX_KOBO, so it cannot throw a MoneyError later', () => {
      // Ten digits is not an arbitrary limit: it is the largest price whose kobo
      // value `assertKobo` still accepts. A price that passes here is guaranteed
      // to convert.
      const largest = productCreateSchema.safeParse(createBody({ priceNaira: '9999999999' }));
      expect(largest.success).toBe(true);
      if (largest.success) {
        expect(() => nairaToKobo(Number(largest.data.priceNaira))).not.toThrow();
      }
      expect(productCreateSchema.safeParse(createBody({ priceNaira: '10000000000' })).success).toBe(
        false,
      );
    });

    it('converts to integer kobo with no floating-point residue', () => {
      // The money model is integer kobo throughout. These are the values that
      // expose a float: 0.1 + 0.2 arithmetic, and a half-kobo rounding boundary.
      expect(nairaToKobo(1234.56)).toBe(123_456);
      expect(nairaToKobo(0.1)).toBe(10);
      expect(nairaToKobo(0.3)).toBe(30);
      expect(nairaToKobo(450_000)).toBe(45_000_000);
      expect(Number.isInteger(nairaToKobo(1234.56))).toBe(true);
    });
  });

  describe('quantity', () => {
    it('accepts zero — a product can exist before its stock arrives', () => {
      const parsed = productCreateSchema.safeParse(createBody({ quantity: '0' }));
      expect(parsed.success).toBe(true);
      if (parsed.success) expect(parsed.data.quantity).toBe(0);
    });

    it('rejects a negative quantity', () => {
      const parsed = productCreateSchema.safeParse(createBody({ quantity: '-5' }));
      expect(parsed.success).toBe(false);
      if (!parsed.success) expect(parsed.error.issues[0]?.message).toBe('Stock cannot be negative');
    });

    it('rejects a fractional quantity', () => {
      const parsed = productCreateSchema.safeParse(createBody({ quantity: '2.5' }));
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.issues[0]?.message).toBe('Enter a whole number of units');
      }
    });

    it('rejects text and an implausible figure', () => {
      for (const quantity of ['many', '1000001', '12 units', '1,000']) {
        expect(productCreateSchema.safeParse(createBody({ quantity })).success, quantity).toBe(
          false,
        );
      }
    });

    it('reads exponent notation as the number it is', () => {
      // `Number('1e6')` is 1000000, which is a whole number inside the bound, so
      // this is accepted rather than being a loophole. Asserted rather than left
      // to chance, because it is the one surprising thing the coercion does.
      const parsed = productCreateSchema.safeParse(createBody({ quantity: '1e6' }));
      expect(parsed.success).toBe(true);
      if (parsed.success) expect(parsed.data.quantity).toBe(1_000_000);
    });

    it('refuses a blank quantity instead of reading it as none', () => {
      // `Number('')` is 0. Left to the bare coercion, a cleared box would create
      // the product with an empty shelf and no word said about it.
      for (const quantity of ['', '   ', null, undefined]) {
        const parsed = productCreateSchema.safeParse(createBody({ quantity }));
        expect(parsed.success, JSON.stringify(quantity) ?? 'undefined').toBe(false);
        if (!parsed.success) {
          expect(parsed.error.issues[0]?.message).toBe('Enter a whole number of units');
        }
      }
    });
  });
});

describe('productUpdateSchema', () => {
  const updateBody = (overrides: Record<string, unknown> = {}) => ({
    name: 'Modern 6-Seater Dining Table',
    categoryId: CATEGORY,
    priceNaira: '450000',
    description: '',
    status: 'PUBLISHED',
    specifications: 'Material: Solid oak\nSeats: 6',
    tags: 'dining, oak, six-seater',
    ...overrides,
  });

  it('still has no field for the SKU — it is immutable once allocated', () => {
    // The code is printed on packing lists and quoted by customers. Renaming a
    // product is a label change and must not silently renumber it.
    const parsed = productUpdateSchema.safeParse(updateBody({ sku: 'UK-FUR-9999' }));
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data).not.toHaveProperty('sku');
  });

  it('accepts ARCHIVED, which the create schema does not', () => {
    expect(productUpdateSchema.safeParse(updateBody({ status: 'ARCHIVED' })).success).toBe(true);
    expect(productUpdateSchema.safeParse(updateBody({ status: 'DELETED' })).success).toBe(false);
  });

  it('reads an unticked checkbox as false and a ticked one as true', () => {
    // An unchecked box posts nothing at all, so absence is false.
    const off = productUpdateSchema.safeParse(updateBody());
    expect(off.success).toBe(true);
    if (off.success) {
      expect(off.data.isFeatured).toBe(false);
      expect(off.data.requiresQuote).toBe(false);
    }

    const on = productUpdateSchema.safeParse(updateBody({ isFeatured: 'on', requiresQuote: 'on' }));
    expect(on.success).toBe(true);
    if (on.success) {
      expect(on.data.isFeatured).toBe(true);
      expect(on.data.requiresQuote).toBe(true);
    }
  });

  it('does not let the string "false" set a flag the admin unticked', () => {
    // `z.coerce.boolean()` is `Boolean(value)`, under which "false" is TRUE.
    // That would let a crafted post feature a product, or mark it quote-only so
    // it could no longer be bought.
    const parsed = productUpdateSchema.safeParse(
      updateBody({ isFeatured: 'false', isBestseller: 'off', requiresQuote: '0' }),
    );
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.isFeatured).toBe(false);
      expect(parsed.data.isBestseller).toBe(false);
      expect(parsed.data.requiresQuote).toBe(false);
    }
  });
});

describe('specifications and tags', () => {
  it('turns typed lines into the jsonb object the column holds', () => {
    const parsed = specificationsSchema.parse('Material: Solid oak\nSeats: 6\n');
    expect(parsed).toEqual({ Material: 'Solid oak', Seats: '6' });
  });

  it('drops a line without a colon rather than failing the whole save', () => {
    // A stray blank line or a heading must not lose the admin their other edits.
    expect(specificationsSchema.parse('Material: Oak\n\nJust a heading\nSeats: 6')).toEqual({
      Material: 'Oak',
      Seats: '6',
    });
  });

  it('normalises, deduplicates and caps tags', () => {
    expect(tagsSchema.parse('Dining, OAK , dining,  ,oak')).toEqual(['dining', 'oak']);
    expect(tagsSchema.parse(Array.from({ length: 40 }, (_, i) => `t${i}`).join(','))).toHaveLength(
      24,
    );
  });
});

describe('inventoryQuantitySchema', () => {
  it('accepts an absolute whole number of units', () => {
    const parsed = inventoryQuantitySchema.safeParse({ productId: PRODUCT, quantity: '12' });
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(parsed.data.quantity).toBe(12);
  });

  it('validates rather than clamps', () => {
    // Silently turning a typo into a plausible stock level is how an admin ends
    // up believing a count nobody entered. -5 and 2.5 are refused, not rounded.
    for (const quantity of ['-5', '2.5', 'lots', '1000001']) {
      expect(
        inventoryQuantitySchema.safeParse({ productId: PRODUCT, quantity }).success,
        quantity,
      ).toBe(false);
    }
  });

  it('refuses to empty the shelf because the box was left blank', () => {
    // This is the one that matters most on this schema. The control sets an
    // ABSOLUTE figure, so a blank read as zero is not a no-op — it is "we have
    // none of these", written under a cheerful "Stock updated." A missing field
    // is the same story from a crafted post: `formData.get` returns null and
    // `Number(null)` is 0.
    for (const quantity of ['', '   ', null, undefined, true, []]) {
      const parsed = inventoryQuantitySchema.safeParse({ productId: PRODUCT, quantity });
      expect(parsed.success, JSON.stringify(quantity) ?? 'undefined').toBe(false);
    }

    // A real zero, deliberately supplied, still means zero.
    const zero = inventoryQuantitySchema.safeParse({ productId: PRODUCT, quantity: '0' });
    expect(zero.success).toBe(true);
    if (zero.success) expect(zero.data.quantity).toBe(0);
  });

  it('refuses a product id that is not an id', () => {
    for (const productId of ['', '1', 'not-a-uuid', "' OR 1=1 --", '../../etc/passwd']) {
      expect(
        inventoryQuantitySchema.safeParse({ productId, quantity: '1' }).success,
        productId,
      ).toBe(false);
    }
  });
});

describe('durationToMinutes', () => {
  it('stores hours and days in the one canonical unit', () => {
    // Minutes are canonical because a Kano-to-Katsina run is two to three HOURS
    // and whole days cannot say that. A string like '2-3 hours' is never stored.
    expect(durationToMinutes(2, 'hours')).toBe(120);
    expect(durationToMinutes(3, 'hours')).toBe(180);
    expect(durationToMinutes(1, 'days')).toBe(1440);
    expect(durationToMinutes(7, 'days')).toBe(10_080);
  });

  it('always yields an integer, so the column never rounds behind us', () => {
    for (const value of [1, 2, 3, 24, 48, 365]) {
      expect(Number.isInteger(durationToMinutes(value, 'hours'))).toBe(true);
      expect(Number.isInteger(durationToMinutes(value, 'days'))).toBe(true);
    }
  });
});

describe('productDeliveryOptionSchema', () => {
  const rule = (overrides: Record<string, unknown> = {}) => ({
    state: 'Kano',
    feeNaira: '2500',
    unit: 'hours',
    minDuration: '2',
    maxDuration: '3',
    ...overrides,
  });

  it('accepts the two-to-three hour window the brief names', () => {
    const parsed = productDeliveryOptionSchema.safeParse(rule());
    expect(parsed.success).toBe(true);
    if (!parsed.success) return;
    expect(durationToMinutes(parsed.data.minDuration, parsed.data.unit)).toBe(120);
    expect(durationToMinutes(parsed.data.maxDuration, parsed.data.unit)).toBe(180);
  });

  it('accepts free delivery as 0, not as a missing fee', () => {
    const parsed = productDeliveryOptionSchema.safeParse(rule({ feeNaira: '0' }));
    expect(parsed.success).toBe(true);
    if (parsed.success) expect(nairaToKobo(Number(parsed.data.feeNaira))).toBe(0);
  });

  it('rejects a negative fee', () => {
    expect(productDeliveryOptionSchema.safeParse(rule({ feeNaira: '-100' })).success).toBe(false);
  });

  it('rejects a state that is not a Nigerian state', () => {
    // The same enum the customer's address form uses, so the admin's delivery
    // rules and the address they are matched against can never disagree about
    // what a valid state is. An arbitrary string never reaches a query.
    for (const state of ['', 'Kanoo', 'kano', 'Lagos Island', 'California', "'; DROP TABLE --"]) {
      expect(productDeliveryOptionSchema.safeParse(rule({ state })).success, state).toBe(false);
    }
  });

  it('accepts FCT under the exact spelling the states list uses', () => {
    expect(productDeliveryOptionSchema.safeParse(rule({ state: 'FCT - Abuja' })).success).toBe(true);
    expect(productDeliveryOptionSchema.safeParse(rule({ state: 'Abuja' })).success).toBe(false);
  });

  it('requires a positive minimum — zero is not a delivery time', () => {
    for (const minDuration of ['0', '-1', '1.5', '', 'soon']) {
      expect(
        productDeliveryOptionSchema.safeParse(rule({ minDuration })).success,
        minDuration,
      ).toBe(false);
    }
  });

  it('rejects a window that runs backwards, and says which field to fix', () => {
    const parsed = productDeliveryOptionSchema.safeParse(
      rule({ minDuration: '5', maxDuration: '2' }),
    );
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    const issue = parsed.error.issues[0];
    expect(issue?.path).toEqual(['maxDuration']);
    expect(issue?.message).toBe('The longest time cannot be shorter than the shortest time');
  });

  it('accepts a window where the two ends are equal', () => {
    expect(
      productDeliveryOptionSchema.safeParse(rule({ minDuration: '3', maxDuration: '3' })).success,
    ).toBe(true);
  });

  it('refuses a window longer than a year, in either unit', () => {
    // The same ceiling as the CHECK on the table, so this is a readable message
    // rather than a constraint violation.
    expect(
      productDeliveryOptionSchema.safeParse(rule({ unit: 'days', minDuration: '1', maxDuration: '400' }))
        .success,
    ).toBe(false);
    expect(
      productDeliveryOptionSchema.safeParse(rule({ unit: 'hours', minDuration: '1', maxDuration: '9000' }))
        .success,
    ).toBe(false);
    expect(durationToMinutes(365, 'days')).toBe(MAX_DELIVERY_MINUTES);
  });

  it('rejects a unit it does not know', () => {
    for (const unit of ['', 'minutes', 'weeks', 'Hours']) {
      expect(productDeliveryOptionSchema.safeParse(rule({ unit })).success, unit).toBe(false);
    }
  });
});

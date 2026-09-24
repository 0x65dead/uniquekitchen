import { describe, expect, it } from 'vitest';
import {
  type DeliveryRule,
  type PriceableLine,
  type PromotionRule,
  quote,
} from '@/lib/pricing';

const CATEGORY_KITCHEN = 'cat-kitchen';
const CATEGORY_FASHION = 'cat-fashion';

function line(overrides: Partial<PriceableLine> = {}): PriceableLine {
  return {
    productId: 'prod-1',
    variantId: null,
    categoryId: CATEGORY_KITCHEN,
    unitPriceKobo: 4_500_000, // ₦45,000
    compareAtKobo: null,
    quantity: 1,
    ...overrides,
  };
}

function promotion(overrides: Partial<PromotionRule> = {}): PromotionRule {
  return {
    id: 'promo-1',
    code: 'WELCOME10',
    type: 'PERCENTAGE',
    value: 10,
    minOrderKobo: 0,
    maxDiscountKobo: null,
    appliesToProductIds: [],
    appliesToCategoryIds: [],
    startsAt: new Date('2026-01-01T00:00:00Z'),
    endsAt: null,
    usageLimit: null,
    timesUsed: 0,
    isActive: true,
    ...overrides,
  };
}

const NOW = new Date('2026-09-14T12:00:00Z');

const LAGOS_DELIVERY: DeliveryRule = {
  id: 'zone-lagos',
  name: 'Lagos mainland',
  feeKobo: 250_000, // ₦2,500
  freeAboveKobo: 10_000_000, // free above ₦100,000
  minDays: 1,
  maxDays: 3,
};

describe('quote — basics', () => {
  it('totals an empty basket to zero without throwing', () => {
    const result = quote({ lines: [], now: NOW });
    expect(result.subtotalKobo).toBe(0);
    expect(result.totalKobo).toBe(0);
    expect(result.itemCount).toBe(0);
  });

  it('multiplies unit price by quantity per line', () => {
    const result = quote({
      lines: [line({ quantity: 3 }), line({ productId: 'prod-2', unitPriceKobo: 120_000 })],
      now: NOW,
    });
    expect(result.lines[0]!.lineTotalKobo).toBe(13_500_000);
    expect(result.lines[1]!.lineTotalKobo).toBe(120_000);
    expect(result.subtotalKobo).toBe(13_620_000);
    expect(result.itemCount).toBe(4);
  });

  it('reports item discounts from compare-at pricing without changing the subtotal', () => {
    const result = quote({
      lines: [line({ unitPriceKobo: 4_000_000, compareAtKobo: 5_000_000, quantity: 2 })],
      now: NOW,
    });
    expect(result.subtotalKobo).toBe(8_000_000);
    expect(result.itemDiscountKobo).toBe(2_000_000);
    expect(result.totalKobo).toBe(8_000_000);
  });

  it('rejects a zero or fractional quantity', () => {
    expect(() => quote({ lines: [line({ quantity: 0 })], now: NOW })).toThrow();
    expect(() => quote({ lines: [line({ quantity: 2.5 })], now: NOW })).toThrow();
  });
});

describe('quote — promotions', () => {
  it('applies a percentage promotion', () => {
    const result = quote({ lines: [line()], promotion: promotion(), now: NOW });
    expect(result.promotionDiscountKobo).toBe(450_000);
    expect(result.totalKobo).toBe(4_050_000);
    expect(result.appliedPromotion).toEqual({ id: 'promo-1', code: 'WELCOME10' });
    expect(result.promotionRejection).toBeNull();
  });

  it('applies a fixed promotion, capped at the basket value', () => {
    const result = quote({
      lines: [line({ unitPriceKobo: 100_000 })],
      promotion: promotion({ type: 'FIXED', value: 500_000 }),
      now: NOW,
    });
    expect(result.promotionDiscountKobo).toBe(100_000);
    expect(result.totalKobo).toBe(0);
  });

  it('honours a maximum discount cap', () => {
    const result = quote({
      lines: [line({ unitPriceKobo: 50_000_000 })],
      promotion: promotion({ value: 20, maxDiscountKobo: 1_000_000 }),
      now: NOW,
    });
    expect(result.promotionDiscountKobo).toBe(1_000_000);
  });

  it('scopes a promotion to its categories', () => {
    const result = quote({
      lines: [
        line({ productId: 'kitchen-tap', categoryId: CATEGORY_KITCHEN, unitPriceKobo: 1_000_000 }),
        line({ productId: 'lace-fabric', categoryId: CATEGORY_FASHION, unitPriceKobo: 1_000_000 }),
      ],
      promotion: promotion({ value: 10, appliesToCategoryIds: [CATEGORY_KITCHEN] }),
      now: NOW,
    });
    // 10% of the kitchen line only.
    expect(result.promotionDiscountKobo).toBe(100_000);
    expect(result.subtotalKobo).toBe(2_000_000);
    expect(result.totalKobo).toBe(1_900_000);
  });

  it.each([
    ['INACTIVE', promotion({ isActive: false })],
    ['NOT_STARTED', promotion({ startsAt: new Date('2027-01-01T00:00:00Z') })],
    ['EXPIRED', promotion({ endsAt: new Date('2026-01-01T00:00:00Z') })],
    ['USAGE_LIMIT_REACHED', promotion({ usageLimit: 5, timesUsed: 5 })],
    ['MINIMUM_NOT_MET', promotion({ minOrderKobo: 100_000_000 })],
  ])('rejects with %s and charges full price', (reason, rule) => {
    const result = quote({ lines: [line()], promotion: rule, now: NOW });
    expect(result.promotionRejection).toBe(reason);
    expect(result.promotionDiscountKobo).toBe(0);
    expect(result.totalKobo).toBe(4_500_000);
  });

  it('reports NOT_FOUND when a code was typed but matched nothing', () => {
    const result = quote({ lines: [line()], promotionCodeSubmitted: 'BOGUS', now: NOW });
    expect(result.promotionRejection).toBe('NOT_FOUND');
    expect(result.totalKobo).toBe(4_500_000);
  });

  it('never lets a discount produce a negative total', () => {
    const result = quote({
      lines: [line({ unitPriceKobo: 10_000 })],
      promotion: promotion({ type: 'FIXED', value: 99_999_999 }),
      now: NOW,
    });
    expect(result.totalKobo).toBeGreaterThanOrEqual(0);
  });
});

describe('quote — delivery', () => {
  it('adds the zone fee', () => {
    const result = quote({
      lines: [line({ unitPriceKobo: 1_000_000 })],
      delivery: LAGOS_DELIVERY,
      now: NOW,
    });
    expect(result.deliveryKobo).toBe(250_000);
    expect(result.totalKobo).toBe(1_250_000);
  });

  it('waives the fee above the free-delivery threshold', () => {
    // A 3-unit basket: 3 x N45,000 = N135,000, clear of the N100,000 threshold.
    // The fixture's default single N45,000 line does not reach it, so asserting
    // a waiver against one line only ever tested that the fee was charged.
    const result = quote({
      lines: [line({ quantity: 3 })],
      delivery: LAGOS_DELIVERY,
      now: NOW,
    });
    expect(result.deliveryKobo).toBe(0);
    expect(result.totalKobo).toBe(13_500_000);
  });

  it('treats the threshold as inclusive — exactly at it is free', () => {
    // The boundary is a real decision, not an accident: a basket that lands
    // precisely on an advertised "free delivery over N100,000" gets it.
    const result = quote({
      lines: [line({ unitPriceKobo: 10_000_000 })],
      delivery: LAGOS_DELIVERY,
      now: NOW,
    });
    expect(result.subtotalKobo).toBe(10_000_000);
    expect(result.deliveryKobo).toBe(0);
  });

  it('charges the fee one kobo below the threshold', () => {
    const result = quote({
      lines: [line({ unitPriceKobo: 9_999_999 })],
      delivery: LAGOS_DELIVERY,
      now: NOW,
    });
    expect(result.deliveryKobo).toBe(250_000);
  });

  it('measures the free-delivery threshold after discount, not before', () => {
    // ₦105,000 basket, 10% off -> ₦94,500, which is below the ₦100,000 threshold.
    const result = quote({
      lines: [line({ unitPriceKobo: 10_500_000 })],
      promotion: promotion({ value: 10 }),
      delivery: LAGOS_DELIVERY,
      now: NOW,
    });
    expect(result.promotionDiscountKobo).toBe(1_050_000);
    expect(result.deliveryKobo).toBe(250_000);
    expect(result.totalKobo).toBe(9_700_000);
  });
});

describe('quote — tax', () => {
  it('adds exclusive tax on the discounted subtotal', () => {
    const result = quote({
      lines: [line({ unitPriceKobo: 1_000_000 })],
      tax: { percent: 7.5, label: 'VAT', inclusive: false },
      now: NOW,
    });
    expect(result.taxKobo).toBe(75_000);
    expect(result.totalKobo).toBe(1_075_000);
  });

  it('does not add inclusive tax to the total', () => {
    const result = quote({
      lines: [line({ unitPriceKobo: 1_000_000 })],
      tax: { percent: 7.5, label: 'VAT', inclusive: true },
      now: NOW,
    });
    expect(result.taxKobo).toBe(0);
    expect(result.totalKobo).toBe(1_000_000);
    expect(result.tax).toEqual({ label: 'VAT', percent: 7.5, inclusive: true });
  });

  it('omits tax entirely when not configured', () => {
    const result = quote({ lines: [line()], now: NOW });
    expect(result.tax).toBeNull();
    expect(result.taxKobo).toBe(0);
  });
});

describe('quote — the order_total_consistent invariant', () => {
  it('always satisfies total = subtotal - discount + delivery + tax', () => {
    const cases = [
      quote({ lines: [line()], now: NOW }),
      quote({ lines: [line({ quantity: 4 })], promotion: promotion(), now: NOW }),
      quote({ lines: [line()], delivery: LAGOS_DELIVERY, now: NOW }),
      quote({
        lines: [line({ unitPriceKobo: 999_999, quantity: 3 })],
        promotion: promotion({ value: 13 }),
        delivery: LAGOS_DELIVERY,
        tax: { percent: 7.5, label: 'VAT', inclusive: false },
        now: NOW,
      }),
    ];
    for (const result of cases) {
      expect(result.totalKobo).toBe(
        result.subtotalKobo - result.discountKobo + result.deliveryKobo + result.taxKobo,
      );
    }
  });

  it('is deterministic — recomputing gives an identical total', () => {
    const input = {
      lines: [line({ quantity: 3 }), line({ productId: 'p2', unitPriceKobo: 777_777 })],
      promotion: promotion({ value: 15 }),
      delivery: LAGOS_DELIVERY,
      now: NOW,
    };
    expect(quote(input).totalKobo).toBe(quote(input).totalKobo);
  });
});

import { describe, expect, it } from 'vitest';
import {
  addToCartSchema,
  addressSchema,
  adminOrderStatusSchema,
  checkoutSchema,
  emailSchema,
  kitchenEnquirySchema,
  ninSchema,
  orderNumberSchema,
  parseBody,
  phoneSchema,
  promoCodeSchema,
  quantitySchema,
  reviewSchema,
} from '@/lib/validation';

const VALID_UUID = '3f1a9c2e-0b7d-4c8e-9f11-2a3b4c5d6e7f';

describe('phoneSchema', () => {
  it.each([
    ['0803 123 4567', '+2348031234567'],
    ['08031234567', '+2348031234567'],
    ['8031234567', '+2348031234567'],
    ['+234 803 123 4567', '+2348031234567'],
    ['+2348031234567', '+2348031234567'],
    ['0703-123-4567', '+2347031234567'],
    ['(0901) 234 5678', '+2349012345678'],
  ])('normalises %s to %s', (input, expected) => {
    expect(phoneSchema.parse(input)).toBe(expected);
  });

  it.each(['0123456789', '+1 555 123 4567', '080312345', '08031234567890', 'not a phone', ''])(
    'rejects %s',
    (input) => {
      expect(phoneSchema.safeParse(input).success).toBe(false);
    },
  );
});

describe('ninSchema', () => {
  it('accepts an 11-digit NIN, with or without spaces', () => {
    expect(ninSchema.parse('12345678901')).toBe('12345678901');
    expect(ninSchema.parse('123 456 789 01')).toBe('12345678901');
  });

  it('rejects anything that is not 11 digits', () => {
    for (const bad of ['1234567890', '123456789012', 'abcdefghijk', '']) {
      expect(ninSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe('emailSchema', () => {
  it('lowercases and trims', () => {
    expect(emailSchema.parse('  Ada@Example.COM ')).toBe('ada@example.com');
  });

  it('rejects malformed addresses', () => {
    for (const bad of ['ada', 'ada@', '@example.com', 'ada example@com', '']) {
      expect(emailSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe('orderNumberSchema', () => {
  it('uppercases what the customer pasted', () => {
    expect(orderNumberSchema.parse(' uk-14092026-1 ')).toBe('UK-14092026-1');
  });

  it('rejects malformed values before they reach a query', () => {
    for (const bad of ['UK-14092026-0', 'KQ-14092026-1', "UK-1' OR '1'='1", 'UK-140920261']) {
      expect(orderNumberSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe('quantitySchema', () => {
  it('accepts 1 through 99', () => {
    expect(quantitySchema.parse(1)).toBe(1);
    expect(quantitySchema.parse(99)).toBe(99);
  });

  it('rejects zero, negatives, fractions and absurd values', () => {
    for (const bad of [0, -1, 1.5, 100, 2 ** 31]) {
      expect(quantitySchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe('promoCodeSchema', () => {
  it('uppercases and trims', () => {
    expect(promoCodeSchema.parse(' welcome10 ')).toBe('WELCOME10');
  });

  it('rejects codes carrying punctuation that could reach a query', () => {
    for (const bad of ["ADMIN'--", 'DROP TABLE', 'a', '']) {
      expect(promoCodeSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe('addressSchema', () => {
  const valid = {
    fullName: 'Ada Obi',
    phone: '08031234567',
    street: '14 Adeola Odeku Street',
    city: 'Victoria Island',
    state: 'Lagos',
  };

  it('accepts a Nigerian address and defaults the country', () => {
    const parsed = addressSchema.parse(valid);
    expect(parsed.country).toBe('NG');
    expect(parsed.phone).toBe('+2348031234567');
  });

  it('rejects a state that is not Nigerian', () => {
    expect(addressSchema.safeParse({ ...valid, state: 'California' }).success).toBe(false);
  });

  it('requires a usable street and city', () => {
    expect(addressSchema.safeParse({ ...valid, street: '1' }).success).toBe(false);
    expect(addressSchema.safeParse({ ...valid, city: '' }).success).toBe(false);
  });
});

describe('checkoutSchema', () => {
  const valid = {
    contactName: 'Ada Obi',
    contactEmail: 'ada@example.com',
    contactPhone: '08031234567',
    deliveryAddress: {
      fullName: 'Ada Obi',
      phone: '08031234567',
      street: '14 Adeola Odeku Street',
      city: 'Victoria Island',
      state: 'Lagos',
    },
    idempotencyKey: 'ck_9f2a1b3c4d5e',
  };

  it('accepts a complete checkout', () => {
    expect(checkoutSchema.safeParse(valid).success).toBe(true);
  });

  it('silently drops an injected total — the client cannot price its own order', () => {
    const parsed = checkoutSchema.parse({
      ...valid,
      totalKobo: 1,
      total_kobo: 1,
      subtotalKobo: 1,
      discountKobo: 999_999,
      deliveryKobo: 0,
      amount: 1,
    });
    expect(parsed).not.toHaveProperty('totalKobo');
    expect(parsed).not.toHaveProperty('total_kobo');
    expect(parsed).not.toHaveProperty('discountKobo');
    expect(parsed).not.toHaveProperty('amount');
  });

  it('silently drops an injected payment or fulfilment state', () => {
    const parsed = checkoutSchema.parse({ ...valid, paymentState: 'PAID', orderNumber: 'UK-14092026-1' });
    expect(parsed).not.toHaveProperty('paymentState');
    expect(parsed).not.toHaveProperty('orderNumber');
  });

  it('requires an idempotency key so a double tap cannot mint two orders', () => {
    const { idempotencyKey: _omitted, ...withoutKey } = valid;
    expect(checkoutSchema.safeParse(withoutKey).success).toBe(false);
  });

  it('carries no payment fields — the order is placed before payment is attempted', () => {
    const parsed = checkoutSchema.parse({
      ...valid,
      paymentMethodId: 'CARD',
      payerDocument: '12345678901',
    });
    expect(parsed).not.toHaveProperty('paymentMethodId');
    expect(parsed).not.toHaveProperty('payerDocument');
  });

  it('still demands the NIN at the step that actually needs it', () => {
    expect(ninSchema.safeParse('123').success).toBe(false);
    expect(ninSchema.parse(' 123 456 789 01 ')).toBe('12345678901');
  });
});

describe('addToCartSchema', () => {
  it('accepts a product and quantity', () => {
    const parsed = addToCartSchema.parse({ productId: VALID_UUID, quantity: 2 });
    expect(parsed.variantId).toBeNull();
  });

  it('rejects a non-uuid product id', () => {
    expect(addToCartSchema.safeParse({ productId: '1 OR 1=1', quantity: 1 }).success).toBe(false);
  });

  it('drops an injected price', () => {
    const parsed = addToCartSchema.parse({ productId: VALID_UUID, quantity: 1, priceKobo: 1 });
    expect(parsed).not.toHaveProperty('priceKobo');
  });
});

describe('reviewSchema', () => {
  it('drops an injected verifiedPurchase flag', () => {
    const parsed = reviewSchema.parse({
      productId: VALID_UUID,
      rating: 5,
      verifiedPurchase: true,
      status: 'APPROVED',
    });
    expect(parsed).not.toHaveProperty('verifiedPurchase');
    expect(parsed).not.toHaveProperty('status');
  });

  it('bounds the rating to 1-5', () => {
    expect(reviewSchema.safeParse({ productId: VALID_UUID, rating: 0 }).success).toBe(false);
    expect(reviewSchema.safeParse({ productId: VALID_UUID, rating: 6 }).success).toBe(false);
  });
});

describe('adminOrderStatusSchema', () => {
  it('has no field for payment state — an admin cannot mark an order paid', () => {
    const parsed = adminOrderStatusSchema.parse({
      fulfilmentState: 'SHIPPED',
      paymentState: 'PAID',
      payment_state: 'PAID',
    });
    expect(parsed).not.toHaveProperty('paymentState');
    expect(parsed).not.toHaveProperty('payment_state');
  });

  it('rejects a fulfilment state outside the enum', () => {
    expect(adminOrderStatusSchema.safeParse({ fulfilmentState: 'TELEPORTED' }).success).toBe(false);
  });
});

describe('kitchenEnquirySchema', () => {
  const minimal = {
    layout: 'L_SHAPE',
    contactName: 'Ada Obi',
    contactPhone: '08031234567',
  };

  it('accepts the minimum a customer must supply', () => {
    expect(kitchenEnquirySchema.safeParse(minimal).success).toBe(true);
  });

  it('rejects a budget maximum below the minimum', () => {
    const result = kitchenEnquirySchema.safeParse({
      ...minimal,
      budgetMinNaira: 5_000_000,
      budgetMaxNaira: 1_000_000,
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0]?.path).toEqual(['budgetMaxNaira']);
    }
  });

  it('bounds dimensions to something physically plausible', () => {
    expect(kitchenEnquirySchema.safeParse({ ...minimal, lengthMm: 10 }).success).toBe(false);
    expect(kitchenEnquirySchema.safeParse({ ...minimal, lengthMm: 4200 }).success).toBe(true);
  });

  it('caps the number of uploaded photos', () => {
    const mediaIds = Array.from({ length: 11 }, () => VALID_UUID);
    expect(kitchenEnquirySchema.safeParse({ ...minimal, mediaIds }).success).toBe(false);
  });
});

describe('parseBody', () => {
  it('returns flattened field errors', () => {
    const result = parseBody(addressSchema, { fullName: 'A', phone: 'nope' });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const fields = result.errors.map((e) => e.field);
      expect(fields).toContain('fullName');
      expect(fields).toContain('phone');
    }
  });

  it('returns typed data on success', () => {
    const result = parseBody(emailSchema, ' Ada@Example.com ');
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data).toBe('ada@example.com');
  });
});

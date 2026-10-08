/**
 * Request validation.
 *
 * Every API route parses its body through a schema here before touching the
 * database. Two consequences worth stating explicitly:
 *
 *  - No route accepts a price, a total, a discount amount or an order state
 *    from the client. Those are derived server-side. The schemas simply have
 *    no field for them, so an injected `total_kobo` is dropped rather than
 *    trusted.
 *
 *  - Identifiers are validated for shape before they reach a query, so a
 *    crafted order number cannot be used to probe.
 */

import { z } from 'zod';
import {
  KITCHEN_LAYOUTS,
  KITCHEN_MATERIALS,
  KITCHEN_STYLES,
  KITCHEN_TIMELINES,
} from './kitchen';
import { NIGERIAN_STATES } from './taxonomy';

/* ------------------------------------------------------------ primitives -- */

export const uuidSchema = z.string().uuid();

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(254)
  .email('Enter a valid email address');

/**
 * Nigerian mobile numbers. Accepts the three forms people actually type:
 *   0803 123 4567     (local, 11 digits)
 *   803 123 4567      (local without the trunk 0, 10 digits)
 *   +234 803 123 4567 (international)
 * Normalises everything to +234XXXXXXXXXX.
 */
export const phoneSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/[\s()-]/g, ''))
  .refine(
    (value) => /^(\+?234|0)?[7-9][01]\d{8}$/.test(value),
    'Enter a valid Nigerian phone number, for example 0803 123 4567',
  )
  .transform((value) => {
    const digits = value.replace(/^\+?234/, '').replace(/^0/, '');
    return `+234${digits}`;
  });

/**
 * NIN — the National Identification Number.
 *
 * dLocal's Nigeria country reference lists the document as NIN, 11 digits, and
 * marks it required. It is collected at the payment step, not at registration,
 * and is passed straight through to the provider; we do not use it for
 * anything else.
 */
export const ninSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/\s/g, ''))
  .refine((value) => /^\d{11}$/.test(value), 'Your NIN is 11 digits');

export const orderNumberSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^UK-\d{8}-[1-9]\d*$/, 'That is not a valid Unique Kitchen order number');

export const kitchenReferenceSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^KQ-\d{8}-[1-9]\d*$/, 'That is not a valid enquiry reference');

export const quantitySchema = z
  .number()
  .int('Quantity must be a whole number')
  .min(1, 'Quantity must be at least 1')
  // A per-line cap: beyond this the customer needs a trade quote, and it stops
  // a hostile client asking for 2^31 units to overflow a total.
  .max(99, 'For more than 99 units please request a trade quote');

export const promoCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .min(2)
  .max(32)
  .regex(/^[A-Z0-9_-]+$/, 'Promo codes contain letters, numbers, hyphens and underscores');

const nigerianStateSchema = z.enum(
  NIGERIAN_STATES as unknown as [string, ...string[]],
  { errorMap: () => ({ message: 'Choose a Nigerian state' }) },
);

/* -------------------------------------------------------------- address -- */

export const addressSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter the recipient name').max(120),
  phone: phoneSchema,
  street: z.string().trim().min(4, 'Enter the street address').max(200),
  area: z.string().trim().max(120).optional().or(z.literal('')),
  city: z.string().trim().min(2, 'Enter the city or town').max(120),
  state: nigerianStateSchema,
  postalCode: z.string().trim().max(20).optional().or(z.literal('')),
  country: z.literal('NG').default('NG'),
});

export type AddressInput = z.infer<typeof addressSchema>;

export const saveAddressSchema = addressSchema.extend({
  isDefault: z.boolean().default(false),
});

/* ----------------------------------------------------------------- cart -- */

export const cartItemSchema = z.object({
  productId: uuidSchema,
  variantId: uuidSchema.nullable().default(null),
  quantity: quantitySchema,
});

export const addToCartSchema = cartItemSchema;

export const updateCartItemSchema = z.object({
  itemId: uuidSchema,
  // Zero removes the line, which is what a stepper pressed down to 0 means.
  quantity: z.number().int().min(0).max(99),
});

/* ------------------------------------------------------------- accounts -- */

export const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your name').max(120),
  email: emailSchema,
  phone: phoneSchema.optional(),
  password: z.string().min(10, 'Use at least 10 characters').max(200),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password').max(200),
});

export const requestPasswordResetSchema = z.object({ email: emailSchema });

export const resetPasswordSchema = z.object({
  token: z.string().min(20).max(200),
  password: z.string().min(10, 'Use at least 10 characters').max(200),
});

/* ------------------------------------------------------------- checkout -- */

/**
 * The checkout payload — everything needed to place the order itself.
 *
 * Note what is absent: no prices, no totals, no discount amounts, no delivery
 * fee, no order state. The server resolves all of those from the cart, the
 * catalogue, the promotion table and the delivery zone.
 *
 * Also absent: the payment method and the payer's document. Those belong to
 * the step after this one. The order is created — and its `UK-DDMMYYYY-N`
 * number minted — before any payment is attempted, so that a declined card or
 * an abandoned page still leaves a real order somebody can look up and retry.
 * A schema that demanded a payment method here would force the two into one
 * submit and give that ordering away.
 */
export const checkoutSchema = z.object({
  contactName: z.string().trim().min(2, 'Enter your name').max(120),
  contactEmail: emailSchema,
  contactPhone: phoneSchema,
  deliveryAddress: addressSchema,
  saveAddress: z.boolean().default(false),
  deliveryZoneId: uuidSchema.optional(),
  promoCode: promoCodeSchema.optional().or(z.literal('')),
  notes: z.string().trim().max(1000).optional().or(z.literal('')),
  /**
   * Client-generated idempotency key. A double-tapped "Place order" button
   * must not mint two order numbers.
   */
  idempotencyKey: z.string().trim().min(8).max(128),
});

export type CheckoutInput = z.infer<typeof checkoutSchema>;

/**
 * Re-pricing the summary while the customer is still filling the form in.
 *
 * Far more permissive than `checkoutSchema` on purpose: choosing a delivery
 * state should update the total immediately, and refusing to do so because
 * the street address is still half-typed would be a worse form. Nothing here
 * writes anything, so a partial payload costs nothing.
 */
export const checkoutQuoteSchema = z.object({
  state: nigerianStateSchema.optional().or(z.literal('')),
  deliveryZoneId: uuidSchema.optional(),
  promoCode: promoCodeSchema.optional().or(z.literal('')),
});

/* ------------------------------------------------- custom kitchen enquiry -- */

/**
 * The 8-step enquiry wizard. Each step maps to a group of fields here; the
 * wizard validates step by step against `.pick()`ed subsets so a customer
 * never sees an error for a field they have not reached yet.
 */
export const kitchenEnquirySchema = z.object({
  // 1 — layout
  layout: z.enum(KITCHEN_LAYOUTS, { errorMap: () => ({ message: 'Choose a layout' }) }),
  // 2 — dimensions, in millimetres
  lengthMm: z.number().int().min(500, 'That looks too small').max(30_000).optional(),
  widthMm: z.number().int().min(500, 'That looks too small').max(30_000).optional(),
  heightMm: z.number().int().min(1000).max(6000).optional(),
  // 3 — style
  style: z.enum(KITCHEN_STYLES).optional(),
  // 4 — material
  material: z.enum(KITCHEN_MATERIALS).optional(),
  // 5 — budget, in naira; converted to kobo server-side
  budgetMinNaira: z.number().int().min(0).max(500_000_000).optional(),
  budgetMaxNaira: z.number().int().min(0).max(500_000_000).optional(),
  // 6 — timeline and appliances
  timeline: z.enum(KITCHEN_TIMELINES).optional(),
  appliances: z.array(z.string().trim().max(60)).max(20).default([]),
  // 7 — photos (media ids created by a prior authenticated upload)
  mediaIds: z.array(uuidSchema).max(10).default([]),
  // 8 — contact
  contactName: z.string().trim().min(2, 'Enter your name').max(120),
  contactPhone: phoneSchema,
  contactEmail: emailSchema.optional().or(z.literal('')),
  state: nigerianStateSchema.optional(),
  city: z.string().trim().max(120).optional().or(z.literal('')),
  notes: z.string().trim().max(2000).optional().or(z.literal('')),
}).refine(
  (value) =>
    value.budgetMinNaira === undefined ||
    value.budgetMaxNaira === undefined ||
    value.budgetMaxNaira >= value.budgetMinNaira,
  { message: 'The maximum budget must be at least the minimum', path: ['budgetMaxNaira'] },
);

export type KitchenEnquiryInput = z.infer<typeof kitchenEnquirySchema>;

/* -------------------------------------------------------------- reviews -- */

export const reviewSchema = z.object({
  productId: uuidSchema,
  orderId: uuidSchema.optional(),
  rating: z.number().int().min(1).max(5),
  title: z.string().trim().max(120).optional().or(z.literal('')),
  body: z.string().trim().max(2000).optional().or(z.literal('')),
  mediaIds: z.array(uuidSchema).max(6).default([]),
  // `verifiedPurchase` is absent on purpose: the server decides that by
  // checking for a delivered order containing the product.
});

/* --------------------------------------------------------------- search -- */

export const searchSchema = z.object({
  q: z.string().trim().max(120).optional(),
  category: z.string().trim().max(80).optional(),
  minPrice: z.coerce.number().int().min(0).optional(),
  maxPrice: z.coerce.number().int().min(0).optional(),
  tags: z.array(z.string().trim().max(40)).max(10).optional(),
  inStock: z.coerce.boolean().optional(),
  sort: z.enum(['relevance', 'newest', 'price-asc', 'price-desc', 'best-selling', 'rating']).default('relevance'),
  page: z.coerce.number().int().min(1).max(500).default(1),
  perPage: z.coerce.number().int().min(1).max(60).default(24),
});

export type SearchInput = z.infer<typeof searchSchema>;

/* ---------------------------------------------------------------- admin -- */

export const adminOrderStatusSchema = z.object({
  fulfilmentState: z.enum([
    'CONFIRMED',
    'PROCESSING',
    'READY_TO_SHIP',
    'SHIPPED',
    'OUT_FOR_DELIVERY',
    'DELIVERED',
    'CANCELLED',
    'RETURNED',
  ]),
  trackingNumber: z.string().trim().max(80).optional().or(z.literal('')),
  note: z.string().trim().max(500).optional().or(z.literal('')),
  // `paymentState` is absent on purpose. Payment state is set by the provider
  // webhook and server-side verification, never by an admin clicking a button.
});

export const adminKitchenStatusSchema = z.object({
  status: z.enum([
    'NEW',
    'CONTACTED',
    'MEASURING',
    'DESIGNING',
    'QUOTED',
    'NEGOTIATING',
    'APPROVED',
    'IN_PRODUCTION',
    'INSTALLATION',
    'COMPLETED',
    'CANCELLED',
  ]),
  quoteNaira: z.number().int().min(0).max(500_000_000).optional(),
  note: z.string().trim().max(2000).optional().or(z.literal('')),
});

/**
 * Keyed on the order number, not the internal id.
 *
 * Every other staff entry point takes `UK-DDMMYYYY-N` through
 * `normaliseOrderNumber`, because that is what is printed on the order, the
 * receipt and the customer's email. No staff surface has a raw UUID to paste,
 * so asking for one would have meant the order desk could not use this form.
 */
/** Admin promotion creation. Percent values are whole percentages; fixed values are kobo. */
export const adminPromotionSchema = z.object({
  code: promoCodeSchema,
  description: z.string().trim().max(500).optional().or(z.literal('')),
  type: z.enum(['PERCENTAGE', 'FIXED']),
  value: z.coerce.number().positive('Enter a promotion value').max(500_000_000),
  minOrderNaira: z.coerce.number().min(0).max(500_000_000),
  maxDiscountNaira: z.coerce.number().min(0).max(500_000_000).optional().or(z.literal('')),
  startsAt: z.string().trim().optional().or(z.literal('')),
  endsAt: z.string().trim().optional().or(z.literal('')),
  usageLimit: z.coerce.number().int().positive().max(1_000_000).optional().or(z.literal('')),
  usageLimitPerUser: z.coerce.number().int().positive().max(1_000_000).optional().or(z.literal('')),
}).superRefine((value, ctx) => {
  if (value.type === 'PERCENTAGE' && value.value > 100) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['value'], message: 'Percentage promotions cannot exceed 100%' });
  }
  if (value.maxDiscountNaira !== '' && value.maxDiscountNaira !== undefined && value.maxDiscountNaira < 0) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['maxDiscountNaira'], message: 'Discount cap cannot be negative' });
  }
});

/** Admin delivery zone creation. States are canonical Nigerian state names. */
export const adminDeliveryZoneSchema = z.object({
  name: z.string().trim().min(2, 'Enter a delivery zone name').max(100),
  states: z.array(nigerianStateSchema).min(1, 'Choose at least one Nigerian state'),
  feeNaira: z.coerce.number().min(0).max(500_000_000),
  freeAboveNaira: z.coerce.number().min(0).max(500_000_000).optional().or(z.literal('')),
  minDays: z.coerce.number().int().min(0).max(365),
  maxDays: z.coerce.number().int().min(0).max(365),
}).superRefine((value, ctx) => {
  if (value.maxDays < value.minDays) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['maxDays'], message: 'Maximum delivery days cannot be less than minimum days' });
  }
});

export const adminRefundSchema = z.object({
  orderNumber: orderNumberSchema,
  amountNaira: z.number().positive().max(500_000_000),
  reason: z.string().trim().min(3).max(500),
});

/* ------------------------------------------------------------ catalogue -- */

/**
 * Naira as an admin types it: "450000", "1234.56".
 *
 * Parsed as a decimal STRING rather than a number, because the conversion to
 * kobo has to happen on the digits. `Number('0.145')` is already imprecise
 * before any arithmetic, and money in this codebase is integer kobo end to
 * end; see `nairaToKobo` in src/lib/money.ts, which shifts the decimal point
 * on the string for exactly this reason.
 *
 * The ten-digit bound is not arbitrary — it keeps the converted value under
 * MAX_KOBO, so a price that passes here cannot fail `assertKobo` later and
 * surface as an uncaught MoneyError.
 *
 * The regex has no sign, so a negative price is a shape failure with a
 * readable message rather than a CHECK violation from the database.
 */
export const nairaAmountSchema = z
  .string()
  .trim()
  .regex(/^\d{1,10}(\.\d{1,2})?$/, 'Enter an amount in naira, like 450000 or 1234.56');

/** How the admin chose to express a delivery window. Storage is always minutes. */
export const deliveryUnitSchema = z.enum(['hours', 'days']);

export type DeliveryUnit = z.infer<typeof deliveryUnitSchema>;

/**
 * Converts an admin-facing duration into the stored unit.
 *
 * Minutes are canonical because a Kano-to-Katsina run is two to three HOURS
 * and whole days cannot say that. Hours and days are presentation only.
 */
export function durationToMinutes(value: number, unit: DeliveryUnit): number {
  return unit === 'hours' ? value * 60 : value * 1440;
}

/** Largest window we accept, in minutes. Matches the CHECK on the table. */
export const MAX_DELIVERY_MINUTES = 525_600;

/**
 * One per-product, per-state delivery rule.
 *
 * `state` goes through the same enum the address form uses, so an arbitrary
 * state name is rejected before it reaches a query — the admin form and the
 * customer's address can never disagree about what a valid state is.
 */
export const productDeliveryOptionSchema = z
  .object({
    state: nigerianStateSchema,
    feeNaira: nairaAmountSchema,
    unit: deliveryUnitSchema,
    minDuration: z.coerce.number().int().positive('Enter a delivery time'),
    maxDuration: z.coerce.number().int().positive('Enter a delivery time'),
  })
  .superRefine((value, ctx) => {
    if (value.maxDuration < value.minDuration) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['maxDuration'],
        message: 'The longest time cannot be shorter than the shortest time',
      });
    }
    for (const field of ['minDuration', 'maxDuration'] as const) {
      if (durationToMinutes(value[field], value.unit) > MAX_DELIVERY_MINUTES) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [field],
          message: 'That delivery time is longer than a year',
        });
      }
    }
  });

/**
 * Specifications as an admin types them: one "Material: Solid oak" per line.
 *
 * A raw JSON textarea puts the admin one missing brace away from an error they
 * cannot read, so the form takes lines and this turns them into the jsonb
 * object the column holds. Lines without a colon are dropped rather than
 * rejected, so a stray blank or a heading does not fail the whole save.
 */
export const specificationsSchema = z
  .string()
  .max(4000)
  .transform((raw) => {
    const out: Record<string, string> = {};
    for (const line of raw.split(/\r?\n/)) {
      const at = line.indexOf(':');
      if (at < 1) continue;
      const key = line.slice(0, at).trim().slice(0, 60);
      const value = line.slice(at + 1).trim().slice(0, 300);
      if (key && value) out[key] = value;
    }
    return out;
  });

/** Comma-separated tags, de-duplicated and capped. */
export const tagsSchema = z
  .string()
  .max(600)
  .transform((raw) =>
    Array.from(
      new Set(
        raw
          .split(',')
          .map((tag) => tag.trim().toLowerCase())
          .filter((tag) => tag.length > 0 && tag.length <= 40),
      ),
    ).slice(0, 24),
  );

/**
 * The fields an admin supplies for a product.
 *
 * `sku` and `slug` are absent on purpose, and that absence is the enforcement:
 * both are generated server-side from the department and the name, so an
 * injected `sku` in the form body is dropped rather than trusted. An admin
 * cannot type an identifier here any more than a customer can type a total.
 */
const productFieldsSchema = z.object({
  name: z.string().trim().min(2, 'Enter the product name').max(200),
  categoryId: uuidSchema,
  priceNaira: nairaAmountSchema,
  description: z.string().trim().max(8000).optional().or(z.literal('')),
});

/**
 * A whole number of units, as a form field actually carries it.
 *
 * `z.coerce.number()` on its own is not enough here, because `Number('')`,
 * `Number('   ')` and `Number(null)` are every one of them 0. A stock box the
 * admin cleared — or a post with no quantity field at all — would therefore
 * arrive as a confident zero, empty the shelf and report "Stock updated."
 *
 * Blank is not a quantity. It is a question, and the answer is a message rather
 * than a guess, which is the same reason nothing here clamps: a typo must not
 * become a plausible stock level that nobody entered.
 *
 * Anything that is not a number or a non-blank string becomes NaN and is
 * refused, so a `File`, a missing field or a stray array cannot be read as a
 * count either. Real numbers pass through untouched so a caller may supply 0
 * deliberately.
 */
const unitCountSchema = z.preprocess(
  (value) =>
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? value.trim()
        : Number.NaN,
  z.coerce
    .number({ invalid_type_error: 'Enter a whole number of units' })
    .int('Enter a whole number of units')
    .min(0, 'Stock cannot be negative')
    .max(1_000_000, 'That is more stock than we can hold'),
);

/**
 * Creating a product. Status is limited to the two states a new product can
 * sensibly be in — ARCHIVED is something you do to an existing product, not a
 * thing you create.
 */
export const productCreateSchema = productFieldsSchema.extend({
  quantity: unitCountSchema,
  status: z.enum(['DRAFT', 'PUBLISHED']).default('DRAFT'),
});

/**
 * An HTML checkbox, parsed honestly.
 *
 * `z.coerce.boolean()` is wrong here: it is `Boolean(value)`, so the string
 * "false" coerces to TRUE and a crafted post could set a flag the admin had
 * unticked. An unchecked box sends no field at all, a checked one sends "on",
 * so only those exact truthy spellings count.
 */
const checkboxSchema = z.preprocess(
  (value) => value === 'on' || value === 'true' || value === '1' || value === true,
  z.boolean(),
);

/**
 * Editing a product. Adds the merchandising fields and ARCHIVED.
 *
 * Still no `sku`: the code is immutable once allocated, because it is printed
 * on packing lists and quoted by customers. Renaming a product is a label
 * change and must not silently renumber it.
 */
export const productUpdateSchema = productFieldsSchema.extend({
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']),
  specifications: specificationsSchema.optional(),
  tags: tagsSchema.optional(),
  isFeatured: checkboxSchema,
  isBestseller: checkboxSchema,
  isNewArrival: checkboxSchema,
  requiresQuote: checkboxSchema,
});

/** Absolute stock level, as the "Update stock" control sets it. */
export const inventoryQuantitySchema = z.object({
  productId: uuidSchema,
  quantity: unitCountSchema,
});

/* -------------------------------------------------------------- helpers -- */

export interface FieldError {
  field: string;
  message: string;
}

/** Flatten a ZodError into the shape the forms render. */
export function toFieldErrors(error: z.ZodError): FieldError[] {
  return error.issues.map((issue) => ({
    field: issue.path.join('.') || '_',
    message: issue.message,
  }));
}

export type ParseResult<T> =
  | { ok: true; data: T }
  | { ok: false; errors: FieldError[] };

export function parseBody<S extends z.ZodTypeAny>(
  schema: S,
  body: unknown,
): ParseResult<z.infer<S>> {
  const result = schema.safeParse(body);
  return result.success
    ? { ok: true, data: result.data }
    : { ok: false, errors: toFieldErrors(result.error) };
}

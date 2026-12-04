/**
 * The wire format for the native Android app, and nothing else.
 *
 * `src/app/api/mobile/v1/*` is a set of thin JSON adapters over the same
 * `src/server/*` functions the web server actions call. This module holds what
 * those adapters share: the response envelope, the body reader, and the
 * serialisers that turn server types into the shape the Kotlin client parses.
 *
 * Three rules, because they are the ones a client could otherwise break:
 *
 *  - **Money is integer kobo.** Never a float, never a formatted string. The
 *    app formats ₦ itself from the integer, so rounding cannot differ between
 *    the screen and the charge.
 *
 *  - **No price, total or state is ever read from a request.** Nothing here
 *    parses one, and the schemas in `src/lib/validation.ts` — reused verbatim
 *    rather than restated — have no field for one.
 *
 *  - **Images are sent as a CID, not a URL.** The gateway and the transform
 *    parameters go out once in `GET /config`, so a client asks for the width it
 *    needs. A CID that `publicMediaUrl` rejects is sent as null rather than as
 *    a string the app would try to load.
 */

import { NextResponse } from 'next/server';

import { publicMediaUrl } from '@/lib/media';
import { parseBody, type FieldError, type ParseResult } from '@/lib/validation';
import {
  FULFILMENT_STATE_DETAILS,
  FULFILMENT_STATE_LABELS,
  PAYMENT_STATE_DETAILS,
  PAYMENT_STATE_LABELS,
  type FulfilmentState,
  type PaymentState,
} from '@/lib/order-state';
import type { CategorySummary, ProductDetail, ProductSummary, ProductVariant } from '@/server/catalogue';
import type { CartLine, CartView } from '@/server/cart';
import type { OrderView } from '@/server/order-view';
import type { PaymentView } from '@/server/payments';
import type { DeliveryZone } from '@/server/pricing';
import type { SavedAddress } from '@/server/addresses';
import type { SessionUser } from '@/server/session';
import { readBodyAtMost } from '@/server/request-body';
import type { z } from 'zod';

/* ----------------------------------------------------------------- envelope */

/** Bumped only for a breaking change; the app refuses a version it cannot read. */
export const MOBILE_API_VERSION = 1;

const VERSION_HEADER = { 'X-UK-Api-Version': String(MOBILE_API_VERSION) };

/** Anything touching a cart, an order or a session. */
export const PRIVATE_NO_STORE = 'private, no-store';

export type ApiErrorCode =
  | 'BAD_REQUEST'
  | 'UNAUTHENTICATED'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'RATE_LIMITED'
  | 'UNAVAILABLE'
  | 'SERVER_ERROR';

const STATUS_FOR: Record<ApiErrorCode, number> = {
  BAD_REQUEST: 400,
  UNAUTHENTICATED: 401,
  NOT_FOUND: 404,
  CONFLICT: 409,
  RATE_LIMITED: 429,
  UNAVAILABLE: 503,
  SERVER_ERROR: 500,
};

export function apiOk<T>(data: T, cacheControl = PRIVATE_NO_STORE): NextResponse {
  return NextResponse.json(data, {
    headers: { ...VERSION_HEADER, 'Cache-Control': cacheControl },
  });
}

/**
 * An error the app can act on.
 *
 * `message` is written for a customer to read, because the app shows it rather
 * than inventing wording of its own — a refused add-to-cart says "Only 2
 * available", which only the server knows. `code` is what the app branches on.
 *
 * `fields` is present only where a form can highlight its own inputs: the
 * checkout address, sign-up. Its keys are the schema's own
 * paths (`deliveryAddress.state`), so the app looks up an error by the same
 * name it sent the value under and needs no translation table.
 */
export function apiError(
  code: ApiErrorCode,
  message: string,
  fields?: readonly FieldError[],
): NextResponse {
  const error: { code: ApiErrorCode; message: string; fields?: Record<string, string> } = {
    code,
    message,
  };
  if (fields !== undefined && fields.length > 0) error.fields = issuesByField(fields);

  return NextResponse.json(
    { error },
    { status: STATUS_FOR[code], headers: { ...VERSION_HEADER, 'Cache-Control': PRIVATE_NO_STORE } },
  );
}

/** 8 KB is more than any payload here. */
const MAX_BODY_BYTES = 16 * 1024;

/**
 * Read and validate a JSON body with one of the existing zod schemas.
 *
 * Field-level detail is returned, unlike `/api/mobile/devices`: these forms are
 * filled in by a customer, and an address the server rejected without saying
 * which line was wrong is a form nobody can finish.
 */
export async function readJson<S extends z.ZodTypeAny>(
  request: Request,
  schema: S,
): Promise<ParseResult<z.infer<S>>> {
  let raw: Uint8Array;
  try {
    raw = await readBodyAtMost(request, MAX_BODY_BYTES);
  } catch {
    return { ok: false, errors: [{ field: '_', message: 'That request was too large.' }] };
  }
  let body: unknown;
  try {
    body = raw.byteLength === 0 ? {} : JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return { ok: false, errors: [{ field: '_', message: 'That request was not valid JSON.' }] };
  }
  return parseBody(schema, body);
}

/** The first problem, in the shape the app shows against a field. */
export function firstIssueMessage(
  issues: readonly FieldError[],
  fallback = 'Check the highlighted fields and try again.',
): string {
  return issues[0]?.message ?? fallback;
}

/** All of them, one per field, for a form that highlights its own inputs. */
export function issuesByField(issues: readonly FieldError[]): Record<string, string> {
  const errors: Record<string, string> = {};
  for (const issue of issues) if (!(issue.field in errors)) errors[issue.field] = issue.message;
  return errors;
}

/* -------------------------------------------------------------- serialisers */

/** A CID only if the media layer would actually serve it. */
function cid(value: string | null | undefined): string | null {
  return publicMediaUrl(value) === null ? null : (value as string);
}

function iso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export interface ImageDto {
  cid: string | null;
  alt: string | null;
  width: number | null;
  height: number | null;
}

export function serialiseCategory(category: CategorySummary) {
  return {
    id: category.id,
    parentId: category.parentId,
    name: category.name,
    slug: category.slug,
    description: category.description,
    imageCid: cid(category.imageCid),
    position: category.position,
    productCount: category.productCount,
  };
}

/**
 * A product card.
 *
 * `soldCount` is deliberately absent, and so is `dealEndsAt` as a duration:
 * the app is forbidden from rendering a sold counter or a countdown, so the
 * wire format does not carry the first and sends the second as an instant the
 * app prints as a date. `isBestseller` and `isNewArrival` are the admin's own
 * flags and are passed through as flags, with no ranking language attached.
 */
export function serialiseProductSummary(product: ProductSummary) {
  return {
    id: product.id,
    sku: product.sku,
    name: product.name,
    slug: product.slug,
    categoryId: product.categoryId,
    categoryName: product.categoryName,
    categorySlug: product.categorySlug,
    priceKobo: product.priceKobo,
    compareAtKobo: product.compareAtKobo,
    discountPercent: product.discountPercent,
    isFeatured: product.isFeatured,
    isBestseller: product.isBestseller,
    isNewArrival: product.isNewArrival,
    requiresQuote: product.requiresQuote,
    tags: product.tags,
    ratingAvg: product.ratingAvg,
    ratingCount: product.ratingCount,
    availableQuantity: product.availableQuantity,
    variantCount: product.variantCount,
    /**
     * Null means a required variant is unresolved, and the app must not offer
     * a quick add. The rule is the server's: `getProductBySlug` sets it only
     * for a single-variant or variantless product that is in stock.
     */
    quickAddVariantId: product.quickAddVariantId,
    dealEndsAt: iso(product.dealEndsAt),
    image: {
      cid: cid(product.primaryImageCid),
      alt: product.primaryImageAlt,
      width: null,
      height: null,
    } satisfies ImageDto,
    inStock: product.inStock,
  };
}

function serialiseVariant(variant: ProductVariant) {
  return {
    id: variant.id,
    sku: variant.sku,
    name: variant.name,
    options: variant.options,
    image: { cid: cid(variant.imageCid), alt: variant.name },
    priceKobo: variant.priceKobo,
    compareAtKobo: variant.compareAtKobo,
    inStock: variant.inStock,
    availableQuantity: variant.availableQuantity,
  };
}

export function serialiseProductDetail(product: ProductDetail) {
  return {
    ...serialiseProductSummary(product),
    description: product.description,
    specifications: product.specifications,
    dimensions: product.dimensions,
    weightGrams: product.weightGrams,
    shippingInfo: product.shippingInfo,
    returnInfo: product.returnInfo,
    lowStock: product.lowStock,
    categoryPathSlugs: product.categoryPathSlugs,
    images: product.images.map((image) => ({
      cid: cid(image.cid),
      alt: image.altText,
      width: image.width,
      height: image.height,
    } satisfies ImageDto)),
    variants: product.variants.map(serialiseVariant),
    publishedAt: iso(product.publishedAt),
  };
}

function serialiseCartLine(line: CartLine) {
  return {
    itemId: line.itemId,
    productId: line.productId,
    variantId: line.variantId,
    productSlug: line.productSlug,
    productName: line.productName,
    variantName: line.variantName,
    sku: line.sku,
    imageCid: cid(line.imageCid),
    unitPriceKobo: line.unitPriceKobo,
    compareAtKobo: line.compareAtKobo,
    quantity: line.quantity,
    lineTotalKobo: line.lineTotalKobo,
    available: line.available,
    notice: line.notice,
    maxQuantity: line.maxQuantity,
    requiresQuote: line.requiresQuote,
  };
}

export function serialiseCart(cart: CartView) {
  return {
    cartId: cart.cartId,
    lines: cart.lines.map(serialiseCartLine),
    itemCount: cart.itemCount,
    subtotalKobo: cart.subtotalKobo,
    unavailable: cart.unavailable,
    hasQuoteOnlyItems: cart.hasQuoteOnlyItems,
  };
}

export function serialiseDeliveryZone(zone: DeliveryZone) {
  return {
    id: zone.id,
    name: zone.name,
    states: zone.states,
    feeKobo: zone.feeKobo,
    freeAboveKobo: zone.freeAboveKobo,
    minDays: zone.minDays,
    maxDays: zone.maxDays,
  };
}

export function serialiseAddress(address: SavedAddress) {
  return {
    id: address.id,
    fullName: address.fullName,
    phone: address.phone,
    street: address.street,
    area: address.area ?? null,
    city: address.city,
    state: address.state,
    postalCode: address.postalCode ?? null,
    country: address.country,
    isDefault: address.isDefault,
  };
}

/**
 * Payment and fulfilment state, each with its own label and explanation.
 *
 * Sent as a pair of labelled states rather than one "order status", because
 * conflating them is the defect the audit found on the web account screens and
 * the thing `src/lib/order-state.ts` exists to prevent. The labels come from
 * that module, so the app and the website say the same words.
 */
export function serialisePaymentState(state: PaymentState) {
  return { value: state, label: PAYMENT_STATE_LABELS[state], detail: PAYMENT_STATE_DETAILS[state] };
}

export function serialiseFulfilmentState(state: FulfilmentState) {
  return {
    value: state,
    label: FULFILMENT_STATE_LABELS[state],
    detail: FULFILMENT_STATE_DETAILS[state],
  };
}

export function serialiseOrderSummary(order: {
  orderNumber: string;
  paymentState: PaymentState;
  fulfilmentState: FulfilmentState;
  totalKobo: number;
  currency: string;
  placedAt: Date | string;
  estimatedFrom?: Date | string | null;
  estimatedTo?: Date | string | null;
  trackingNumber?: string | null;
  itemCount?: number | null;
  firstImageCid?: string | null;
}) {
  return {
    orderNumber: order.orderNumber,
    payment: serialisePaymentState(order.paymentState),
    fulfilment: serialiseFulfilmentState(order.fulfilmentState),
    totalKobo: order.totalKobo,
    currency: order.currency,
    placedAt: iso(order.placedAt),
    estimatedFrom: iso(order.estimatedFrom ?? null),
    estimatedTo: iso(order.estimatedTo ?? null),
    trackingNumber: order.trackingNumber ?? null,
    itemCount: order.itemCount ?? null,
    firstImageCid: cid(order.firstImageCid),
  };
}

export function serialiseOrder(order: OrderView) {
  return {
    orderNumber: order.orderNumber,
    payment: serialisePaymentState(order.paymentState),
    fulfilment: serialiseFulfilmentState(order.fulfilmentState),
    currency: order.currency,
    subtotalKobo: order.subtotalKobo,
    discountKobo: order.discountKobo,
    deliveryKobo: order.deliveryKobo,
    taxKobo: order.taxKobo,
    totalKobo: order.totalKobo,
    refundedKobo: order.refundedKobo,
    refundedAt: iso(order.refundedAt),
    promotionCode: order.promotionCode,
    contactName: order.contactName,
    contactEmail: order.contactEmail,
    contactPhone: order.contactPhone,
    deliveryAddress: order.deliveryAddress,
    deliveryZoneName: order.deliveryZoneName,
    estimatedFrom: iso(order.estimatedFrom),
    estimatedTo: iso(order.estimatedTo),
    trackingNumber: order.trackingNumber,
    notes: order.notes,
    placedAt: iso(order.placedAt),
    paidAt: iso(order.paidAt),
    cancelledAt: iso(order.cancelledAt),
    paymentExpiresAt: iso(order.paymentExpiresAt),
    /**
     * The receipt QR's token. Carried so the app can render the same QR the
     * PDF does, and nothing else: it grants the thin `/verify` view, never the
     * order itself (see `src/lib/order-grants.ts`).
     */
    verificationToken: order.verificationToken,
    items: order.items.map((item) => ({
      id: item.id,
      productId: item.productId,
      productSlug: item.productSlug,
      productName: item.productName,
      variantName: item.variantName,
      sku: item.sku,
      imageCid: cid(item.imageCid),
      unitPriceKobo: item.unitPriceKobo,
      quantity: item.quantity,
      lineTotalKobo: item.lineTotalKobo,
    })),
  };
}

/**
 * A payment attempt, as the app may see it.
 *
 * `redirectUrl` is omitted: it is returned once, by `POST
 * /orders/{n}/payment`, after `paymentRedirectTarget` has re-validated it.
 * Carrying it on every read would invite the app to cache a checkout URL and
 * re-open a stale attempt.
 *
 * `bankTransfer` would be the provider's own instruction set, passed through verbatim. Paystack's standard checkout issues none, so it is null in practice
 * because the app prints it and must not paraphrase account numbers.
 */
export function serialisePayment(payment: PaymentView) {
  return {
    attempt: payment.attempt,
    provider: payment.provider,
    state: serialisePaymentState(payment.state),
    amountKobo: payment.amountKobo,
    currency: payment.currency,
    bankTransfer: payment.bankTransfer,
    providerStatusDetail: payment.providerStatusDetail,
    expiresAt: iso(payment.expiresAt),
  };
}

export function serialiseUser(user: SessionUser) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    emailVerified: user.emailVerifiedAt !== null,
  };
}

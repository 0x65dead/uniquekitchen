/**
 * Reading one order back, for the customer's own order page.
 *
 * Everything returned is a snapshot taken when the order was placed — the
 * product names, SKUs and unit prices live on `order_items`, not on
 * `products`. A later rename or reprice in the catalogue must not rewrite
 * what somebody was charged, and this read deliberately does not join back to
 * the live catalogue to "correct" it.
 *
 * The only thing joined is the delivery zone's name, which is presentation
 * rather than money: the fee itself was frozen onto the order.
 */

import { koboFromDb } from '@/lib/money';
import type { FulfilmentState, PaymentState } from '@/lib/order-state';

import { query, queryMaybe, type Tx } from '@/lib/db';

/**
 * Where to read from.
 *
 * `findOrder` defaults to the pool, but `createOrder` needs to read the order
 * it has just inserted in order to queue its confirmation email inside the same
 * transaction — and from outside that transaction the row does not yet exist.
 * Passing the `Tx` makes the read see it.
 */
export type OrderReader = Pick<Tx, 'query' | 'queryMaybe'>;

const POOL: OrderReader = { query, queryMaybe };

export interface OrderAddress {
  fullName: string;
  phone: string;
  street: string;
  area?: string;
  city: string;
  state: string;
  postalCode?: string;
  country: string;
}

export interface OrderViewItem {
  id: string;
  productId: string | null;
  /**
   * The product's current slug, or null if the product has since been removed.
   *
   * Joined from the live catalogue rather than snapshotted, because it is a
   * route and not a fact about the purchase — the same category as the
   * delivery zone name above. Everything the customer was charged still comes
   * from `order_items`; this only decides whether the line is a link.
   */
  productSlug: string | null;
  productName: string;
  variantName: string | null;
  sku: string;
  imageCid: string | null;
  unitPriceKobo: number;
  quantity: number;
  lineTotalKobo: number;
}

export interface OrderView {
  id: string;
  orderNumber: string;
  userId: string | null;
  paymentState: PaymentState;
  fulfilmentState: FulfilmentState;
  currency: string;
  subtotalKobo: number;
  discountKobo: number;
  deliveryKobo: number;
  taxKobo: number;
  totalKobo: number;
  /**
   * Cumulative money returned, in kobo. Zero for every order that has not been
   * refunded, which is most of them.
   *
   * Read as a plain column rather than summed from `refunds` on the way past:
   * `server/refunds.ts` is the single writer of this figure and it maintains it
   * inside the transaction that settles each refund, so the column is the
   * answer and a sum here would be a second opinion that could disagree.
   */
  refundedKobo: number;
  /** When the refund became total. Null while only partially refunded. */
  refundedAt: Date | null;
  promotionCode: string | null;
  contactName: string;
  contactEmail: string | null;
  contactPhone: string;
  deliveryAddress: OrderAddress;
  deliveryZoneName: string | null;
  estimatedFrom: Date | null;
  estimatedTo: Date | null;
  trackingNumber: string | null;
  notes: string | null;
  placedAt: Date;
  paidAt: Date | null;
  cancelledAt: Date | null;
  paymentExpiresAt: Date | null;
  verificationToken: string;
  items: OrderViewItem[];
}

interface OrderRow {
  id: string;
  order_number: string;
  user_id: string | null;
  payment_state: PaymentState;
  fulfilment_state: FulfilmentState;
  currency: string;
  subtotal_kobo: string;
  discount_kobo: string;
  delivery_kobo: string;
  tax_kobo: string;
  total_kobo: string;
  refunded_kobo: string;
  refunded_at: Date | null;
  promotion_code: string | null;
  contact_name: string;
  guest_email: string | null;
  contact_phone: string;
  delivery_address: OrderAddress;
  delivery_zone_name: string | null;
  estimated_delivery_from: Date | null;
  estimated_delivery_to: Date | null;
  tracking_number: string | null;
  notes: string | null;
  placed_at: Date;
  paid_at: Date | null;
  cancelled_at: Date | null;
  payment_expires_at: Date | null;
  verification_token: string;
}

interface ItemRow {
  id: string;
  product_id: string | null;
  product_slug: string | null;
  product_name: string;
  variant_name: string | null;
  sku: string;
  image_cid: string | null;
  unit_price_kobo: string;
  quantity: number;
  line_total_kobo: string;
}

/**
 * The order and its lines.
 *
 * Returns null for an unknown number rather than throwing, so the caller can
 * answer a wrong number and an order somebody is not allowed to see the same
 * way — with a 404. A "this order exists but is not yours" page would confirm
 * which numbers are real.
 */
export async function findOrder(
  orderNumber: string,
  exec: OrderReader = POOL,
): Promise<OrderView | null> {
  const row = await exec.queryMaybe<OrderRow>(
    `SELECT o.id, o.order_number, o.user_id,
            o.payment_state::text AS payment_state,
            o.fulfilment_state::text AS fulfilment_state,
            o.currency, o.subtotal_kobo::text, o.discount_kobo::text,
            o.delivery_kobo::text, o.tax_kobo::text, o.total_kobo::text,
            o.refunded_kobo::text, o.refunded_at,
            o.promotion_code, o.contact_name, o.guest_email, o.contact_phone,
            o.delivery_address, z.name AS delivery_zone_name,
            o.estimated_delivery_from, o.estimated_delivery_to,
            o.tracking_number, o.notes, o.placed_at, o.paid_at, o.cancelled_at,
            o.payment_expires_at, o.verification_token
       FROM orders o
       LEFT JOIN delivery_zones z ON z.id = o.delivery_zone_id
      WHERE o.order_number = $1`,
    [orderNumber],
  );
  if (row === null) return null;

  const items = await exec.query<ItemRow>(
    `SELECT i.id, i.product_id, p.slug AS product_slug,
            i.product_name, i.variant_name, i.sku, i.image_cid,
            i.unit_price_kobo::text, i.quantity, i.line_total_kobo::text
       FROM order_items i
       LEFT JOIN products p ON p.id = i.product_id
      WHERE i.order_id = $1
      ORDER BY i.product_name, i.sku`,
    [row.id],
  );

  return {
    id: row.id,
    orderNumber: row.order_number,
    userId: row.user_id,
    paymentState: row.payment_state,
    fulfilmentState: row.fulfilment_state,
    currency: row.currency,
    subtotalKobo: koboFromDb(row.subtotal_kobo, 'order subtotal'),
    discountKobo: koboFromDb(row.discount_kobo, 'order discount'),
    deliveryKobo: koboFromDb(row.delivery_kobo, 'order delivery'),
    taxKobo: koboFromDb(row.tax_kobo, 'order tax'),
    totalKobo: koboFromDb(row.total_kobo, 'order total'),
    refundedKobo: koboFromDb(row.refunded_kobo, 'order refunded'),
    refundedAt: row.refunded_at,
    promotionCode: row.promotion_code,
    contactName: row.contact_name,
    contactEmail: row.guest_email,
    contactPhone: row.contact_phone,
    deliveryAddress: row.delivery_address,
    deliveryZoneName: row.delivery_zone_name,
    estimatedFrom: row.estimated_delivery_from,
    estimatedTo: row.estimated_delivery_to,
    trackingNumber: row.tracking_number,
    notes: row.notes,
    placedAt: row.placed_at,
    paidAt: row.paid_at,
    cancelledAt: row.cancelled_at,
    paymentExpiresAt: row.payment_expires_at,
    verificationToken: row.verification_token,
    items: items.map((item) => ({
      id: item.id,
      productId: item.product_id,
      productSlug: item.product_slug,
      productName: item.product_name,
      variantName: item.variant_name,
      sku: item.sku,
      imageCid: item.image_cid,
      unitPriceKobo: koboFromDb(item.unit_price_kobo, 'item unit price'),
      quantity: item.quantity,
      lineTotalKobo: koboFromDb(item.line_total_kobo, 'item line total'),
    })),
  };
}

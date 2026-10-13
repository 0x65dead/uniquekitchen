import { checkoutSchema } from '@/lib/validation';
import { saveAddress } from '@/server/addresses';
import { getCart } from '@/server/cart';
import { drainEmailsAfterResponse } from '@/server/email-drain';
import { grantOrderAccess } from '@/server/order-access';
import { createOrder } from '@/server/orders';
import { customerOrders } from '@/server/account';
import { readCatalogue } from '@/server/health';
import { koboFromDb } from '@/lib/money';
import { cartOwner, currentUser, ownerKey } from '@/server/session';
import {
  apiError,
  apiOk,
  firstIssueMessage,
  readJson,
  serialiseOrderSummary,
} from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** The signed-in customer's orders, newest first. */
export async function GET() {
  const user = await currentUser();
  if (!user) return apiError('UNAUTHENTICATED', 'Sign in to see your orders.');

  const rows = await readCatalogue([], () => customerOrders(user.id));

  return apiOk({
    orders: rows.map((row) =>
      serialiseOrderSummary({
        orderNumber: row.order_number,
        paymentState: row.payment_state,
        fulfilmentState: row.fulfilment_state,
        totalKobo: koboFromDb(row.total_kobo),
        currency: row.currency,
        placedAt: row.placed_at,
        estimatedFrom: row.estimated_delivery_from,
        estimatedTo: row.estimated_delivery_to,
        trackingNumber: row.tracking_number,
      }),
    ),
  });
}

/**
 * Place the order.
 *
 * Note what the body does NOT carry: no prices, no totals, no discount, no
 * delivery fee, no payment method, no order state. `checkoutSchema` has no
 * field for any of them, and `createOrder` re-derives every figure from the
 * catalogue, the promotion table and the delivery zone inside one transaction
 * that also reserves stock. There is no field a client could use to influence
 * what it is charged.
 *
 * The order is created *before* any payment is attempted, so a declined card
 * still leaves a real `UK-DDMMYYYY-N` number the customer can return to. That
 * ordering is the reason `paymentMethodId` is not accepted here.
 *
 * `grantOrderAccess` writes the signed `uk_orders` cookie, which the app's
 * CookieJar keeps — that is how a guest reaches the order it just placed. A
 * signed-in customer gets it too: it costs one cookie entry and keeps the
 * order reachable if the session expires mid-payment, which is exactly when
 * being locked out would cost the most.
 */
export async function POST(request: Request) {
  const parsed = await readJson(request, checkoutSchema);
  if (!parsed.ok) {
    return apiError('BAD_REQUEST', firstIssueMessage(parsed.errors), parsed.errors);
  }

  const [owner, user] = await Promise.all([cartOwner(), currentUser()]);
  const userId = user?.id ?? null;
  const cart = await getCart(owner);

  if (cart.cartId === null || cart.lines.length === 0) {
    return apiError('CONFLICT', 'Your cart is empty.');
  }

  const result = await createOrder({
    cartId: cart.cartId,
    userId,
    ownerKey: ownerKey(owner),
    contactName: parsed.data.contactName,
    contactEmail: parsed.data.contactEmail,
    contactPhone: parsed.data.contactPhone,
    deliveryAddress: parsed.data.deliveryAddress,
    promoCode: parsed.data.promoCode || null,
    notes: parsed.data.notes || null,
    idempotencyKey: parsed.data.idempotencyKey,
  });

  // A refusal nearly always means the cart changed under the customer, so the
  // app re-reads the cart and shows this wording against it.
  if (!result.ok) return apiError('CONFLICT', result.message);

  await grantOrderAccess(result.order.id);

  if (parsed.data.saveAddress && userId !== null) {
    try {
      await saveAddress(userId, parsed.data.deliveryAddress);
    } catch (error) {
      // The order is placed. Failing the response over the address book —
      // a convenience — would be a far worse outcome than a retyped address.
      console.error(`could not save address for order ${result.order.orderNumber}`, error);
    }
  }

  // Queued inside `createOrder`'s transaction; sent once this response is out.
  drainEmailsAfterResponse();

  return apiOk({
    orderNumber: result.order.orderNumber,
    totalKobo: result.order.totalKobo,
  });
}

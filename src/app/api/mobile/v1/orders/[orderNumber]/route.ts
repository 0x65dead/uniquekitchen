import { orderNumberSchema } from '@/lib/validation';
import { trackingProgress } from '@/lib/order-state';
import { canViewOrder, orderViewer } from '@/server/order-access';
import { findOrder } from '@/server/order-view';
import { latestPayment } from '@/server/payments';
import { paymentProviderConfig } from '@/lib/config';
import { apiError, apiOk, serialiseOrder, serialisePayment } from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * One order, with its timeline and its latest payment attempt.
 *
 * Access is re-checked here and not merely wherever the app got the number
 * from. Order numbers are sequential by design — `UK-19092026-3` follows from
 * `UK-19092026-2` — so an endpoint that trusted the number alone would be an
 * enumeration hole with a customer's address and phone number behind it. The
 * three ways in are the signed-in owner, staff, and the signed `uk_orders`
 * grant the app's CookieJar holds; knowing the number is not one of them.
 *
 * A wrong number and somebody else's order answer identically, because a
 * "this exists but is not yours" response would confirm which numbers are
 * real.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ orderNumber: string }> },
) {
  const { orderNumber } = await params;
  const parsed = orderNumberSchema.safeParse(orderNumber);
  if (!parsed.success) return apiError('NOT_FOUND', 'We could not find that order.');

  const [order, viewer] = await Promise.all([findOrder(parsed.data), orderViewer()]);
  if (!order || !canViewOrder(viewer, order)) {
    return apiError('NOT_FOUND', 'We could not find that order.');
  }

  const payments = paymentProviderConfig();
  const payment = payments.configured ? await latestPayment(order.orderNumber) : null;

  return apiOk({
    order: serialiseOrder(order),
    /**
     * The fulfilment timeline, from the same module the website renders.
     * Cancelled and returned orders get no progress bar — `trackingProgress`
     * decides that, not the app.
     */
    tracking: trackingProgress(order.fulfilmentState),
    payment: payment ? serialisePayment(payment) : null,
    /**
     * Whether online payment is even possible. False means the deployment has
     * no provider configured, and the app says the order is saved and gives the
     * number to quote — it does not show a dead "Pay now" button.
     */
    paymentConfigured: payments.configured,
  });
}

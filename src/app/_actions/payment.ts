'use server';

import { redirect } from 'next/navigation';

import { actionFailed, type ActionState } from '@/lib/action-state';
import { ninSchema } from '@/lib/validation';
import { hitRateLimit } from '@/server/rate-limit';
import { clientContext } from '@/server/session';
import { canViewOrder, orderViewer } from '@/server/order-access';
import { findOrder } from '@/server/order-view';
import { startPayment } from '@/server/payments';

/**
 * Hand the customer over to dLocal.
 *
 * The form posts an order number and, optionally, a preferred method. It posts
 * no amount — the amount comes from the order row, which was priced by the
 * server at checkout. There is deliberately no field a browser could use to
 * influence what is charged.
 *
 * Access is re-checked here, not merely on the page that rendered the form.
 * Order numbers are sequential, so a form action that trusted the number alone
 * would let anyone open a payment against a stranger's order.
 */
export async function beginPayment(
  _previous: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const orderNumber = String(formData.get('orderNumber') ?? '').trim();
  const methodId = String(formData.get('paymentMethodId') ?? '').trim();
  const nin = ninSchema.safeParse(String(formData.get('nin') ?? ''));
  if (!nin.success) return actionFailed('Enter your valid 11-digit NIN to continue with dLocal.');

  if (!orderNumber) return actionFailed('We could not tell which order to pay for.');

  const order = await findOrder(orderNumber);
  const viewer = await orderViewer();
  // Same wording for "no such order" and "not yours", so the response cannot
  // be used to discover which order numbers exist.
  if (!order || !canViewOrder(viewer, order)) {
    return actionFailed('We could not find that order.');
  }

  // Starting a provider payment can create a new dLocal attempt after a
  // previous one failed. Bound both dimensions after order authorization so
  // one order cannot drive unlimited provider calls and one source cannot
  // spread attempts across a large set of orders.
  const context = await clientContext();
  const [byOrder, byIp] = await Promise.all([
    hitRateLimit('payment-start-order', order.id, { limit: 10, windowSeconds: 3600 }),
    hitRateLimit('payment-start-ip', context.ipAddress ?? 'unknown', {
      limit: 30,
      windowSeconds: 3600,
    }),
  ]);
  if (!byOrder.allowed || !byIp.allowed) {
    return actionFailed('Too many payment attempts. Wait a little and try again, or contact support.');
  }

  const result = await startPayment({
    orderNumber,
    ...(methodId ? { paymentMethodId: methodId } : {}),
    nin: nin.data,
  });

  if (!result.ok) return actionFailed(result.message);

  const { redirectUrl } = result.payment;
  if (!redirectUrl) {
    // Every method we offer runs through dLocal's hosted page, so a missing
    // redirect means the provider answered in a shape we do not handle rather
    // than that the customer has nothing to do.
    return actionFailed(
      'The payment provider did not return a payment page. Please try again, or contact us with your order number.',
    );
  }

  redirect(redirectUrl);
}

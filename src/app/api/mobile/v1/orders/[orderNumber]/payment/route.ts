import { z } from 'zod';

import { ninSchema, orderNumberSchema } from '@/lib/validation';
import { customerCanActOnPayment, paymentMoneyArrived } from '@/lib/order-state';
import { canViewOrder, orderViewer } from '@/server/order-access';
import { findOrder } from '@/server/order-view';
import {
  paymentRedirectTarget,
  refreshPaymentStatusFromProvider,
  startPayment,
} from '@/server/payments';
import { hitRateLimit } from '@/server/rate-limit';
import { clientContext } from '@/server/session';
import { apiError, apiOk, firstIssueMessage, readJson, serialisePayment } from '@/server/mobile-api';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * dLocal payins methods this merchant has live for Nigeria, as verified in
 * `docs/DLOCAL-VERIFIED.md`. An empty id means "let dLocal show everything it
 * has enabled", which is the honest default — offering a method dLocal has not
 * enabled produces a rejected payment rather than a helpful error.
 *
 * dLocal Go takes no method id at all: its hosted checkout lists whatever the
 * account has live. For that provider the app shows no chooser, because a
 * chooser would be a promise the integration cannot keep.
 */
const PAYINS_METHODS = [
  { id: '', name: 'Show me every option', detail: 'dLocal lists the cards, transfers and wallets enabled for your account.' },
  { id: 'CARD', name: 'Debit or credit card', detail: 'Verve, Mastercard and Visa. Entered on dLocal’s secure page.' },
  { id: 'IO', name: 'Bank transfer', detail: 'dLocal issues the account details and confirms when the money lands.' },
] as const;

const startBody = z.object({
  paymentMethodId: z.string().trim().max(32).optional(),
  nin: ninSchema,
});

async function authorisedOrder(orderNumber: string) {
  const parsed = orderNumberSchema.safeParse(orderNumber);
  if (!parsed.success) return null;
  const [order, viewer] = await Promise.all([findOrder(parsed.data), orderViewer()]);
  if (!order || !canViewOrder(viewer, order)) return null;
  return order;
}

/**
 * What this order's payment currently is, confirmed with the provider where
 * possible.
 *
 * **This is what the app polls after a payment return, and it is the only
 * thing that decides what the app says.** A return from dLocal's hosted page
 * means the customer came back, not that money arrived: the state here moves
 * to PAID only when a verified webhook or a provider status lookup says so.
 * Until then the honest screen is "verifying", and the app shows exactly that.
 *
 * A provider that is down falls back to the last recorded state rather than
 * erroring, because "we are not sure yet" is both true and useful, and an
 * error page over somebody's money is not.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ orderNumber: string }> },
) {
  const { orderNumber } = await params;
  const order = await authorisedOrder(orderNumber);
  if (!order) return apiError('NOT_FOUND', 'We could not find that order.');

  const outcome = await refreshPaymentStatusFromProvider(order.orderNumber);
  const fresh = await findOrder(order.orderNumber);

  return apiOk({
    payment: outcome.payment ? serialisePayment(outcome.payment) : null,
    /** Re-read after the refresh: a webhook may have landed between the two. */
    paymentState: (fresh ?? order).paymentState,
    /** True once money has actually arrived. Never inferred from a redirect. */
    settled: paymentMoneyArrived((fresh ?? order).paymentState),
    methods: PAYINS_METHODS,
  });
}

/**
 * Open a payment attempt and hand back where to send the customer.
 *
 * The body carries a method and the NIN dLocal requires for Nigeria. It
 * carries no amount: the figure comes from the order row, which the server
 * priced at checkout. There is no field a client could use to change what is
 * charged, and none to change where the customer is sent — the redirect comes
 * from the provider's authenticated response and is re-validated by
 * `paymentRedirectTarget` before it leaves this handler.
 *
 * The app opens `redirectUrl` in a Chrome Custom Tab, never in a WebView it
 * owns: dLocal's page cannot be framed, and a third-party payment page must
 * not run anywhere near the session.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ orderNumber: string }> },
) {
  const { orderNumber } = await params;
  const order = await authorisedOrder(orderNumber);
  if (!order) return apiError('NOT_FOUND', 'We could not find that order.');

  if (paymentMoneyArrived(order.paymentState) || !customerCanActOnPayment(order.paymentState)) {
    return apiError('CONFLICT', 'There is nothing left to pay on this order.');
  }

  const parsed = await readJson(request, startBody);
  if (!parsed.ok) {
    return apiError(
      'BAD_REQUEST',
      firstIssueMessage(parsed.errors, 'Enter your valid 11-digit NIN to continue with dLocal.'),
      parsed.errors,
    );
  }

  // Both axes, after authorisation: one order must not drive unlimited
  // provider calls, and one source must not spread attempts across many
  // orders. Same limits as the web action.
  const context = await clientContext();
  const [byOrder, byIp] = await Promise.all([
    hitRateLimit('payment-start-order', order.id, { limit: 10, windowSeconds: 3600 }),
    hitRateLimit('payment-start-ip', context.ipAddress ?? 'unknown', {
      limit: 30,
      windowSeconds: 3600,
    }),
  ]);
  if (!byOrder.allowed || !byIp.allowed) {
    return apiError(
      'RATE_LIMITED',
      'Too many payment attempts. Wait a little and try again, or contact support.',
    );
  }

  const result = await startPayment({
    orderNumber: order.orderNumber,
    ...(parsed.data.paymentMethodId ? { paymentMethodId: parsed.data.paymentMethodId } : {}),
    nin: parsed.data.nin,
  });

  if (!result.ok) {
    // PROVIDER_AMBIGUOUS is deliberately not retried by the app: an attempt
    // whose outcome we never learned must not be re-sent, or the customer
    // could be charged twice. The server's message says to contact support.
    return apiError(
      result.reason === 'NOT_PAYABLE' ? 'CONFLICT' : 'UNAVAILABLE',
      result.message,
    );
  }

  const redirectUrl = paymentRedirectTarget(result.payment);
  if (!redirectUrl) {
    return apiError(
      'UNAVAILABLE',
      'The payment provider did not return a usable payment page. Please try again, or contact us with your order number.',
    );
  }

  return apiOk({
    redirectUrl,
    payment: serialisePayment(result.payment),
    reused: result.reused,
  });
}

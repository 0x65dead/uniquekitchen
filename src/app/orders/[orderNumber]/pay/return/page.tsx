import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';

import { formatNaira } from '@/lib/money';
import { isPaymentSettled } from '@/lib/order-state';
import { canViewOrder, orderViewer } from '@/server/order-access';
import { findOrder } from '@/server/order-view';
import { refreshPaymentFromProvider } from '@/server/payments';
import { isDatabaseConfigured } from '@/server/health';

import { AutoRefresh } from './AutoRefresh';
import styles from './page.module.css';

interface PageProps {
  params: Promise<{ orderNumber: string }>;
}

export const metadata: Metadata = {
  title: 'Confirming your payment',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

/**
 * Where the payment provider sends the customer back to.
 *
 * `success_url` for dLocal Go, `callback_url` for payins, and the same page for
 * both because the arrival means the same thing in both cases: nothing. Anyone
 * can type this URL, and both providers' documentation is explicit that the
 * redirect is not a payment result. So the first thing this page does is ask
 * the provider that opened the payment, server to server, what actually
 * happened — routed from `payments.provider` by `refreshPaymentFromProvider` —
 * and the answer it renders is the row that call wrote.
 *
 * The notification webhook usually wins the race and this call finds the work
 * already done. That is the intended outcome, not a wasted call: it means a
 * customer whose browser was closed mid-payment and a customer staring at this
 * page both end up with the same truthful record.
 */
export default async function PaymentReturnPage({ params }: PageProps) {
  if (!isDatabaseConfigured()) notFound();

  const { orderNumber } = await params;
  const order = await findOrder(orderNumber);
  if (order === null) notFound();

  const viewer = await orderViewer();
  if (!canViewOrder(viewer, order)) notFound();

  const orderHref = `/orders/${encodeURIComponent(order.orderNumber)}`;
  const payment = await refreshPaymentFromProvider(order.orderNumber);

  // Settled either way: the order page is the better place to be. It carries
  // the receipt, the delivery estimate and the retry button.
  if (payment === null || isPaymentSettled(payment.state)) {
    redirect(orderHref);
  }

  const transfer = payment.state === 'AWAITING_TRANSFER';

  return (
    <div className="uk-container uk-container--narrow">
      <div className={styles.wrap}>
        <span className={styles.spinner} aria-hidden="true" />

        <h1 className={styles.title}>
          {transfer ? 'Waiting for your transfer' : 'Confirming your payment'}
        </h1>

        <p className={styles.body}>
          {transfer ? (
            <>
              We are watching for {formatNaira(order.totalKobo)} to arrive from your bank. Transfers
              usually clear in a few minutes, but can take longer at busy times.
            </>
          ) : (
            <>
              The payment provider has your payment of {formatNaira(order.totalKobo)} and has not
              finished confirming it. This page updates itself — there is no need to reload.
            </>
          )}
        </p>

        <p className={styles.reference}>
          Order <span className="uk-reference">{order.orderNumber}</span>
        </p>

        <p className={styles.safe}>
          Your order is saved under that number whatever happens next. You can leave this page and
          come back to it.
        </p>

        <Link className="uk-button uk-button--secondary" href={orderHref}>
          View your order
        </Link>
      </div>

      {/* Polls the server, which re-runs the provider call above. */}
      <AutoRefresh intervalMs={6000} maxChecks={20} />
    </div>
  );
}

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';

import { paymentProviderConfig, paymentProviderLabel } from '@/lib/config';
import { formatNaira } from '@/lib/money';
import { customerCanActOnPayment, paymentMoneyArrived } from '@/lib/order-state';
import { canViewOrder, orderViewer } from '@/server/order-access';
import { findOrder } from '@/server/order-view';
import { latestPayment, paymentRedirectTarget } from '@/server/payments';
import { isDatabaseConfigured } from '@/server/health';

import { PayForm } from './PayForm';
import styles from './page.module.css';

interface PageProps {
  params: Promise<{ orderNumber: string }>;
}

export const metadata: Metadata = {
  title: 'Pay for your order',
  robots: { index: false, follow: false },
};

/** Never cached: the order may have been paid in another tab a second ago. */
export const dynamic = 'force-dynamic';

/**
 * The methods dLocal payins has enabled for Nigeria, as verified in
 * `docs/DLOCAL-VERIFIED.md`. Offering a method dLocal has not enabled for the
 * merchant produces a rejected payment, not a helpful error, so this list is
 * short on purpose — "Every method" lets dLocal show whatever is actually live.
 *
 * payins only. dLocal Go takes no `payment_method_id`: its hosted checkout
 * lists whatever the merchant account has live, and a chooser here would be a
 * promise this integration cannot keep. The form drops the fieldset when the
 * list is empty rather than offering a choice that is not sent.
 */
const PAYINS_METHODS = [
  {
    id: '',
    name: 'Show me every option',
    detail: 'dLocal lists the cards, transfers and wallets enabled for your account.',
  },
  {
    id: 'CARD',
    name: 'Debit or credit card',
    detail: 'Verve, Mastercard and Visa. Entered on dLocal’s secure page.',
  },
  {
    id: 'IO',
    name: 'Bank transfer',
    detail: 'dLocal issues the account details and confirms when the money lands.',
  },
] as const;

export default async function PayPage({ params }: PageProps) {
  if (!isDatabaseConfigured()) notFound();

  const { orderNumber } = await params;
  const order = await findOrder(orderNumber);
  if (order === null) notFound();

  const viewer = await orderViewer();
  if (!canViewOrder(viewer, order)) notFound();

  const orderHref = `/orders/${encodeURIComponent(order.orderNumber)}`;

  // Nothing to do here. Sending them back is kinder than rendering a pay
  // button that would be refused.
  if (paymentMoneyArrived(order.paymentState) || !customerCanActOnPayment(order.paymentState)) {
    redirect(orderHref);
  }

  const payments = paymentProviderConfig();
  const providerLabel = paymentProviderLabel(payments.provider);
  const existing = payments.configured ? await latestPayment(order.orderNumber) : null;
  // A resumable attempt needs somewhere to resume *to*, and that target is
  // re-validated here rather than taken from the row on trust.
  const resumeUrl = existing ? paymentRedirectTarget(existing) : null;
  const resumable =
    existing && resumeUrl && ['PENDING', 'PROCESSING'].includes(existing.state) ? existing : null;

  return (
    <div className="uk-container uk-container--narrow">
      <nav className={styles.crumbs} aria-label="Breadcrumb">
        <Link href={orderHref}>← Back to order {order.orderNumber}</Link>
      </nav>

      <header className={styles.header}>
        <p className="uk-eyebrow">Payment</p>
        <h1 className={styles.title}>Pay {formatNaira(order.totalKobo)}</h1>
        <p className={styles.sub}>
          for order <span className="uk-reference">{order.orderNumber}</span>
        </p>
      </header>

      {!payments.configured ? (
        <section className={`uk-card ${styles.panel}`}>
          <h2 className={styles.panelTitle}>Online payment is not available yet</h2>
          <p className={styles.body}>
            This server has no payment provider configured, so there is nothing for us to send you
            to. Your order is saved and keeps its number — contact us with{' '}
            <span className="uk-reference">{order.orderNumber}</span> and we will take it from
            there.
          </p>
          <Link className="uk-button uk-button--secondary" href={orderHref}>
            Back to your order
          </Link>
        </section>
      ) : (
        <>
          {resumable ? (
            <section className={`uk-card ${styles.resume}`}>
              <h2 className={styles.panelTitle}>You have a payment in progress</h2>
              <p className={styles.body}>
                We already opened a payment for this order. Continuing it is safer than starting a
                second one — you can only ever be charged once.
              </p>
              <a className="uk-button uk-button--brass" href={resumeUrl ?? orderHref}>
                Continue payment
              </a>
            </section>
          ) : null}

          <PayForm
            orderNumber={order.orderNumber}
            amountLabel={formatNaira(order.totalKobo)}
            methods={payments.provider === 'dlocal' ? [...PAYINS_METHODS] : []}
            environment={payments.environment}
            providerLabel={providerLabel}
          />
        </>
      )}

      <p className={styles.assurance}>
        Card details are entered on {providerLabel}’s secure page and never reach Unique Kitchen. We
        record your payment only when {providerLabel} confirms it to our server — not when your
        browser returns.
      </p>
    </div>
  );
}

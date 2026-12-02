import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { sessionSecret } from '@/lib/config';
import { formatNaira } from '@/lib/money';
import { isPaymentSettled, PAYMENT_STATE_LABELS } from '@/lib/order-state';
import {
  singlePaymentReturnToken,
  verifyPaymentReturnToken,
} from '@/lib/payment-return-token';
import { canViewOrder, orderViewer } from '@/server/order-access';
import { findOrder } from '@/server/order-view';
import {
  latestPayment,
  refreshPaymentStatusFromProvider,
  type PaymentView,
} from '@/server/payments';
import { isDatabaseConfigured } from '@/server/health';

import { AutoRefresh } from './AutoRefresh';
import styles from './page.module.css';

interface PageProps {
  params: Promise<{ orderNumber: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export const metadata: Metadata = {
  title: 'Confirming your payment',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export const dynamic = 'force-dynamic';

/**
 * A return request is not proof that an order exists or belongs to this
 * browser. Missing/invalid access, unavailable storage, and unknown orders
 * deliberately share one response so the page neither 404s on a provider
 * redirect nor becomes an order-number enumeration oracle.
 */
function UnverifiedReturnState() {
  return (
    <div className="uk-container uk-container--narrow">
      <div className={styles.wrap} role="status" aria-live="polite">
        <h1 className={styles.title}>We couldn’t verify this payment return</h1>
        <p className={styles.body}>
          This page has not confirmed your payment status. Please reopen the order link from your
          confirmation, or contact support before trying to pay again.
        </p>
        <Link className="uk-button uk-button--secondary" href="/">
          Return to the shop
        </Link>
      </div>
    </div>
  );
}

/** A scoped return link can reveal payment status, never the private order view. */
function ScopedPaymentStatus({
  payment,
  verificationAvailable,
  orderHref,
}: {
  payment: PaymentView;
  verificationAvailable: boolean;
  orderHref?: string;
}) {
  let title: string;
  let body: string;

  if (!verificationAvailable) {
    title = 'Payment verification temporarily unavailable';
    body = `We couldn’t verify your payment with the provider. The last recorded state is ${PAYMENT_STATE_LABELS[payment.state].toLowerCase()}. No new payment was started; please don’t pay again while we check.`;
  } else {
    switch (payment.state) {
      case 'PAID':
        title = 'Payment confirmed';
        body = 'The payment provider has confirmed this payment and the result has been saved.';
        break;
      case 'AWAITING_TRANSFER':
        title = 'Waiting for your transfer';
        body =
          'The bank transfer is still awaiting confirmation. Please do not pay again while this check is in progress.';
        break;
      case 'FAILED':
      case 'CANCELLED':
      case 'EXPIRED':
        title = 'Payment not confirmed';
        body =
          `The latest recorded status is ${PAYMENT_STATE_LABELS[payment.state].toLowerCase()}. If you completed a transfer, contact support before trying to pay again.`;
        break;
      case 'REFUNDED':
        title = 'Payment refunded';
        body = 'The recorded payment status is refunded. Contact support if you need help with this order.';
        break;
      case 'PARTIALLY_REFUNDED':
        title = 'Payment status updated';
        body = 'A partial refund is recorded for this payment. Contact support if you need help with this order.';
        break;
      case 'PENDING':
      case 'PROCESSING':
        title = 'Confirming your payment';
        body =
          'We’re checking your payment with the provider. Please don’t pay again while this check is in progress.';
        break;
    }
  }

  return (
    <div className="uk-container uk-container--narrow">
      <div className={styles.wrap} role="status" aria-live="polite">
        {!verificationAvailable ||
        payment.state === 'PENDING' ||
        payment.state === 'PROCESSING' ||
        payment.state === 'AWAITING_TRANSFER' ? (
          <span className={styles.spinner} aria-hidden="true" />
        ) : null}
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.body}>{body}</p>
        <p className={styles.reference}>
          Order <span className="uk-reference">{payment.orderNumber}</span>
        </p>
        <p className={styles.reference}>{formatNaira(payment.amountKobo)}</p>
        <Link className="uk-button uk-button--secondary" href={orderHref ?? '/'}>
          {orderHref ? 'View your order' : 'Return to the shop'}
        </Link>
      </div>
      {payment.state === 'PENDING' ||
      payment.state === 'PROCESSING' ||
      payment.state === 'AWAITING_TRANSFER' ? (
        <AutoRefresh intervalMs={6000} maxChecks={20} />
      ) : null}
    </div>
  );
}

/**
 * Where the payment provider sends the customer back to.
 *
 * Redirect parameters never decide payment state. A signed, expiring return
 * capability may authorize only the status of its exact stored payment attempt;
 * the normal session/order grant is still required for full order details. Both
 * paths ask the stored payment's provider server-to-server and render persisted
 * state. The token is purpose-separated from receipt verification credentials
 * and is excluded from referrers by the page's Referrer-Policy.
 */
export default async function PaymentReturnPage({ params, searchParams }: PageProps) {
  const { orderNumber } = await params;
  const query = await searchParams;

  if (!isDatabaseConfigured() || !orderNumber) return <UnverifiedReturnState />;

  let order: Awaited<ReturnType<typeof findOrder>>;
  try {
    order = await findOrder(orderNumber);
  } catch {
    return <UnverifiedReturnState />;
  }
  if (order === null) return <UnverifiedReturnState />;

  let fullOrderAccess = false;
  try {
    fullOrderAccess = canViewOrder(await orderViewer(), order);
  } catch {
    // A broken/absent session must not become permission to read an order.
    fullOrderAccess = false;
  }

  if (!fullOrderAccess) {
    const token = singlePaymentReturnToken(query.rt);
    if (token === null) return <UnverifiedReturnState />;

    // The try/catch guards the data calls only; the JSX is built from the
    // resulting value afterwards. Constructing an element inside the try
    // would not catch its render errors anyway (elements render later),
    // which is what the error-boundaries lint rule enforces.
    let scoped: {
      payment: NonNullable<
        Awaited<ReturnType<typeof refreshPaymentStatusFromProvider>>['payment']
      >;
      answered: boolean;
    } | null = null;
    try {
      const attempt = await latestPayment(order.orderNumber);
      if (
        attempt !== null &&
        attempt.orderId === order.id &&
        verifyPaymentReturnToken(token, order.id, attempt.id, sessionSecret())
      ) {
        // Refresh the specific attempt that was signed into the capability, not
        // whichever payment may have been opened later in another browser tab.
        const refresh = await refreshPaymentStatusFromProvider(order.orderNumber, attempt.id);
        const payment = refresh.payment;
        if (payment !== null && payment.id === attempt.id && payment.orderId === order.id) {
          scoped = { payment, answered: refresh.answered };
        }
      }
    } catch {
      scoped = null;
    }
    if (scoped === null) return <UnverifiedReturnState />;
    return (
      <ScopedPaymentStatus payment={scoped.payment} verificationAvailable={scoped.answered} />
    );
  }

  const orderHref = `/orders/${encodeURIComponent(order.orderNumber)}`;
  let refresh: Awaited<ReturnType<typeof refreshPaymentStatusFromProvider>>;
  try {
    refresh = await refreshPaymentStatusFromProvider(order.orderNumber);
  } catch {
    return <UnverifiedReturnState />;
  }
  const payment = refresh.payment;

  // Only an already-authorised viewer is sent to the full order page.
  if (
    payment === null ||
    (refresh.answered &&
      isPaymentSettled(payment.state) &&
      payment.state !== 'AWAITING_TRANSFER')
  ) {
    redirect(orderHref);
  }
  if (!refresh.answered) {
    if (payment === null) return <UnverifiedReturnState />;
    return (
      <ScopedPaymentStatus
        payment={payment}
        verificationAvailable={false}
        orderHref={orderHref}
      />
    );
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
              We’re checking your payment with the provider. Please don’t pay again while this check
              is in progress.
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

      <AutoRefresh intervalMs={6000} maxChecks={20} />
    </div>
  );
}

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { ProductImage } from '@/components/ProductImage';
import { dlocalConfig } from '@/lib/config';
import { formatDate, formatDateTime, formatRemaining } from '@/lib/dates';
import { formatNaira } from '@/lib/money';
import {
  customerCanActOnPayment,
  FULFILMENT_STATE_DETAILS,
  FULFILMENT_STATE_LABELS,
  FULFILMENT_STATE_TONES,
  PAYMENT_STATE_DETAILS,
  PAYMENT_STATE_LABELS,
  PAYMENT_STATE_TONES,
  paymentMoneyArrived,
  trackingProgress,
  type PaymentState,
  type StateTone,
} from '@/lib/order-state';
import { canViewOrder, orderViewer } from '@/server/order-access';
import { findOrder, type OrderView } from '@/server/order-view';
import { isDatabaseConfigured } from '@/server/health';

import styles from './page.module.css';

interface PageProps {
  params: Promise<{ orderNumber: string }>;
}

export const metadata: Metadata = {
  title: 'Your order',
  // An order page carries a name, a phone number and a delivery address.
  robots: { index: false, follow: false },
};

/** Payment state changes under the customer while they sit here. Never cached. */
export const dynamic = 'force-dynamic';

/**
 * What the payment button says. PROCESSING and AWAITING_TRANSFER get "Continue"
 * rather than "Try again", because a payment is already open and the link
 * resumes it — promising a retry there would be a lie about what the button does.
 */
const PAY_LABEL: Partial<Record<PaymentState, string>> = {
  PENDING: 'Pay now',
  PROCESSING: 'Continue your payment',
  AWAITING_TRANSFER: 'See your transfer details',
};

const TONE_CLASS: Record<StateTone, string> = {
  neutral: 'uk-badge',
  progress: 'uk-badge uk-badge--info',
  positive: 'uk-badge uk-badge--success',
  warning: 'uk-badge uk-badge--warning',
  negative: 'uk-badge uk-badge--danger',
};

export default async function OrderPage({ params }: PageProps) {
  const { orderNumber } = await params;
  if (!isDatabaseConfigured()) notFound();

  const order = await findOrder(decodeURIComponent(orderNumber));
  if (order === null) notFound();

  // Unknown number and not-your-order produce the same 404 on purpose. Order
  // numbers are sequential by design, so a "not yours" page would confirm
  // which numbers exist and turn the sequence into an index of real customers.
  const viewer = await orderViewer();
  if (!canViewOrder(viewer, order)) notFound();

  return (
    <div className="uk-container uk-section">
      <OrderHeader order={order} />
      <div className={styles.layout}>
        <div className={styles.main}>
          <PaymentPanel order={order} />
          <ProgressPanel order={order} />
          <ItemsPanel order={order} />
        </div>
        <aside className={styles.side}>
          <TotalsPanel order={order} />
          <DeliveryPanel order={order} />
          <HelpPanel order={order} />
        </aside>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------------- header -- */

function OrderHeader({ order }: { order: OrderView }) {
  const paid = paymentMoneyArrived(order.paymentState);
  return (
    <header className={styles.header}>
      <p className="uk-eyebrow">{paid ? 'Order confirmed' : 'Order placed'}</p>
      <h1 className={styles.title}>
        <span className="uk-visually-hidden">Order </span>
        <span className="uk-reference">{order.orderNumber}</span>
      </h1>
      <p className={styles.placed}>
        Placed {formatDateTime(order.placedAt)}
        {order.paidAt ? ` · Paid ${formatDateTime(order.paidAt)}` : null}
      </p>
      <p className={styles.keep}>
        Keep this number. It is how we find your order on the phone, in an email, or at the door.
      </p>
    </header>
  );
}

/* ---------------------------------------------------------------- payment -- */

/**
 * What the customer has to do about money, if anything.
 *
 * This is the first panel because on the most common arrival — straight from
 * checkout, nothing paid yet — it is the only thing on the page that matters.
 * Once payment has landed it becomes a one-line receipt and the order's
 * progress takes the top of the page instead.
 */
function PaymentPanel({ order }: { order: OrderView }) {
  const tone = PAYMENT_STATE_TONES[order.paymentState];
  const canRetry = customerCanActOnPayment(order.paymentState);
  const dlocal = dlocalConfig();
  const deadline = order.paymentExpiresAt;
  const expiring = canRetry && deadline !== null && deadline.getTime() > Date.now();

  return (
    <section className={`uk-card ${styles.panel}`} aria-labelledby="payment-heading">
      <div className={styles.panelHead}>
        <h2 id="payment-heading" className={styles.panelTitle}>
          Payment
        </h2>
        <span className={TONE_CLASS[tone]}>{PAYMENT_STATE_LABELS[order.paymentState]}</span>
      </div>

      <p className={styles.detail}>{PAYMENT_STATE_DETAILS[order.paymentState]}</p>

      {expiring ? (
        <p className={styles.deadline}>
          Your items are held for {formatRemaining(deadline)}. After that they go back on sale.
        </p>
      ) : null}

      {canRetry ? (
        dlocal.configured ? (
          <div className={styles.actions}>
            <Link
              className="uk-button uk-button--lg uk-button--block"
              href={`/orders/${encodeURIComponent(order.orderNumber)}/pay`}
            >
              {PAY_LABEL[order.paymentState] ?? 'Try payment again'}
            </Link>
            <p className="uk-hint">
              You pay {formatNaira(order.totalKobo)} through dLocal. Card details are entered on
              their secure page and never reach Unique Kitchen.
            </p>
          </div>
        ) : (
          // Honest configuration state, not a dead button. An operator sees
          // exactly which credentials are missing in the admin health panel.
          <p className={styles.unconfigured}>
            Online payment is not configured on this installation yet, so this order cannot be paid
            from the website. Your order is saved under {order.orderNumber} and nothing has been
            charged — contact us on the number below and we will take it from here.
          </p>
        )
      ) : null}
    </section>
  );
}

/* --------------------------------------------------------------- progress -- */

function ProgressPanel({ order }: { order: OrderView }) {
  const { steps, offLadder } = trackingProgress(order.fulfilmentState);
  const tone = FULFILMENT_STATE_TONES[order.fulfilmentState];

  return (
    <section className={`uk-card ${styles.panel}`} aria-labelledby="progress-heading">
      <div className={styles.panelHead}>
        <h2 id="progress-heading" className={styles.panelTitle}>
          Progress
        </h2>
        <span className={TONE_CLASS[tone]}>{FULFILMENT_STATE_LABELS[order.fulfilmentState]}</span>
      </div>

      <p className={styles.detail}>{FULFILMENT_STATE_DETAILS[order.fulfilmentState]}</p>

      {offLadder ? null : (
        <ol className={styles.ladder}>
          {steps.map((step) => (
            <li
              key={step.state}
              className={styles.step}
              data-done={step.done ? 'true' : undefined}
              data-current={step.current ? 'true' : undefined}
              aria-current={step.current ? 'step' : undefined}
            >
              <span className={styles.stepDot} aria-hidden="true" />
              <span className={styles.stepLabel}>{step.label}</span>
              {step.current ? <span className="uk-visually-hidden"> — current step</span> : null}
            </li>
          ))}
        </ol>
      )}

      {order.trackingNumber ? (
        <p className={styles.tracking}>
          Tracking number <span className="uk-reference">{order.trackingNumber}</span>
        </p>
      ) : null}

      {order.estimatedFrom && order.estimatedTo ? (
        <p className={styles.eta}>
          Estimated arrival {formatDate(order.estimatedFrom)} – {formatDate(order.estimatedTo)}
        </p>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------ items -- */

function ItemsPanel({ order }: { order: OrderView }) {
  return (
    <section className={`uk-card ${styles.panel}`} aria-labelledby="items-heading">
      <h2 id="items-heading" className={styles.panelTitle}>
        {order.items.length === 1 ? '1 item' : `${order.items.length} items`}
      </h2>

      <ul className={styles.items}>
        {order.items.map((item) => (
          <li key={item.id} className={styles.item}>
            <div className={styles.thumb}>
              <ProductImage cid={item.imageCid} alt="" seed={item.productName} sizes="4rem" />
            </div>
            <div className={styles.itemBody}>
              {/* An item whose product was since deleted keeps its name and price
                  from the snapshot on order_items, but has nowhere to link to. */}
              <p className={styles.itemName}>
                {item.productSlug ? (
                  <Link href={`/p/${item.productSlug}`}>{item.productName}</Link>
                ) : (
                  item.productName
                )}
              </p>
              <p className={styles.itemMeta}>
                {item.variantName ? `${item.variantName} · ` : null}
                <span className="uk-reference">{item.sku}</span>
              </p>
              <p className={styles.itemMeta}>
                {item.quantity} × {formatNaira(item.unitPriceKobo)}
              </p>
            </div>
            <p className={`uk-numeric ${styles.itemTotal}`}>{formatNaira(item.lineTotalKobo)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ----------------------------------------------------------------- totals -- */

function TotalsPanel({ order }: { order: OrderView }) {
  return (
    <section className={`uk-card ${styles.panel}`} aria-labelledby="totals-heading">
      <h2 id="totals-heading" className={styles.panelTitle}>
        Total
      </h2>
      <dl className={styles.totals}>
        <Row label="Subtotal" value={formatNaira(order.subtotalKobo)} />
        {order.discountKobo > 0 ? (
          <Row
            label={order.promotionCode ? `Discount (${order.promotionCode})` : 'Discount'}
            value={`−${formatNaira(order.discountKobo)}`}
            tone="save"
          />
        ) : null}
        <Row
          label="Delivery"
          value={order.deliveryKobo === 0 ? 'Free' : formatNaira(order.deliveryKobo)}
        />
        {order.taxKobo > 0 ? <Row label="Tax" value={formatNaira(order.taxKobo)} /> : null}
        <Row label="Total" value={formatNaira(order.totalKobo)} tone="total" />
      </dl>
    </section>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone?: 'save' | 'total' }) {
  return (
    <div className={styles.totalRow} data-tone={tone}>
      <dt>{label}</dt>
      <dd className="uk-numeric">{value}</dd>
    </div>
  );
}

/* --------------------------------------------------------------- delivery -- */

function DeliveryPanel({ order }: { order: OrderView }) {
  const a = order.deliveryAddress;
  return (
    <section className={`uk-card ${styles.panel}`} aria-labelledby="delivery-heading">
      <h2 id="delivery-heading" className={styles.panelTitle}>
        Delivering to
      </h2>
      <address className={styles.address}>
        <span className={styles.addressName}>{a.fullName}</span>
        <span>{a.street}</span>
        {a.area ? <span>{a.area}</span> : null}
        <span>
          {a.city}, {a.state}
          {a.postalCode ? ` ${a.postalCode}` : null}
        </span>
        <span>{a.phone}</span>
      </address>
      {order.deliveryZoneName ? (
        <p className="uk-hint">Delivery zone: {order.deliveryZoneName}</p>
      ) : null}
      {order.notes ? (
        <>
          <h3 className={styles.subTitle}>Your note</h3>
          <p className={styles.note}>{order.notes}</p>
        </>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------- help -- */

function HelpPanel({ order }: { order: OrderView }) {
  return (
    <section className={`uk-card ${styles.panel}`} aria-labelledby="help-heading">
      <h2 id="help-heading" className={styles.panelTitle}>
        Need help?
      </h2>
      <p className={styles.detail}>
        Quote <span className="uk-reference">{order.orderNumber}</span> and we can find this order
        straight away.
      </p>
      <p className={styles.contact}>
        {order.contactEmail ? <span>{order.contactEmail}</span> : null}
        <span>{order.contactPhone}</span>
      </p>
      <Link className="uk-button uk-button--ghost uk-button--block" href="/shop">
        Continue shopping
      </Link>
    </section>
  );
}

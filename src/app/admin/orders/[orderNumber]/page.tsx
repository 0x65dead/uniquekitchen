/**
 * One order, at the desk.
 *
 * This is the page a staff member has open while they are on the phone to a
 * customer, so it answers the questions that get asked in that order: who is
 * this, what did they buy, did they pay, where is it going, and what has
 * happened to it so far. The transition form is last because it is the thing
 * you do *after* reading the rest.
 *
 * The timeline is the part that matters most and is easiest to undervalue.
 * Every fulfilment change writes an `order_events` row naming the actor, so
 * "who cancelled this and what did they say about it" has an answer that does
 * not depend on anyone remembering. It renders `actorName`, never `actor_id` —
 * a uuid in a history column is a fact nobody can act on.
 *
 * Authorisation is the admin layout's job (`requireStaff()` before any child
 * renders) and the action's job again on submit. This page does not re-check,
 * because it cannot be reached without the layout and it cannot write anything.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import FulfilmentForm from '@/components/FulfilmentForm';
import RefundForm from '@/components/RefundForm';
import { badgeClass } from '@/lib/badge';
import { formatDateTime } from '@/lib/dates';
import { formatNaira } from '@/lib/money';
import { normaliseOrderNumber } from '@/lib/order-number';
import {
  allowedFulfilmentTargets,
  FULFILMENT_STATE_DETAILS,
  FULFILMENT_STATE_LABELS,
  FULFILMENT_STATE_TONES,
  PAYMENT_STATE_DETAILS,
  PAYMENT_STATE_LABELS,
  PAYMENT_STATE_TONES,
  type StateTone,
} from '@/lib/order-state';
import type { RefundStatus } from '@/server/paystack/refunds';
import { isDatabaseConfigured } from '@/server/health';
import { orderTimeline } from '@/server/order-events';
import { findOrder, type OrderAddress } from '@/server/order-view';
import { refundCeilingFor, refundsForOrder } from '@/server/refunds';

import styles from './page.module.css';

interface PageProps {
  params: Promise<{ orderNumber: string }>;
}

/** Staff are looking at live state. Nothing here may be served from a cache. */
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Order',
  robots: { index: false, follow: false },
};

function addressLines(address: OrderAddress): string[] {
  return [
    address.fullName,
    address.street,
    address.area ?? '',
    `${address.city}, ${address.state}`,
    address.postalCode ?? '',
    address.country,
  ].filter((line) => line.trim() !== '');
}

/**
 * Refund status, in the desk's words.
 *
 * Deliberately not the provider's vocabulary verbatim. "SUCCESS" on a refund means
 * Paystack accepted and sent it, which is not the same as the customer having
 * the money — so it reads "Sent", and the pending case says what is being
 * waited on rather than just "Pending".
 */
const REFUND_STATUS_LABELS: Record<RefundStatus, string> = {
  PENDING: 'With Paystack',
  SUCCESS: 'Sent',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
};

const REFUND_STATUS_TONES: Record<RefundStatus, StateTone> = {
  PENDING: 'progress',
  SUCCESS: 'positive',
  REJECTED: 'negative',
  CANCELLED: 'neutral',
};

export default async function AdminOrderPage({ params }: PageProps) {
  const { orderNumber: raw } = await params;

  if (!isDatabaseConfigured()) notFound();

  const orderNumber = normaliseOrderNumber(decodeURIComponent(raw));
  if (orderNumber === null) notFound();

  const order = await findOrder(orderNumber);
  if (order === null) notFound();

  // The audit trail is a separate read and a slow one relative to the order
  // itself, so it is not awaited before the order is known to exist. The three
  // reads below are independent of each other, so they go out together.
  const [timeline, refunds, receivedKobo] = await Promise.all([
    orderTimeline(order.id),
    refundsForOrder(order.orderNumber),
    refundCeilingFor(order.orderNumber),
  ]);

  // The same arithmetic `reserveRefund` does, so the form offers exactly what
  // the server will accept. `receivedKobo` is money actually taken — an order
  // paid twice can be refunded twice over, and its own total would understate
  // the ceiling.
  const remainingRefundable = Math.max(0, receivedKobo - order.refundedKobo);
  const refundPending = refunds.some((refund) => refund.status === 'PENDING');
  // Refunds only exist against money that arrived. Before that the section
  // would be a form nobody can submit, so it is not rendered at all.
  const refundable = order.paymentState === 'PAID'
    || order.paymentState === 'PARTIALLY_REFUNDED'
    || order.paymentState === 'REFUNDED';

  const allowed = allowedFulfilmentTargets(order.fulfilmentState, order.paymentState);
  const address = order.deliveryAddress;

  return (
    <div className={styles.page}>
      <nav className={styles.breadcrumb} aria-label="Breadcrumb">
        <Link href="/admin/orders">Orders</Link>
        <span aria-hidden="true">/</span>
        <span>{order.orderNumber}</span>
      </nav>

      <header className={styles.header}>
        <div>
          <h1 className={`${styles.number} uk-reference`}>{order.orderNumber}</h1>
          <p className="uk-muted">Placed {formatDateTime(order.placedAt)}</p>
        </div>
        <div className={styles.states}>
          <span className={badgeClass(PAYMENT_STATE_TONES[order.paymentState])}>
            {PAYMENT_STATE_LABELS[order.paymentState]}
          </span>
          <span className={badgeClass(FULFILMENT_STATE_TONES[order.fulfilmentState])}>
            {FULFILMENT_STATE_LABELS[order.fulfilmentState]}
          </span>
        </div>
      </header>

      <p className={styles.explain}>
        {PAYMENT_STATE_DETAILS[order.paymentState]} {FULFILMENT_STATE_DETAILS[order.fulfilmentState]}
      </p>

      <div className={styles.grid}>
        <div className={styles.main}>
          {/* items ------------------------------------------------------- */}
          <section className="uk-card" aria-labelledby="items-heading">
            <h2 id="items-heading" className={styles.sectionTitle}>
              Items
            </h2>
            <div className="uk-scroll-x">
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Item</th>
                    <th scope="col" className={styles.numeric}>
                      Qty
                    </th>
                    <th scope="col" className={styles.numeric}>
                      Unit
                    </th>
                    <th scope="col" className={styles.numeric}>
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {order.items.map((item) => (
                    <tr key={item.id}>
                      <td>
                        <span className={styles.itemName}>
                          {item.productSlug === null ? (
                            item.productName
                          ) : (
                            <Link href={`/products/${item.productSlug}`}>{item.productName}</Link>
                          )}
                        </span>
                        {item.variantName === null ? null : (
                          <span className={styles.variant}>{item.variantName}</span>
                        )}
                        <span className={styles.sku}>{item.sku}</span>
                      </td>
                      <td className={`${styles.numeric} uk-numeric`}>{item.quantity}</td>
                      <td className={`${styles.numeric} uk-numeric`}>
                        {formatNaira(item.unitPriceKobo)}
                      </td>
                      <td className={`${styles.numeric} uk-numeric`}>
                        {formatNaira(item.lineTotalKobo)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <dl className={styles.totals}>
              <div>
                <dt>Subtotal</dt>
                <dd className="uk-numeric">{formatNaira(order.subtotalKobo)}</dd>
              </div>
              {order.discountKobo > 0 ? (
                <div>
                  <dt>
                    Discount
                    {order.promotionCode === null ? null : (
                      <span className={styles.code}> {order.promotionCode}</span>
                    )}
                  </dt>
                  <dd className="uk-numeric">−{formatNaira(order.discountKobo)}</dd>
                </div>
              ) : null}
              <div>
                <dt>Delivery{order.deliveryZoneName === null ? '' : ` — ${order.deliveryZoneName}`}</dt>
                <dd className="uk-numeric">
                  {order.deliveryKobo > 0
                    ? formatNaira(order.deliveryKobo)
                    : order.estimatedFrom !== null || order.estimatedTo !== null
                      ? 'Free'
                      : 'To be confirmed'}
                </dd>
              </div>
              {/* Zero under inclusive-tax pricing, where the VAT component was
                  never persisted separately. "Tax ₦0" would read as "no tax
                  was charged", which is a different and untrue claim. */}
              {order.taxKobo > 0 ? (
                <div>
                  <dt>Tax</dt>
                  <dd className="uk-numeric">{formatNaira(order.taxKobo)}</dd>
                </div>
              ) : null}
              <div className={styles.grand}>
                <dt>Total</dt>
                <dd className="uk-numeric">{formatNaira(order.totalKobo)}</dd>
              </div>
              {/* Below the total, not folded into it. `total_kobo` is what the
                  customer was charged and stays true forever; a refund is a
                  later, separate movement of money. */}
              {order.refundedKobo > 0 ? (
                <div>
                  <dt>
                    Refunded
                    {order.refundedAt === null ? null : (
                      <span className={styles.code}> {formatDateTime(order.refundedAt)}</span>
                    )}
                  </dt>
                  <dd className="uk-numeric">−{formatNaira(order.refundedKobo)}</dd>
                </div>
              ) : null}
            </dl>
          </section>

          {/* history ----------------------------------------------------- */}
          <section className="uk-card" aria-labelledby="history-heading">
            <h2 id="history-heading" className={styles.sectionTitle}>
              History
            </h2>
            {timeline.length === 0 ? (
              <p className="uk-muted">Nothing has been recorded against this order yet.</p>
            ) : (
              <ol className={styles.timeline}>
                {timeline.map((event) => (
                  <li key={event.id} className={styles.event}>
                    <div className={styles.eventHead}>
                      <span className={styles.eventType}>{event.eventType}</span>
                      <time className={styles.eventTime} dateTime={event.createdAt.toISOString()}>
                        {formatDateTime(event.createdAt)}
                      </time>
                    </div>
                    {event.fromState === null && event.toState === null ? null : (
                      <p className={styles.eventStates}>
                        {event.fromState ?? '—'} → {event.toState ?? '—'}
                      </p>
                    )}
                    {event.message === null ? null : (
                      <p className={styles.eventMessage}>{event.message}</p>
                    )}
                    <p className={styles.eventActor}>
                      {event.actorName === null ? 'System' : event.actorName}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>

        <aside className={styles.side}>
          {/* transition -------------------------------------------------- */}
          <section className="uk-card" aria-labelledby="advance-heading">
            <h2 id="advance-heading" className={styles.sectionTitle}>
              Update fulfilment
            </h2>
            <FulfilmentForm
              orderNumber={order.orderNumber}
              current={order.fulfilmentState}
              allowed={allowed}
              trackingNumber={order.trackingNumber}
            />
          </section>

          {/* refund ----------------------------------------------------- */}
          {refundable ? (
            <section className="uk-card" aria-labelledby="refund-heading">
              <h2 id="refund-heading" className={styles.sectionTitle}>
                Refund
              </h2>
              <RefundForm
                orderNumber={order.orderNumber}
                remainingKobo={remainingRefundable}
                refundPending={refundPending}
              />

              {refunds.length === 0 ? null : (
                <>
                  <h3 className={styles.subTitle}>Refunds on this order</h3>
                  <ul className={styles.refunds}>
                    {refunds.map((refund) => (
                      <li key={refund.id} className={styles.refund}>
                        <div className={styles.refundHead}>
                          <span className="uk-numeric">{formatNaira(refund.amountKobo)}</span>
                          <span className={badgeClass(REFUND_STATUS_TONES[refund.status])}>
                            {REFUND_STATUS_LABELS[refund.status]}
                          </span>
                        </div>
                        <time
                          className={styles.refundTime}
                          dateTime={(refund.settledAt ?? refund.createdAt).toISOString()}
                        >
                          {refund.settledAt === null
                            ? `Requested ${formatDateTime(refund.createdAt)}`
                            : `Settled ${formatDateTime(refund.settledAt)}`}
                        </time>
                        {refund.reason === null ? null : (
                          <p className={styles.refundReason}>{refund.reason}</p>
                        )}
                        {/* Paystack's own words, when it gave any. The desk
                            needs these verbatim to quote them to support. */}
                        {refund.providerStatusDetail === null ? null : (
                          <p className={styles.refundDetail}>{refund.providerStatusDetail}</p>
                        )}
                        <span className={`${styles.refundRef} uk-reference`}>
                          {refund.orderRefundId}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          ) : null}

          {/* customer ---------------------------------------------------- */}
          <section className="uk-card" aria-labelledby="customer-heading">
            <h2 id="customer-heading" className={styles.sectionTitle}>
              Customer
            </h2>
            {order.deliveryKobo === 0 &&
            order.estimatedFrom === null &&
            order.estimatedTo === null ? (
              <p className="uk-hint">
                Delivery service fee is confirmed separately with the customer by the delivery
                partner before dispatch.
              </p>
            ) : null}
            <dl className={styles.facts}>
              <div>
                <dt>Name</dt>
                <dd>{order.contactName}</dd>
              </div>
              <div>
                <dt>Phone</dt>
                <dd>
                  <a href={`tel:${order.contactPhone}`}>{order.contactPhone}</a>
                </dd>
              </div>
              <div>
                <dt>Email</dt>
                <dd>
                  {order.contactEmail === null ? (
                    <span className="uk-muted">Not given</span>
                  ) : (
                    <a href={`mailto:${order.contactEmail}`}>{order.contactEmail}</a>
                  )}
                </dd>
              </div>
              <div>
                <dt>Account</dt>
                <dd>{order.userId === null ? 'Guest checkout' : 'Registered'}</dd>
              </div>
            </dl>
          </section>

          {/* delivery ---------------------------------------------------- */}
          <section className="uk-card" aria-labelledby="delivery-heading">
            <h2 id="delivery-heading" className={styles.sectionTitle}>
              Delivery
            </h2>
            <address className={styles.address}>
              {addressLines(address).map((line) => (
                <span key={line}>{line}</span>
              ))}
            </address>
            <dl className={styles.facts}>
              <div>
                <dt>Phone</dt>
                <dd>{address.phone}</dd>
              </div>
              {order.estimatedFrom === null || order.estimatedTo === null ? null : (
                <div>
                  <dt>Estimated</dt>
                  <dd>
                    {formatDateTime(order.estimatedFrom)} — {formatDateTime(order.estimatedTo)}
                  </dd>
                </div>
              )}
              <div>
                <dt>Tracking</dt>
                <dd>
                  {order.trackingNumber === null ? (
                    <span className="uk-muted">Not dispatched</span>
                  ) : (
                    <span className="uk-reference">{order.trackingNumber}</span>
                  )}
                </dd>
              </div>
            </dl>
            {order.notes === null ? null : (
              <>
                <h3 className={styles.subTitle}>Note from the customer</h3>
                <p className={styles.notes}>{order.notes}</p>
              </>
            )}
          </section>

          {/* payment ----------------------------------------------------- */}
          <section className="uk-card" aria-labelledby="payment-heading">
            <h2 id="payment-heading" className={styles.sectionTitle}>
              Payment
            </h2>
            <dl className={styles.facts}>
              <div>
                <dt>Status</dt>
                <dd>{PAYMENT_STATE_LABELS[order.paymentState]}</dd>
              </div>
              <div>
                <dt>Paid</dt>
                <dd>
                  {order.paidAt === null ? (
                    <span className="uk-muted">Not yet</span>
                  ) : (
                    formatDateTime(order.paidAt)
                  )}
                </dd>
              </div>
              {order.paymentExpiresAt === null ? null : (
                <div>
                  <dt>Expires</dt>
                  <dd>{formatDateTime(order.paymentExpiresAt)}</dd>
                </div>
              )}
              {order.cancelledAt === null ? null : (
                <div>
                  <dt>Cancelled</dt>
                  <dd>{formatDateTime(order.cancelledAt)}</dd>
                </div>
              )}
            </dl>
            {/* The customer's own view of this order. Staff open it when
                somebody on the phone is describing what they can see. */}
            <Link
              className={`uk-button uk-button--ghost uk-button--block ${styles.customerView}`}
              href={`/orders/${order.orderNumber}`}
            >
              Open customer view
            </Link>
          </section>
        </aside>
      </div>
    </div>
  );
}

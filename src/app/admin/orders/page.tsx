/**
 * The order queue.
 *
 * Filters are a plain GET form and pagination is plain links, so the whole
 * surface works without JavaScript and — more usefully for the people who live
 * in it — every view of the queue is a URL. "The unpaid ones from this morning"
 * is something a staff member can bookmark, or paste to a colleague.
 *
 * The guard is in the layout, which runs first. This page assumes staff.
 */

import type { Metadata } from 'next';
import Link from 'next/link';

import { badgeClass } from '@/lib/badge';
import { formatDateTime } from '@/lib/dates';
import { formatNaira } from '@/lib/money';
import {
  FULFILMENT_STATES,
  FULFILMENT_STATE_LABELS,
  FULFILMENT_STATE_TONES,
  PAYMENT_STATES,
  PAYMENT_STATE_LABELS,
  PAYMENT_STATE_TONES,
} from '@/lib/order-state';
import {
  listOrders,
  parseFulfilmentFilter,
  parsePaymentFilter,
  type OrderListFilters,
} from '@/server/admin-orders';

import styles from './page.module.css';

export const metadata: Metadata = { title: 'Orders' };

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Rebuild the current query string with one key changed. Keeps filters sticky. */
function withParam(
  current: Record<string, string | string[] | undefined>,
  key: string,
  value: string | null,
): string {
  const params = new URLSearchParams();
  for (const [name, raw] of Object.entries(current)) {
    const single = first(raw);
    if (single !== undefined && single !== '' && name !== key) params.set(name, single);
  }
  if (value !== null && value !== '') params.set(key, value);
  const query = params.toString();
  return query === '' ? '/admin/orders' : `/admin/orders?${query}`;
}

export default async function AdminOrdersPage({ searchParams }: PageProps) {
  const query = await searchParams;

  const filters: OrderListFilters = {
    paymentState: parsePaymentFilter(first(query.payment)),
    fulfilmentState: parseFulfilmentFilter(first(query.fulfilment)),
    search: first(query.q) ?? null,
    page: Number.parseInt(first(query.page) ?? '1', 10) || 1,
  };

  const page = await listOrders(filters);

  return (
    <main className={`uk-container uk-container--wide ${styles.page}`}>
      <header className={styles.head}>
        <div>
          <h1 className={styles.title}>Orders</h1>
          <p className="uk-muted">
            {page.total === 0
              ? 'No orders match these filters.'
              : `${page.total} ${page.total === 1 ? 'order' : 'orders'}`}
          </p>
        </div>
      </header>

      <form className={styles.filters} method="get" action="/admin/orders">
        <div className={`uk-field ${styles.searchField}`}>
          <label className="uk-label" htmlFor="q">
            Search
          </label>
          <input
            className="uk-input"
            id="q"
            name="q"
            type="search"
            defaultValue={filters.search ?? ''}
            placeholder="Order number, name or email"
          />
        </div>

        <div className="uk-field">
          <label className="uk-label" htmlFor="payment">
            Payment
          </label>
          <select
            className="uk-select"
            id="payment"
            name="payment"
            defaultValue={filters.paymentState ?? ''}
          >
            <option value="">Any</option>
            {PAYMENT_STATES.map((state) => (
              <option key={state} value={state}>
                {PAYMENT_STATE_LABELS[state]}
              </option>
            ))}
          </select>
        </div>

        <div className="uk-field">
          <label className="uk-label" htmlFor="fulfilment">
            Fulfilment
          </label>
          <select
            className="uk-select"
            id="fulfilment"
            name="fulfilment"
            defaultValue={filters.fulfilmentState ?? ''}
          >
            <option value="">Any</option>
            {FULFILMENT_STATES.map((state) => (
              <option key={state} value={state}>
                {FULFILMENT_STATE_LABELS[state]}
              </option>
            ))}
          </select>
        </div>

        <div className={styles.filterActions}>
          <button className="uk-button uk-button--secondary" type="submit">
            Apply
          </button>
          <Link className="uk-button uk-button--ghost" href="/admin/orders">
            Clear
          </Link>
        </div>
      </form>

      {page.rows.length === 0 ? (
        <p className={styles.empty}>
          Nothing here. Try clearing the filters, or search for a different order number.
        </p>
      ) : (
        <div className="uk-scroll-x">
          <table className={styles.table}>
            <caption className="uk-visually-hidden">
              Orders, newest first. Page {page.page} of {page.pageCount}.
            </caption>
            <thead>
              <tr>
                <th scope="col">Order</th>
                <th scope="col">Placed</th>
                <th scope="col">Customer</th>
                <th scope="col">Destination</th>
                <th scope="col" className={styles.numeric}>
                  Items
                </th>
                <th scope="col" className={styles.numeric}>
                  Total
                </th>
                <th scope="col">Payment</th>
                <th scope="col">Fulfilment</th>
              </tr>
            </thead>
            <tbody>
              {page.rows.map((row) => (
                <tr key={row.orderNumber}>
                  <th scope="row">
                    <Link className="uk-reference" href={`/admin/orders/${row.orderNumber}`}>
                      {row.orderNumber}
                    </Link>
                  </th>
                  <td className={styles.when}>{formatDateTime(row.placedAt)}</td>
                  <td>
                    <span className={styles.customer}>{row.customerName}</span>
                    {row.customerEmail === null ? null : (
                      <span className={styles.email}>{row.customerEmail}</span>
                    )}
                    {row.guest ? <span className={styles.email}>Guest checkout</span> : null}
                  </td>
                  <td>{row.destination === '' ? '—' : row.destination}</td>
                  <td className={`${styles.numeric} uk-numeric`}>{row.itemCount}</td>
                  <td className={`${styles.numeric} uk-numeric`}>{formatNaira(row.totalKobo)}</td>
                  <td>
                    <span className={badgeClass(PAYMENT_STATE_TONES[row.paymentState])}>
                      {PAYMENT_STATE_LABELS[row.paymentState]}
                    </span>
                  </td>
                  <td>
                    <span className={badgeClass(FULFILMENT_STATE_TONES[row.fulfilmentState])}>
                      {FULFILMENT_STATE_LABELS[row.fulfilmentState]}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {page.pageCount > 1 ? (
        <nav className={styles.pager} aria-label="Pagination">
          {page.page > 1 ? (
            <Link
              className="uk-button uk-button--ghost"
              href={withParam(query, 'page', String(page.page - 1))}
            >
              Previous
            </Link>
          ) : (
            <span />
          )}
          <span className="uk-muted">
            Page {page.page} of {page.pageCount}
          </span>
          {page.page < page.pageCount ? (
            <Link
              className="uk-button uk-button--ghost"
              href={withParam(query, 'page', String(page.page + 1))}
            >
              Next
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </main>
  );
}

import Link from 'next/link';
import { redirect } from 'next/navigation';

import { formatDateTime } from '@/lib/dates';
import { formatNaira } from '@/lib/money';
import { accountOverview } from '@/server/account';
import { requireUser } from '@/server/session';

import styles from './page.module.css';

export const dynamic = 'force-dynamic';

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ registered?: string }>;
}) {
  const user = await requireUser();
  const { user: profile, orders, wishlist } = await accountOverview(user.id);

  if (!profile) redirect('/signin');

  const { registered } = await searchParams;

  return (
    <div className="uk-container uk-container--wide">
      <header className={styles.header}>
        <div>
          <p className="uk-eyebrow">My account</p>
          <h1>Welcome, {profile.full_name.split(/\s+/)[0]}</h1>
          <p>
            {profile.email}
            {profile.email_verified_at ? ' · Email verified' : ' · Email not verified'}
          </p>
        </div>

        <div className={styles.links}>
          <Link href="/account/orders">Orders</Link>
          <Link href="/account/wishlist">Wishlist ({wishlist.length})</Link>
          <Link href="/account/addresses">Addresses</Link>
          <form action="/api/auth/logout" method="POST">
            <button className={styles.logoutButton} type="submit">
              Log out
            </button>
          </form>
        </div>
      </header>

      {registered ? (
        <div className={styles.notice}>
          Your account is ready. Check your email to verify your address.
        </div>
      ) : null}

      <div className={styles.grid}>
        <section className="uk-card">
          <h2>Recent orders</h2>
          {orders.length === 0 ? (
            <p>
              No orders yet. <Link href="/shop">Start shopping</Link>.
            </p>
          ) : (
            <ul className={styles.list}>
              {orders.slice(0, 6).map((order) => (
                <li key={order.order_number}>
                  <Link href={`/orders/${order.order_number}`}>
                    <strong>{order.order_number}</strong>
                    <span>{formatDateTime(new Date(order.placed_at))}</span>
                    <span>{order.fulfilment_state}</span>
                    <b>{formatNaira(Number(order.total_kobo))}</b>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="uk-card">
          <h2>Wishlist</h2>
          {wishlist.length === 0 ? (
            <p>Your wishlist is empty.</p>
          ) : (
            <ul className={styles.list}>
              {wishlist.slice(0, 6).map((product) => (
                <li key={product.id}>
                  <Link href={`/p/${product.slug}`}>
                    <strong>{product.name}</strong>
                    <b>{formatNaira(Number(product.price_kobo))}</b>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          <Link className="uk-button uk-button--secondary" href="/account/wishlist">
            View wishlist
          </Link>
        </section>
      </div>
    </div>
  );
}

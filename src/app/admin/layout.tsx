/**
 * The staff area.
 *
 * ── The guard is here, and it is server-side ──────────────────────────────
 *
 * `requireStaff()` runs before any child route renders, so no admin page can
 * forget it. Nothing about this surface is hidden by CSS or by a client-side
 * check: the data is never fetched, never serialised and never sent unless the
 * session that asked for it is staff.
 *
 * It is not the only guard. Each server action re-checks, because an action is
 * its own endpoint and this layout is not on that request's path.
 *
 * ── The two failures answer differently ───────────────────────────────────
 *
 * No session at all gets sent to sign in, because that is the honest and
 * useful response to somebody who simply is not signed in yet. A signed-in
 * customer gets a 404 — not a 403 — so that a curious shopper cannot confirm
 * there is an order desk here to attack. Same reasoning as the order pages,
 * which 404 for unknown and unauthorised alike.
 */

import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import type { ReactNode } from 'react';

import { signOutAction } from '@/app/_actions/auth';
import { brandConfig } from '@/lib/config';
import { isDatabaseConfigured } from '@/server/health';
import { AuthorizationError, requireStaff } from '@/server/session';

import styles from './layout.module.css';

export const metadata: Metadata = {
  title: { default: 'Order desk', template: '%s · Order desk' },
  robots: { index: false, follow: false },
};

/** Reads a session cookie and live order data. Never cached, never prerendered. */
export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: ReactNode }) {
  if (!isDatabaseConfigured()) notFound();

  let name: string;
  let role: string;
  try {
    const user = await requireStaff();
    name = user.fullName;
    role = user.role;
  } catch (error) {
    if (error instanceof AuthorizationError && error.status === 401) {
      redirect('/signin?next=%2Fadmin%2Forders');
    }
    notFound();
  }

  const brand = brandConfig();

  return (
    <div className={styles.shell}>
      <header className={styles.bar}>
        <div className={`uk-container uk-container--wide ${styles.barInner}`}>
          <div className={styles.identity}>
            <Link className={styles.brand} href="/admin/orders">
              {brand.name}
            </Link>
            <span className={styles.desk}>Order desk</span>
          </div>

          <nav className={styles.nav} aria-label="Order desk">
            <Link href="/admin/orders">Orders</Link>
            <Link href="/admin/catalogue">Catalogue</Link>
            <Link href="/admin/kitchen">Kitchen</Link>
            <Link href="/admin/reviews">Reviews</Link>
            <Link href="/admin/customers">Customers</Link>
            <Link href="/admin/commerce">Commerce</Link>
            <Link href="/admin/system">System</Link>
            <Link href="/">Storefront</Link>
          </nav>

          <div className={styles.session}>
            <span className={styles.who}>
              {name}
              <span className={styles.role}>{role === 'ADMIN' ? 'Administrator' : 'Staff'}</span>
            </span>
            <form action={signOutAction}>
              <button className="uk-button uk-button--ghost" type="submit">
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>

      {children}
    </div>
  );
}

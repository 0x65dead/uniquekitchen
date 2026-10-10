import Link from 'next/link';

import {
  BagIcon,
  ChevronRightIcon,
  HeartIcon,
  HelpIcon,
  PinIcon,
  ShieldIcon,
  SignOutIcon,
  TruckIcon,
} from './icons';
import styles from './AccountNav.module.css';

/**
 * The account menu, as data and as two presentations of it.
 *
 * ── Why this is a shared module and not a client component ────────────────
 *
 * The same rows appear twice: once in a card on the account page, which is
 * server-rendered and works with no JavaScript at all, and once inside the
 * sheet that `AccountMenu` opens. Neither copy is the "real" one — the page
 * card is what a customer uses if the sheet never hydrates, and the sheet is
 * the quick way in from the profile header.
 *
 * Nothing in this file uses a hook or a browser API, so it compiles as a
 * server component for the page and gets pulled into the client bundle by
 * `AccountMenu`. That is the only arrangement that keeps one definition of the
 * menu: a `'use client'` directive here would force the page card to hydrate
 * for no reason, and duplicating the array would let the two drift.
 *
 * ── Every destination is a page that exists ───────────────────────────────
 *
 * There is deliberately no "Account settings" row. This application has no
 * profile-edit route and no server action behind one, so a row pointing at it
 * would be a link to nothing — worse than its absence, because a customer who
 * taps it concludes the site is broken rather than that the feature is not
 * there. `Password & security` points at the real reset flow, which issues a
 * single-use emailed token, and `Help` at the real contact form.
 */

export interface AccountNavItem {
  href: string;
  label: string;
  hint: string;
  Icon: (props: { size?: number }) => React.ReactNode;
}

/** Where a customer actually goes from here, in the order they reach for it. */
export const ACCOUNT_NAV: readonly AccountNavItem[] = [
  { href: '/account/orders', label: 'My orders', hint: 'Track and review every order', Icon: BagIcon },
  { href: '/account/wishlist', label: 'Wishlist', hint: 'Items you saved for later', Icon: HeartIcon },
  { href: '/account/addresses', label: 'Delivery addresses', hint: 'Where we deliver to', Icon: PinIcon },
  { href: '/track', label: 'Track an order', hint: 'Follow a delivery by order number', Icon: TruckIcon },
  { href: '/forgot-password', label: 'Password & security', hint: 'Send yourself a reset link', Icon: ShieldIcon },
  { href: '/contact', label: 'Help & contact', hint: 'Reach a person about an order', Icon: HelpIcon },
];

/**
 * The rows, as links.
 *
 * `hint` is a second line rather than a `title` attribute: a tooltip is
 * invisible on a phone, which is where most of these taps happen.
 */
export function AccountNavRows({ items = ACCOUNT_NAV }: { items?: readonly AccountNavItem[] }) {
  return (
    <ul className={styles.rows}>
      {items.map(({ href, label, hint, Icon }) => (
        <li key={href}>
          <Link className={styles.row} href={href}>
            <span className={styles.rowIcon} aria-hidden="true">
              <Icon size={19} />
            </span>
            <span className={styles.rowText}>
              <strong>{label}</strong>
              <span>{hint}</span>
            </span>
            <span className={styles.rowChevron} aria-hidden="true">
              <ChevronRightIcon size={17} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * Sign out.
 *
 * A real `<form method="post">`, not a button with an `onClick`. Logging out
 * is a state change on the server, so it must not be reachable by GET — a
 * prefetcher, a corporate link scanner or an over-eager browser preloading a
 * link would end the session of a customer who never asked. POST also means
 * this works with no JavaScript, which matters because the control is the only
 * way out of a signed-in session.
 *
 * `/api/auth/logout` revokes the session row and expires the cookie. The CSP
 * in `src/middleware.ts` pins `form-action 'self'`, so this form can only ever
 * submit to this origin.
 */
export function SignOutForm({ className }: { className?: string }) {
  return (
    <form
      action="/api/auth/logout"
      method="post"
      className={className ? `${styles.signOutForm} ${className}` : styles.signOutForm}
      data-testid="sign-out-form"
    >
      <button className={styles.signOut} type="submit">
        <span className={styles.rowIcon} aria-hidden="true">
          <SignOutIcon size={19} />
        </span>
        <span className={styles.rowText}>
          <strong>Sign out</strong>
          <span>End this session on this device</span>
        </span>
      </button>
    </form>
  );
}

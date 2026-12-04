import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';

import { AccountMenu } from '@/components/AccountMenu';
import { AccountNavRows, SignOutForm, type AccountNavItem } from '@/components/AccountNav';
import {
  BagIcon,
  HeartIcon,
  HelpIcon,
  PinIcon,
  ShieldIcon,
  TagIcon,
  ThemeIcon,
  TrashIcon,
  TruckIcon,
  UserIcon,
} from '@/components/icons';
import { formatDate } from '@/lib/dates';
import { maskEmail, maskPhone } from '@/lib/mask';
import { formatNaira } from '@/lib/money';
import {
  FULFILMENT_STATE_LABELS,
  FULFILMENT_STATE_TONES,
  PAYMENT_STATE_LABELS,
  type StateTone,
} from '@/lib/order-state';
import { accountOverview, customerAddresses } from '@/server/account';
import { requireUser } from '@/server/session';

import styles from './page.module.css';

export const metadata: Metadata = {
  title: 'My account',
  // Carries a name, an email address and order history.
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

/**
 * The same tone-to-class mapping the public order page uses, so a badge means
 * the same thing wherever a customer sees it.
 */
const TONE_CLASS: Record<StateTone, string> = {
  neutral: 'uk-badge',
  progress: 'uk-badge uk-badge--info',
  positive: 'uk-badge uk-badge--success',
  warning: 'uk-badge uk-badge--warning',
  negative: 'uk-badge uk-badge--danger',
};

/**
 * Up to two initials, for the avatar.
 *
 * There is no avatar upload in this application, so initials are the honest
 * placeholder — a stock photograph of somebody else's face would be worse. A
 * single-word name gives one letter rather than two of the same.
 */
/**
 * The profile list, in Glovo's order — the same rows, in the same order, as
 * the Android Profile screen.
 *
 * Every row is a page or a section that exists. There is no membership row
 * and no language row: Unique Kitchen has neither a membership programme nor
 * a second language, and a row that opens nothing is worse than its absence.
 * Promo codes point at the cart because that is where a code is applied —
 * there is no separate wallet of codes to list.
 */
const PROFILE_NAV: readonly AccountNavItem[] = [
  { href: '/account/orders', label: 'Order history', hint: 'Track and review every order', Icon: BagIcon },
  { href: '/account/wallet', label: 'Wallet', hint: 'Your balance and personal account number', Icon: ShieldIcon },
  { href: '#profile-details', label: 'Account', hint: 'Your name, email and phone', Icon: UserIcon },
  { href: '/cart', label: 'Promo codes', hint: 'Apply a code in your cart, before checkout', Icon: TagIcon },
  { href: '/account/appearance', label: 'Appearance', hint: 'Light, dark or system theme', Icon: ThemeIcon },
  { href: '/faq', label: 'FAQ', hint: 'Delivery, payment and order questions', Icon: HelpIcon },
  {
    href: '/account/delete',
    label: 'Delete my account and data',
    hint: 'Remove your account and personal data',
    Icon: TrashIcon,
  },
];

function initials(fullName: string): string {
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'UK';
  const first = words[0]?.[0] ?? '';
  const last = words.length > 1 ? (words.at(-1)?.[0] ?? '') : '';
  return `${first}${last}`.toUpperCase();
}

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ registered?: string }>;
}) {
  const user = await requireUser();
  const [{ user: profile, orders, wishlist, orderCount }, addresses] = await Promise.all([
    accountOverview(user.id),
    customerAddresses(user.id),
  ]);

  // The layout's guard proved there is a session; this proves the row behind it
  // still exists. A user deleted mid-session would otherwise render a page of
  // undefined fields.
  if (!profile) redirect('/signin');

  const { registered } = await searchParams;

  const firstName = profile.full_name.trim().split(/\s+/)[0] || 'there';
  const maskedEmail = maskEmail(profile.email);
  const defaultAddress = addresses[0] ?? null;

  /**
   * The shortcut row. Each tile goes to a page that exists, and each count
   * comes from the database — there is no tile here whose number is
   * decorative. The last one is an action rather than a count, so its large
   * line is the verb and its small line is the object, which keeps all four
   * tiles reading top-to-bottom the same way.
   */
  const shortcuts = [
    { href: '/account/orders', label: 'Orders', value: String(orderCount), Icon: BagIcon },
    { href: '/account/wishlist', label: 'Wishlist', value: String(wishlist.length), Icon: HeartIcon },
    { href: '/account/addresses', label: 'Addresses', value: String(addresses.length), Icon: PinIcon },
    { href: '/track', label: 'Order status', value: 'Track', Icon: TruckIcon },
  ];

  return (
    <div className={`uk-container uk-container--wide ${styles.page}`}>
      {/* ----------------------------------------------------- profile -- */}

      <section className={styles.profile} aria-labelledby="account-heading">
        <div className={styles.profileTop}>
          <p className={styles.avatar} aria-hidden="true">
            {initials(profile.full_name)}
          </p>

          <div className={styles.profileText}>
            <p className={styles.eyebrow}>My account</p>
            <h1 id="account-heading" className={styles.title}>
              Welcome, {firstName}
            </h1>
            <p className={styles.email}>{maskedEmail}</p>
            <p className={styles.verified}>
              <span className={profile.email_verified_at ? styles.dotOk : styles.dotPending} aria-hidden="true" />
              {profile.email_verified_at
                ? `Email verified ${formatDate(profile.email_verified_at)}`
                : 'Email not verified yet'}
            </p>
          </div>

          {/*
            * The menu control. It is in the profile card rather than the site
            * header on purpose: the header is logo, search, account and cart,
            * and a signed-in-only control there is both a layout problem on a
            * 360px screen and a thing guests see half of.
            */}
          <div className={styles.profileMenu}>
            <AccountMenu name={profile.full_name} email={maskedEmail} />
          </div>
        </div>

        <nav className={styles.shortcuts} aria-label="Account shortcuts">
          {shortcuts.map(({ href, label, value, Icon }) => (
            <Link key={href} className={styles.shortcut} href={href}>
              <span className={styles.shortcutIcon} aria-hidden="true">
                <Icon size={20} />
              </span>
              <span className={styles.shortcutValue}>{value}</span>
              <span className={styles.shortcutLabel}>{label}</span>
            </Link>
          ))}
        </nav>
      </section>

      {registered ? (
        <p className={styles.notice} role="status">
          Your account is ready. Check your email to verify your address.
        </p>
      ) : null}

      {/* ------------------------------------------------------- cards -- */}

      <div className={styles.grid}>
        <section className={`uk-card ${styles.card} ${styles.cardWide}`}>
          <header className={styles.cardHead}>
            <h2>Recent orders</h2>
            {orders.length > 0 ? (
              <Link className={styles.cardLink} href="/account/orders">
                View all
              </Link>
            ) : null}
          </header>

          {orders.length === 0 ? (
            <div className={styles.empty}>
              <p>No orders yet — the things you buy will be tracked here.</p>
              <Link className="uk-button" href="/shop">
                Start shopping
              </Link>
            </div>
          ) : (
            <ul className={styles.orders}>
              {orders.slice(0, 4).map((order) => (
                <li key={order.order_number}>
                  <Link className={styles.order} href={`/orders/${order.order_number}`}>
                    <span className={`${styles.orderNumber} uk-reference`}>{order.order_number}</span>
                    <span className={`${styles.orderTotal} uk-numeric`}>
                      {formatNaira(Number(order.total_kobo))}
                    </span>
                    <span className={styles.orderMeta}>{formatDate(order.placed_at)}</span>
                    <span className={styles.orderStates}>
                      <span className={TONE_CLASS[FULFILMENT_STATE_TONES[order.fulfilment_state]]}>
                        {FULFILMENT_STATE_LABELS[order.fulfilment_state]}
                      </span>
                      <span className={styles.orderPayment}>
                        {PAYMENT_STATE_LABELS[order.payment_state]}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={`uk-card ${styles.card}`}>
          <header className={styles.cardHead}>
            <h2>Wishlist</h2>
            {wishlist.length > 0 ? (
              <Link className={styles.cardLink} href="/account/wishlist">
                View all
              </Link>
            ) : null}
          </header>

          {wishlist.length === 0 ? (
            <div className={styles.empty}>
              <p>Nothing saved yet. Tap the heart on anything you want to come back to.</p>
              <Link className="uk-button uk-button--secondary" href="/shop">
                Browse the shop
              </Link>
            </div>
          ) : (
            <ul className={styles.saved}>
              {wishlist.slice(0, 4).map((item) => (
                <li key={item.id}>
                  <Link className={styles.savedRow} href={`/p/${item.slug}`}>
                    <span>{item.name}</span>
                    <b className="uk-numeric">{formatNaira(Number(item.price_kobo))}</b>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={`uk-card ${styles.card}`}>
          <header className={styles.cardHead}>
            <h2>Delivery address</h2>
            {addresses.length > 0 ? (
              <Link className={styles.cardLink} href="/account/addresses">
                Manage
              </Link>
            ) : null}
          </header>

          {defaultAddress === null ? (
            <div className={styles.empty}>
              <p>
                No saved addresses yet. The address you use at checkout is saved here for next
                time.
              </p>
              <Link className="uk-button uk-button--secondary" href="/shop">
                Start an order
              </Link>
            </div>
          ) : (
            <address className={styles.address}>
              <strong>{defaultAddress.full_name}</strong>
              {defaultAddress.is_default ? (
                <span className="uk-badge uk-badge--success">Default</span>
              ) : null}
              <span>
                {defaultAddress.street}
                {defaultAddress.area ? `, ${defaultAddress.area}` : ''}
              </span>
              <span>
                {defaultAddress.city}, {defaultAddress.state}
                {defaultAddress.postal_code ? ` ${defaultAddress.postal_code}` : ''}
              </span>
              <span className={styles.addressPhone}>{maskPhone(defaultAddress.phone)}</span>
              {addresses.length > 1 ? (
                <span className={styles.addressMore}>
                  and {addresses.length - 1} more saved {addresses.length === 2 ? 'address' : 'addresses'}
                </span>
              ) : null}
            </address>
          )}
        </section>

        <section className={`uk-card ${styles.card} ${styles.cardWide}`} id="profile-details">
          <header className={styles.cardHead}>
            <h2>Profile &amp; sign-in</h2>
          </header>

          <dl className={styles.details}>
            <div>
              <dt>Name</dt>
              <dd>{profile.full_name}</dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>{maskedEmail}</dd>
            </div>
            <div>
              <dt>Phone</dt>
              <dd>{profile.phone ? maskPhone(profile.phone) : 'Not provided'}</dd>
            </div>
          </dl>

          {/*
            * The same rows the sheet shows, rendered here as well so the menu is
            * never the only way to reach them — and so sign out works on a
            * browser that ran none of the JavaScript on this page.
            */}
          <nav className={styles.navCard} aria-label="Account pages">
            <AccountNavRows items={PROFILE_NAV} />
          </nav>

          <SignOutForm />
        </section>
      </div>
    </div>
  );
}

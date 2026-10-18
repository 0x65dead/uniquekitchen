import Link from 'next/link';
import { Suspense } from 'react';

import { brandConfig } from '@/lib/config';
import { featuredCategories, CATEGORY_TAXONOMY } from '@/lib/taxonomy';
import { shellCartCount, shellUser } from '@/server/storefront';

import { CartDrawerTrigger } from './CartDrawer';
import { CartIcon, UserIcon } from './icons';
import { SearchSheet } from './SearchSheet';
import { ThemeToggle } from './ThemeToggle';
import styles from './SiteHeader.module.css';

/**
 * The cart count, as its own async component.
 *
 * Split out and suspended so the header's markup streams immediately instead of
 * waiting on a database round trip. The fallback renders the same icon at the
 * same size, so the badge appearing does not move anything.
 */
async function CartCount() {
  const count = await shellCartCount();
  // Always rendered, even at zero. `CartBadge` decides whether to show
  // anything, because adding the first item to an empty cart has to have a
  // badge already mounted to appear in.
  return <CartDrawerTrigger serverCount={count} className={styles.action} testId="header-cart" showLabel />;
}

/**
 * The account entry point: one control, which opens the account page.
 *
 * There is deliberately no sign-out control here. The header is brand, search,
 * account and cart at every width, and at 360px those four already compete for
 * the row — a fifth item that only half the visitors can see pushes the cart
 * button off the screen. Sign out lives in the account menu instead, which is
 * where somebody looking for it goes, and where it can be labelled and spaced
 * like the deliberate action it is. See `src/components/AccountNav.tsx`.
 */
async function AccountLink() {
  const user = await shellUser();
  // Just the given name in the header — "Adebayo" fits where "Adebayo
  // Okonkwo-Williams" would push the cart button off a 360px screen.
  const firstName = user?.fullName.trim().split(/\s+/)[0];

  return (
    <Link
      className={styles.action}
      href={user ? '/account' : '/signin'}
      data-testid="header-account"
    >
      <UserIcon />
      <span className={styles.actionLabel}>{user ? firstName || 'Account' : 'Sign in'}</span>
    </Link>
  );
}

export function SiteHeader() {
  const brand = brandConfig();
  const primary = featuredCategories();
  // The strip shows every department. `featuredCategories()` decides the order
  // of the first few; the rest follow so nothing is unreachable from the header.
  const strip = [...primary, ...CATEGORY_TAXONOMY.filter((c) => !primary.includes(c))];

  return (
    <header className={styles.header}>
      <div className={styles.utility}>
        <div className="uk-container">
          <p className={styles.utilityInner}>
            <span>{brand.tagline}</span>
            {brand.supportPhone === null && brand.supportEmail === null ? null : (
              <span className={styles.utilityContact}>
                {brand.supportPhone ? (
                  <a href={`tel:${brand.supportPhone.replace(/\s+/g, '')}`}>
                    {brand.supportPhone}
                  </a>
                ) : null}
                {brand.supportEmail ? (
                  <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a>
                ) : null}
              </span>
            )}
          </p>
        </div>
      </div>

      <div className={styles.bar}>
        <div className={`uk-container ${styles.barInner}`}>
          <Link className={styles.brand} href="/" aria-label={`${brand.name} — home`}>
            <span className={styles.brandLogo} aria-label="Unique">
              <img
                className={styles.brandBag}
                src="/brand/bf8ba6e6-202a-46ba-b528-4127ec098846_removalai_preview.png"
                alt=""
                width={42}
                height={42}
              />
              <span>Un<span className={styles.brandI}>i</span>que</span>
            </span>
          </Link>

          {/* Renders the same inline form; on a phone it opens a sheet instead. */}
          <SearchSheet departments={strip.map((c) => ({ slug: c.slug, name: c.name }))} />

          <div className={styles.headerActions}>
            <ThemeToggle />
            <nav className={styles.actions} aria-label="Account and cart">
              <Suspense
                fallback={
                  <span className={styles.action} aria-hidden="true">
                    <UserIcon />
                    <span className={styles.actionLabel}>Account</span>
                  </span>
                }
              >
                <AccountLink />
              </Suspense>

              <Suspense
                fallback={
                  <span className={styles.action} aria-hidden="true">
                    <CartIcon />
                    <span className={styles.actionLabel}>Cart</span>
                  </span>
                }
              >
                <CartCount />
              </Suspense>
            </nav>
          </div>
        </div>
      </div>

      <nav className={styles.strip} aria-label="Departments">
        <div className={`uk-container ${styles.stripInner}`}>
          <ul className="uk-scroll-x">
            {strip.map((category) => (
              <li key={category.slug}>
                <Link href={`/c/${category.slug}`}>{category.name}</Link>
              </li>
            ))}
            <li>
              <Link className={styles.stripAccent} href="/kitchen-design">
                Design your kitchen
              </Link>
            </li>
          </ul>
        </div>
      </nav>
    </header>
  );
}

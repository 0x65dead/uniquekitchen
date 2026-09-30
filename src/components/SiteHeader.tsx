import Image from 'next/image';
import Link from 'next/link';
import { Suspense } from 'react';

import { brandConfig } from '@/lib/config';
import { featuredCategories, CATEGORY_TAXONOMY } from '@/lib/taxonomy';
import { shellCartCount, shellUser } from '@/server/storefront';

import { CartIcon, SearchIcon, UserIcon } from './icons';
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
  if (count === 0) return null;
  return (
    <span className={styles.badge} aria-hidden="true">
      {count > 99 ? '99+' : count}
    </span>
  );
}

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
            <Image
              className={styles.logoImage}
              src="/brand/optimized/unique-kitchen-logo.webp"
              alt="Unique Kitchen"
              width={96}
              height={64}
              priority
            />
          </Link>

          <form className={styles.search} action="/shop" method="get" role="search">
            <label className="uk-visually-hidden" htmlFor="site-search">
              Search products
            </label>
            <SearchIcon size={18} />
            <input
              id="site-search"
              className={styles.searchInput}
              type="search"
              name="q"
              placeholder="Search kitchens, beds, fabrics…"
              autoComplete="off"
              maxLength={120}
            />
            <button className={styles.searchButton} type="submit">
              Search
            </button>
          </form>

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

            <Link className={styles.action} href="/cart" data-testid="header-cart">
              <span className={styles.cartIcon}>
                <CartIcon />
                <Suspense fallback={null}>
                  <CartCount />
                </Suspense>
              </span>
              <span className={styles.actionLabel}>Cart</span>
            </Link>
          </nav>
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

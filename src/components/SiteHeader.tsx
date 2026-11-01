import Link from 'next/link';
import { Suspense } from 'react';

import { brandConfig } from '@/lib/config';
import { featuredCategories, CATEGORY_TAXONOMY } from '@/lib/taxonomy';
import { shellCartCount, shellUser } from '@/server/storefront';

import { BrandMark } from './BrandMark';
import { CartDrawerTrigger } from './CartDrawer';
import { CartIcon, UserIcon } from './icons';
import { SearchSheet } from './SearchSheet';
import { ThemeToggle } from './ThemeToggle';
import styles from './SiteHeader.module.css';

async function CartCount() {
  const count = await shellCartCount();
  return <CartDrawerTrigger serverCount={count} className={styles.action} testId="header-cart" showLabel />;
}

async function AccountLink() {
  const user = await shellUser();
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
            <BrandMark size={38} />
            <span className={styles.brandLockup}>
              <strong className={styles.brandName}>{brand.name.split(/\s+/)[0]?.toUpperCase() || 'UNIQUE'}</strong>
              <small className={styles.brandSubline}>{brand.name.split(/\s+/).slice(1).join(' ').toUpperCase() || 'KITCHEN'}</small>
            </span>
          </Link>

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

import Link from 'next/link';

import { brandConfig } from '@/lib/config';
import { CATEGORY_TAXONOMY } from '@/lib/taxonomy';

import styles from './SiteFooter.module.css';

/**
 * Site footer.
 *
 * Deliberately carries no Terms, Privacy or Returns links. Those are legal
 * documents the merchant has to supply; a page of invented policy is worse than
 * no page, because a customer would be reading terms nobody agreed to. They are
 * recorded in `docs/LAUNCH-CHECKLIST.md` as a required business input.
 */
export function SiteFooter() {
  const brand = brandConfig();
  const year = new Date().getFullYear();

  return (
    <footer className={styles.footer}>
      <div className={`uk-container ${styles.inner}`}>
        <div className={styles.brandColumn}>
          <div className={styles.footerBrand} aria-label="Unique">
            <span className={styles.footerBag} aria-hidden="true">
              <svg viewBox="0 0 32 32" role="img" focusable="false">
                <path d="M8 11V8a8 8 0 0 1 16 0v3" fill="none" stroke="#FFFFFF" strokeWidth="2.5" strokeLinecap="round" />
                <path d="M5 11h22l-2 18H7L5 11Z" fill="#FFFFFF" />
                <path d="M11 15v7.5c0 2.1 1.5 3.5 5 3.5s5-1.4 5-3.5V15" fill="none" stroke="#1A103C" strokeWidth="2.5" strokeLinecap="round" />
              </svg>
            </span>
            <span className={styles.footerWordmark}>
              Un<span className={styles.footerI}>i</span>que
            </span>
          </div>
          <p className={styles.blurb}>
            Cabinetry, bedrooms, décor and fabrics for Nigerian homes — sold ready to deliver, or
            measured and built to your room.
          </p>
        </div>

        <nav className={styles.column} aria-label="Departments">
          <h2 className={styles.heading}>Shop</h2>
          <ul>
            {CATEGORY_TAXONOMY.slice(0, 6).map((category) => (
              <li key={category.slug}>
                <Link href={`/c/${category.slug}`}>{category.name}</Link>
              </li>
            ))}
            <li>
              <Link href="/shop">All products</Link>
            </li>
          </ul>
        </nav>

        <nav className={styles.column} aria-label="Help">
          <h2 className={styles.heading}>Help</h2>
          <ul>
            <li>
              <Link href="/track">Track an order</Link>
            </li>
            <li>
              <Link href="/kitchen-design">Design your kitchen</Link>
            </li>
            <li>
              <Link href="/contact">Contact us</Link>
            </li>
            <li>
              <Link href="/account/orders">Your orders</Link>
            </li>
          </ul>
        </nav>

        <div className={styles.column}>
          {/* Heading and list stand or fall together: "Talk to us" above an
              empty list is a promise with nothing under it, which reads as a
              broken footer rather than an unconfigured one. */}
          {brand.supportPhone === null && brand.supportEmail === null ? null : (
            <>
              <h2 className={styles.heading}>Talk to us</h2>
              <ul>
                {brand.supportPhone ? (
                  <li>
                    <a href={`tel:${brand.supportPhone.replace(/\s+/g, '')}`}>
                      {brand.supportPhone}
                    </a>
                  </li>
                ) : null}
                {brand.supportEmail ? (
                  <li>
                    <a href={`mailto:${brand.supportEmail}`}>{brand.supportEmail}</a>
                  </li>
                ) : null}
              </ul>
            </>
          )}
          <p className={styles.note}>
            Prices are in Nigerian naira (₦). Delivery is quoted by state at checkout.
          </p>
        </div>
      </div>

      <div className={styles.legal}>
        <div className="uk-container">
          <p>
            © {year} {brand.name}. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
}

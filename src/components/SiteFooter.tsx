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
          <div className={styles.brand}>
            <img
              src="/brand/bf8ba6e6-202a-46ba-b528-4127ec098846_removalai_preview.png"
              alt=""
              width={44}
              height={44}
              className={styles.brandImage}
            />
            <span>
              <strong>{brand.name}</strong>
              <span className={styles.tagline}>{brand.tagline}</span>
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

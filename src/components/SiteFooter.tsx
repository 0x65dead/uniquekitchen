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
            <svg
              className={styles.footerLogoSvg}
              viewBox="0 0 360 92"
              role="img"
              aria-labelledby="unique-footer-logo-title"
              focusable="false"
              xmlns="http://www.w3.org/2000/svg"
            >
              <title id="unique-footer-logo-title">Unique</title>
              <defs>
                <radialGradient id="unique-bag-glow" cx="28%" cy="18%" r="86%">
                  <stop offset="0%" stopColor="#FFCB62" />
                  <stop offset="34%" stopColor="#FF9E16" />
                  <stop offset="72%" stopColor="#FB7800" />
                  <stop offset="100%" stopColor="#D94A00" />
                </radialGradient>
                <linearGradient id="unique-bag-edge" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#FFD37A" />
                  <stop offset="30%" stopColor="#FF9A13" />
                  <stop offset="72%" stopColor="#F56B00" />
                  <stop offset="100%" stopColor="#A93C08" />
                </linearGradient>
                <linearGradient id="unique-bag-gloss" x1="0" y1="0" x2="0.9" y2="1">
                  <stop offset="0%" stopColor="#FFFFFF" stopOpacity=".82" />
                  <stop offset="38%" stopColor="#FFFFFF" stopOpacity=".22" />
                  <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
                </linearGradient>
                <linearGradient id="unique-white-bag" x1="0" y1="0" x2=".2" y2="1">
                  <stop offset="0%" stopColor="#FFFFFF" />
                  <stop offset="58%" stopColor="#FFFDF9" />
                  <stop offset="100%" stopColor="#E9E5F0" />
                </linearGradient>
                <linearGradient id="unique-u-face" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#40306B" />
                  <stop offset="42%" stopColor="#1A103C" />
                  <stop offset="100%" stopColor="#100827" />
                </linearGradient>
                <linearGradient id="unique-awning-red" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#FF8888" />
                  <stop offset="100%" stopColor="#FF4B4B" />
                </linearGradient>
                <linearGradient id="unique-awning-yellow" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#FFF18A" />
                  <stop offset="100%" stopColor="#FFD426" />
                </linearGradient>
                <linearGradient id="unique-awning-orange" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#FFB15E" />
                  <stop offset="100%" stopColor="#FF7B00" />
                </linearGradient>
                <filter id="unique-logo-shadow" x="-25%" y="-30%" width="160%" height="175%">
                  <feGaussianBlur in="SourceAlpha" stdDeviation="2.4" result="blur" />
                  <feOffset in="blur" dx="0" dy="2.6" result="offsetBlur" />
                  <feComponentTransfer in="offsetBlur" result="softShadow">
                    <feFuncA type="linear" slope=".24" />
                  </feComponentTransfer>
                  <feMerge>
                    <feMergeNode in="softShadow" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
                <filter id="unique-bag-shadow" x="-35%" y="-25%" width="175%" height="175%">
                  <feGaussianBlur in="SourceAlpha" stdDeviation="2.2" result="blur" />
                  <feOffset in="blur" dx="1" dy="3" result="offsetBlur" />
                  <feComponentTransfer in="offsetBlur" result="shadow">
                    <feFuncA type="linear" slope=".3" />
                  </feComponentTransfer>
                  <feMerge>
                    <feMergeNode in="shadow" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
                <filter id="unique-u-inner-shadow" x="-20%" y="-20%" width="140%" height="150%">
                  <feGaussianBlur in="SourceAlpha" stdDeviation="1.2" result="alphaBlur" />
                  <feOffset dx="0" dy="1.4" result="offset" />
                  <feComposite in="offset" in2="SourceAlpha" operator="arithmetic" k2="-1" k3="1" result="inner" />
                  <feColorMatrix in="inner" type="matrix" values="0 0 0 0 0.05 0 0 0 0 0.02 0 0 0 0 0.13 0 0 0 .52 0" result="innerTint" />
                  <feComposite in="innerTint" in2="SourceGraphic" operator="over" />
                </filter>
              </defs>

              <g filter="url(#unique-bag-shadow)" transform="translate(5 3)">
                <path d="M13 31V20C13 8.5 20.8 2 30 2s17 6.5 17 18v11" fill="none" stroke="url(#unique-bag-edge)" strokeWidth="5.2" strokeLinecap="round" />
                <path d="M8 30C8 26 11 23 15 23H45C49 23 52 26 52 30L48 78C47.7 82 44.7 85 40.5 85H19.5C15.3 85 12.3 82 12 78Z" fill="url(#unique-bag-glow)" stroke="url(#unique-bag-edge)" strokeWidth="1.5" />
                <path d="M10 31C10 27 12.5 25 16 25H44C47 25 49.5 27 49.5 31L46.2 76C46 79 43.8 81 40.5 81H19.5C16.2 81 14 79 13.8 76Z" fill="url(#unique-white-bag)" />
                <path d="M14 30C14 27 16 26 19 26H41C44 26 46 28 46 31L43.2 70C43 73 40.5 75 37.5 75H22.5C19.5 75 17 73 16.8 70Z" fill="url(#unique-bag-gloss)" opacity=".65" />
                <path d="M15 32C16 29 18 28 21 28H39" fill="none" stroke="#FFFFFF" strokeWidth="1.4" strokeLinecap="round" opacity=".9" />
                <path d="M13 35L16 74C16.2 78 18.2 80 22 80" fill="none" stroke="#D7D1E5" strokeWidth="1.2" opacity=".8" />
                <path d="M18 34V23C18 15.4 23 10 30 10S42 15.4 42 23V34" fill="none" stroke="#FFFFFF" strokeWidth="3.5" strokeLinecap="round" opacity=".9" />
                <path d="M18 34V23C18 15.4 23 10 30 10S42 15.4 42 23V34" fill="none" stroke="#D6CFE4" strokeWidth="1.2" strokeLinecap="round" opacity=".9" />

                <g filter="url(#unique-logo-shadow)">
                  <path d="M8 30C8 26 11 23 15 23H45C49 23 52 26 52 30L51 38H9Z" fill="#F46B00" />
                  <path d="M9 30C9 26.2 12 24 15.5 24H23V39H9Z" fill="url(#unique-awning-red)" />
                  <path d="M9 30C9 26.2 12 24 15.5 24H23V39C23 43 19.8 46 16 46S9 43 9 39Z" fill="url(#unique-awning-red)" />
                  <path d="M23 24H37V39C37 43 33.8 46 30 46S23 43 23 39Z" fill="url(#unique-awning-yellow)" />
                  <path d="M37 24H45C49 24 51 26.5 51 30V39C51 43 47.8 46 44 46S37 43 37 39Z" fill="url(#unique-awning-orange)" />
                  <path d="M10.5 28.5C11.5 26.3 13 25.5 16 25.5H21" fill="none" stroke="#FFFFFF" strokeWidth="1.2" strokeLinecap="round" opacity=".65" />
                  <path d="M24.5 27H34" fill="none" stroke="#FFFFFF" strokeWidth="1.2" strokeLinecap="round" opacity=".7" />
                  <path d="M38.5 27H44" fill="none" stroke="#FFFFFF" strokeWidth="1.2" strokeLinecap="round" opacity=".65" />
                </g>

                <path d="M21 45V61C21 68 24.5 72 30 72S39 68 39 61V45" fill="none" stroke="#0D0625" strokeWidth="8.5" strokeLinecap="round" strokeLinejoin="round" opacity=".24" transform="translate(1 2)" />
                <path d="M21 43V59C21 66 24.5 70 30 70S39 66 39 59V43" fill="none" stroke="url(#unique-u-face)" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" filter="url(#unique-u-inner-shadow)" />
                <path d="M22.5 44V59C22.5 65 25.5 68 30 68S37.5 65 37.5 59V44" fill="none" stroke="#6F6193" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" opacity=".7" />
                <path d="M19 47V60" fill="none" stroke="#FFFFFF" strokeWidth="1.2" strokeLinecap="round" opacity=".45" />
              </g>

              <g filter="url(#unique-logo-shadow)">
                <text x="75" y="65" fontFamily="Arial, Helvetica, sans-serif" fontSize="53" fontWeight="800" letterSpacing="-2.7" fill="#1A103C" stroke="#1A103C" strokeWidth=".3">Un</text>
                <text x="132" y="65" fontFamily="Arial, Helvetica, sans-serif" fontSize="53" fontWeight="800" letterSpacing="-2.7" fill="#1A103C">i</text>
                <circle cx="145.5" cy="19.5" r="4.1" fill="#FF4B4B" />
                <circle cx="144.5" cy="18.2" r="1.2" fill="#FFB4AE" opacity=".9" />
                <text x="146" y="65" fontFamily="Arial, Helvetica, sans-serif" fontSize="53" fontWeight="800" letterSpacing="-2.7" fill="#1A103C">que</text>
                <path d="M78 25C95 17 119 17 137 23" fill="none" stroke="#FFFFFF" strokeWidth="1" opacity=".13" />
              </g>
            </svg>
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

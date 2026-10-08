import Link from 'next/link';

import styles from './MarketplaceChrome.module.css';

export function PromoBar() {
  return (
    <div className={styles.promo} role="region" aria-label="Store information">
      <div className="uk-container">
        <div className={styles.promoInner}>
          <span>Nationwide delivery</span>
          <span aria-hidden="true">•</span>
          <span>Secure payments</span>
          <span aria-hidden="true">•</span>
          <span>Easy returns</span>
          <Link href="/shop" className={styles.promoLink}>Shop now →</Link>
        </div>
      </div>
    </div>
  );
}

export function TrustStrip() {
  const items = [
    ['Secure payments', 'Protected checkout'],
    ['Pay on delivery', 'Where available'],
    ['Easy returns', 'Clear return terms'],
    ['Delivery guarantee', 'Quoted by state'],
  ];

  return (
    <section className={styles.trust} aria-label="Shopping assurances">
      <div className="uk-container">
        <ul className={styles.trustGrid}>
          {items.map(([title, detail]) => (
            <li key={title}>
              <span className={styles.trustMark} aria-hidden="true">✓</span>
              <div><strong>{title}</strong><small>{detail}</small></div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

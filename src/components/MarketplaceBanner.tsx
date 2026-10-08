import Link from 'next/link';

import styles from './MarketplaceBanner.module.css';

const BANNERS = [
  { eyebrow: 'Kitchen design', title: 'Design your kitchen', body: 'Tell us about your room and get a measured concept and written quote.', href: '/kitchen-design', action: 'Start a design' },
  { eyebrow: 'Shop the home', title: 'Everything for the room', body: 'Browse furniture, décor, fashion, electronics and everyday essentials.', href: '/shop', action: 'Shop everything' },
  { eyebrow: 'Made for Nigeria', title: 'Delivery by state', body: 'See your delivery options before checkout, with pay on delivery where supported.', href: '/shop', action: 'Browse products' },
] as const;

export function MarketplaceBanner() {
  return (
    <section className={styles.section} aria-label="Featured offers and services">
      <div className={styles.rail}>
        {BANNERS.map((banner, index) => (
          <article className={styles.banner} key={banner.title}>
            <span className={styles.index}>0{index + 1}</span>
            <div>
              <p className={styles.eyebrow}>{banner.eyebrow}</p>
              <h2>{banner.title}</h2>
              <p className={styles.body}>{banner.body}</p>
              <Link href={banner.href} className={styles.action}>
                {banner.action} <span aria-hidden="true">→</span>
              </Link>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

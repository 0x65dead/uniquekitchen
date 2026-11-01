import Link from 'next/link';

import styles from './MarketplaceBanner.module.css';

const BANNERS = [
  {
    tone: 'sale',
    eyebrow: 'A little something for every room',
    title: 'Find your next favourite.',
    body: 'Explore useful finds and thoughtful details for the spaces you love.',
    href: '/shop',
    action: 'Shop the collection',
    index: '01',
  },
  {
    tone: 'design',
    eyebrow: 'Made around you',
    title: 'Plan a space that feels like home.',
    body: 'Start a kitchen or room design and take the first step toward your ideal space.',
    href: '/kitchen-design',
    action: 'Open Design Studio',
    index: '02',
  },
  {
    tone: 'delivery',
    eyebrow: 'From our store to your door',
    title: 'Delivery across Nigeria.',
    body: 'Your delivery options are calculated for your state at checkout.',
    href: '/shop',
    action: 'Browse products',
    index: '03',
  },
] as const;

export function MarketplaceBanner() {
  return (
    <section className={styles.section} aria-label="Featured shopping and services">
      <div className={styles.rail}>
        {BANNERS.map((banner) => (
          <article className={`${styles.banner} ${styles[banner.tone]}`} key={banner.title}>
            <span className={styles.index}>{banner.index}</span>
            <div className={styles.content}>
              <p className={styles.eyebrow}>{banner.eyebrow}</p>
              <h2>{banner.title}</h2>
              <p className={styles.body}>{banner.body}</p>
              <Link href={banner.href} className={styles.action}>
                {banner.action} <span aria-hidden="true">→</span>
              </Link>
            </div>
            <span className={styles.art} aria-hidden="true">
              {banner.tone === 'sale' ? '✦' : banner.tone === 'design' ? '⌂' : '↗'}
            </span>
          </article>
        ))}
      </div>
    </section>
  );
}

import Link from 'next/link';

import { CATEGORY_TAXONOMY } from '@/lib/taxonomy';

import styles from './status.module.css';

export const metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <div className={`uk-container uk-container--narrow ${styles.status}`}>
      <p className="uk-eyebrow">404</p>
      <h1>We could not find that page</h1>
      <p className="uk-lede">
        The link may be old, or the product may have sold out and been retired. Here is where most
        people go next.
      </p>

      <div className={styles.actions}>
        <Link className="uk-button" href="/shop">
          Browse everything
        </Link>
        <Link className="uk-button uk-button--ghost" href="/kitchen-design">
          Design a kitchen
        </Link>
      </div>

      <ul className={styles.links}>
        {CATEGORY_TAXONOMY.map((category) => (
          <li key={category.slug}>
            <Link href={`/c/${category.slug}`}>{category.name}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

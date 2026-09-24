import Link from 'next/link';

import styles from './Breadcrumbs.module.css';

export interface Crumb {
  label: string;
  href: string;
}

/**
 * Breadcrumbs, with the current page as plain text rather than a link to
 * itself. Marked up as a list inside a labelled `nav` so a screen reader can
 * skip it, and so "3 of 3" gives the visitor their depth without counting.
 */
export function Breadcrumbs({ trail }: { trail: Crumb[] }) {
  if (trail.length === 0) return null;

  return (
    <nav className={styles.breadcrumbs} aria-label="Breadcrumb">
      <ol>
        {trail.map((crumb, index) => {
          const last = index === trail.length - 1;
          return (
            <li key={crumb.href}>
              {last ? (
                <span aria-current="page">{crumb.label}</span>
              ) : (
                <>
                  <Link href={crumb.href}>{crumb.label}</Link>
                  <span className={styles.sep} aria-hidden="true">
                    /
                  </span>
                </>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

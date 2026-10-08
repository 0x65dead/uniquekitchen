/**
 * The department rail.
 *
 * The home page's problem was not that it lacked content, it was that the first
 * screen on a phone was a headline, two buttons and nothing to touch. Every way
 * into the catalogue was below a full screen of hero: a visitor who did not
 * already know they wanted "Kitchens & Cabinets" had to scroll to find out that
 * eleven departments existed.
 *
 * So the departments come up to meet them — a single horizontal row inside the
 * hero, full-bleed so the cut-off chip at the right edge says "there is more
 * this way" without a scrollbar or an arrow.
 *
 * ── Why it is server-rendered and has no JavaScript ──────────────────────
 *
 * The names come from `CATEGORY_TAXONOMY`, which is a module constant, so this
 * needs no database and no client code: it is in the first HTML the browser
 * receives and works before — and without — hydration. Scrolling is the
 * browser's own, snapped with CSS. A rail that needed JavaScript to scroll
 * would be the one piece of navigation that failed on the connection this shop
 * is built for.
 *
 * The database is not consulted on purpose. `listCategories` would add artwork
 * and counts, but it would also put the one thing that must appear instantly
 * behind a query — and a count next to a department name is a claim ("41 items")
 * that goes stale the moment something is archived.
 */

import Link from 'next/link';

import { CATEGORY_TAXONOMY } from '@/lib/taxonomy';

import { GridIcon } from './icons';

import styles from './CategoryChips.module.css';

export function CategoryChips() {
  return (
    <nav className={styles.wrap} aria-label="Shop by department">
      <ul className={styles.rail}>
        {CATEGORY_TAXONOMY.map((department) => (
          <li key={department.slug}>
            <Link className={styles.chip} href={`/c/${department.slug}`}>
              <GridIcon size={14} />
              {department.name}
            </Link>
          </li>
        ))}
        <li>
          <Link className={`${styles.chip} ${styles.all}`} href="/shop">
            <GridIcon size={14} />
            All products
          </Link>
        </li>
      </ul>
    </nav>
  );
}

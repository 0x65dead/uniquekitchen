'use client';

/**
 * The search sheet's contents, loaded only once somebody reaches for search.
 *
 * Split out of `SearchSheet` to get `Sheet` — and through it the whole drag
 * implementation in `lib/gesture.ts` — out of the bundle every route pays for.
 * `SiteHeader` is in the root layout, so anything it imports statically is in
 * the shared first-load chunk of every page on the site, including the ones
 * where nobody will ever open a sheet.
 *
 * Nothing here is reachable without JavaScript, and nothing here needs to be:
 * the inline `<form action="/shop" method="get">` in `SearchSheet` is the real
 * control and it works unhydrated. This file is the phone-sized improvement on
 * top of it.
 */

import Link from 'next/link';

import { SearchIcon } from './icons';
import { Sheet } from './Sheet';
import styles from './SiteHeader.module.css';

export default function SearchSheetBody({
  open,
  onClose,
  departments,
}: {
  open: boolean;
  onClose: () => void;
  departments: readonly { slug: string; name: string }[];
}) {
  return (
    <Sheet open={open} onClose={onClose} title="Search" variant="sheet">
      <form className={styles.sheetSearch} action="/shop" method="get" role="search">
        <label className="uk-visually-hidden" htmlFor="sheet-search">
          Search products
        </label>
        <div className={styles.sheetSearchRow}>
          <SearchIcon size={18} />
          <input
            id="sheet-search"
            className={styles.sheetSearchInput}
            type="search"
            name="q"
            placeholder="Search kitchens, beds, fabrics…"
            autoComplete="off"
            enterKeyHint="search"
            maxLength={120}
            // The sheet exists to put the keyboard under a field with room
            // around it; opening it without focusing the field would make that
            // two taps.
            autoFocus
          />
        </div>
        <button className="uk-button uk-button--block" type="submit">
          Search
        </button>
      </form>

      <p className={styles.sheetHint}>Or start from a department</p>
      <ul className={styles.sheetChips}>
        {departments.map((department) => (
          <li key={department.slug}>
            <Link href={`/c/${department.slug}`} onClick={onClose}>
              {department.name}
            </Link>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

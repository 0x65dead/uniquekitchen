'use client';

/**
 * Search, as a sheet on a phone.
 *
 * The header's search box is 40-odd pixels tall between a logo and two icons.
 * Tapping it raises the keyboard over most of the screen and leaves the field
 * wedged under the notch with nothing around it — no suggestions, no way back
 * except the browser's own gesture.
 *
 * So on a phone the field hands off to a sheet: the same form, full width, with
 * the departments underneath as a way out for someone who tapped search because
 * they did not know what the thing they want is called.
 *
 * ── The inline form is still the real one ─────────────────────────────────
 *
 * This component renders the existing `<form action="/shop" method="get">`
 * exactly as the header always has. With no JavaScript, or above the phone
 * breakpoint, that form is what is used and nothing here runs. The sheet is an
 * interception on top of a control that already worked — which is the only way
 * to add a gesture to a shop whose entire premise is that it works unhydrated.
 */

import Link from 'next/link';
import { useCallback, useRef, useState } from 'react';

import { SearchIcon } from './icons';
import { Sheet } from './Sheet';
import styles from './SiteHeader.module.css';

/** Matches the CSS breakpoint at which the header stops being cramped. */
const PHONE_MAX = 768;

export function SearchSheet({
  departments,
}: {
  departments: readonly { slug: string; name: string }[];
}) {
  const [open, setOpen] = useState(false);
  const inlineInput = useRef<HTMLInputElement>(null);

  const close = useCallback(() => setOpen(false), []);

  /**
   * Intercept, but only where the sheet is an improvement.
   *
   * On a tablet or a desktop the inline field has room and a sheet would be a
   * modal in front of a control that was perfectly usable. The width is read at
   * the moment of the tap rather than tracked, so a rotated phone is right
   * without a resize listener.
   */
  const intercept = (event: { preventDefault: () => void }) => {
    if (window.innerWidth > PHONE_MAX) return;
    event.preventDefault();
    inlineInput.current?.blur();
    setOpen(true);
  };

  return (
    <>
      <form className={styles.search} action="/shop" method="get" role="search">
        <label className="uk-visually-hidden" htmlFor="site-search">
          Search products
        </label>
        <SearchIcon size={18} />
        <input
          id="site-search"
          ref={inlineInput}
          className={styles.searchInput}
          type="search"
          name="q"
          placeholder="Search kitchens, beds, fabrics…"
          autoComplete="off"
          maxLength={120}
          onMouseDown={intercept}
          onFocus={intercept}
        />
        <button className={styles.searchButton} type="submit">
          Search
        </button>
      </form>

      <Sheet open={open} onClose={close} title="Search" variant="sheet">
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
              // around it; opening it without focusing the field would make
              // that two taps.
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
              <Link href={`/c/${department.slug}`} onClick={close}>
                {department.name}
              </Link>
            </li>
          ))}
        </ul>
      </Sheet>
    </>
  );
}

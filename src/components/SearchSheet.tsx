'use client';

/**
 * Search, as a sheet on a phone.
 *
 * The header's search box is 40-odd pixels tall between a logo and two icons.
 * Tapping it raises the keyboard over most of the screen and leaves the field
 * wedged under the notch with nothing around it — no suggestions, no way back
 * except the browser's own gesture. So on a phone the field hands off to a
 * sheet: the same form, full width, with the departments underneath as a way
 * out for someone who tapped search because they did not know what the thing
 * they want is called.
 *
 * ── The inline form is still the real one ─────────────────────────────────
 *
 * This renders the existing `<form action="/shop" method="get">` exactly as the
 * header always has. With no JavaScript, or above the phone breakpoint, that
 * form is what is used and nothing else here runs. The sheet is an interception
 * on top of a control that already worked — the only way to add a gesture to a
 * shop whose premise is that it works unhydrated.
 *
 * ── Why the sheet is loaded separately ───────────────────────────────────
 *
 * `SiteHeader` is in the root layout, so every module it imports statically
 * lands in the first-load chunk of every route — including `Sheet` and the
 * ~180 lines of pointer arithmetic behind the drag, on pages where no sheet is
 * ever opened. The body is therefore a dynamic import, and this file keeps only
 * the field and a boolean.
 *
 * ── Why it is prefetched rather than merely lazy ──────────────────────────
 *
 * A chunk fetched at the moment of the tap is a chunk fetched over whatever
 * connection the customer has, while they wait. So it is warmed three ways:
 * `touchstart` (a thumb has landed but the tap has not completed), `focus` (the
 * keyboard route in, and a keyboard user has no touchstart), and browser idle.
 * The first two are the realistic 50–150 ms of warning a tap gives; idle covers
 * the case where neither fires and the customer reaches for search later.
 */

import dynamic from 'next/dynamic';
import { useCallback, useEffect, useRef, useState } from 'react';

import { SearchIcon } from './icons';
import styles from './SiteHeader.module.css';

/**
 * One loader, used by both the dynamic component and the prefetch.
 *
 * Webpack keys the chunk by module id, so a manual `import()` and the one
 * `next/dynamic` performs resolve to the same request — warming it here means
 * the render below finds it already in memory rather than fetching twice.
 */
const loadBody = () => import('./SearchSheetBody');

const SearchSheetBody = dynamic(loadBody, { ssr: false });

/** Matches the CSS breakpoint at which the header stops being cramped. */
const PHONE_MAX = 768;

export function SearchSheet({
  departments,
}: {
  departments: readonly { slug: string; name: string }[];
}) {
  const [open, setOpen] = useState(false);
  /**
   * Whether the sheet is in the DOM yet, closed.
   *
   * Separate from `open` on purpose. Fetching the chunk early removed the
   * network from the first tap but left 410 ms of React mounting on a 4x-CPU
   * profile, which is long enough to feel like the tap missed. Mounting it
   * closed as soon as the chunk lands moves that work into the idle time the
   * prefetch was already using, so the tap itself only flips an attribute.
   *
   * It is safe to mount closed because `Sheet` renders its children only while
   * it is present — so the sheet's `autoFocus` input does not exist yet, and
   * pre-mounting cannot raise the keyboard on a customer who never asked for it.
   */
  const [mounted, setMounted] = useState(false);
  const inlineInput = useRef<HTMLInputElement>(null);
  const warmed = useRef(false);

  const close = useCallback(() => setOpen(false), []);

  const warm = useCallback(() => {
    if (warmed.current) return;
    warmed.current = true;
    void loadBody().then(() => setMounted(true));
  }, []);

  // Idle is the backstop for a customer who neither touched nor focused the
  // field early — it costs nothing once the network has gone quiet.
  useEffect(() => {
    const schedule = window.requestIdleCallback;
    const cancel = window.cancelIdleCallback;
    const handle = schedule
      ? schedule.call(window, warm, { timeout: 8000 })
      : window.setTimeout(warm, 4000);
    return () => {
      if (cancel) cancel.call(window, handle);
      else window.clearTimeout(handle);
    };
  }, [warm]);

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
          onTouchStart={warm}
          onPointerEnter={warm}
          onMouseDown={intercept}
          onFocus={(event) => {
            warm();
            intercept(event);
          }}
        />
        <button className={styles.searchButton} type="submit">
          Search
        </button>
      </form>

      {/*
        * Rendered once the chunk has arrived, not on first paint. `next/dynamic`
        * would otherwise request it during the initial render, which is the cost
        * this split exists to avoid — the prefetch above is deliberate and
        * timed, a render-triggered fetch is not.
        */}
      {mounted || open ? (
        <SearchSheetBody open={open} onClose={close} departments={departments} />
      ) : null}
    </>
  );
}

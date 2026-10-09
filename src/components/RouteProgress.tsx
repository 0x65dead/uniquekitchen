'use client';

/**
 * A thin line at the top of the screen while a route is being fetched.
 *
 * `loading.tsx` skeletons are the main answer to "did my tap register" — they
 * replace the page body the instant navigation starts. This covers the gap
 * before that: a server component that is quick to stream still spends a round
 * trip deciding, and on a slow connection the old page sits there looking
 * untapped.
 *
 * ── Why not `useLinkStatus` ───────────────────────────────────────────────
 *
 * It exists in the installed Next and it was the first choice, but it reports
 * the pending state of the *nearest enclosing* `<Link>`. It is built for a
 * spinner inside one link, not for a bar at the top of the document, and using
 * it here would mean rendering a status component inside every link in the app.
 *
 * So this listens for the click instead, and `usePathname` tells it when the
 * navigation finished. The trade is honest: it starts on any same-origin
 * anchor, including one whose navigation is then cancelled, so the bar is
 * capped at a width short of complete and always has a timeout behind it. A bar
 * that occasionally finishes early is a smaller fault than a page that looks
 * dead.
 */

import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import styles from './RouteProgress.module.css';

/** Nothing should sit at "almost there" forever if a navigation is abandoned. */
const GIVE_UP_MS = 12_000;

export function RouteProgress() {
  const pathname = usePathname();
  const [startedFromPath, setStartedFromPath] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  // Arrival changes the path key; this effect only cleans up the abandoned timer.
  useEffect(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, [pathname]);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      // Anything the browser handles specially is not our navigation: a new
      // tab, a download, a modified click, a right click.
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

      const anchor = (event.target as HTMLElement | null)?.closest('a');
      if (!anchor) return;
      if (anchor.target && anchor.target !== '_self') return;
      if (anchor.hasAttribute('download')) return;

      const href = anchor.getAttribute('href');
      if (!href || href.startsWith('#')) return;

      let url: URL;
      try {
        url = new URL(href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      // Same page, different hash: the browser scrolls, nothing is fetched.
      if (url.pathname === window.location.pathname && url.search === window.location.search) {
        return;
      }

      setStartedFromPath(window.location.pathname);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setStartedFromPath(null), GIVE_UP_MS);
    };

    // Capture, so a link whose own handler stops propagation is still seen.
    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('click', onClick, true);
      if (timer.current !== null) window.clearTimeout(timer.current);
    };
  }, []);

  /*
   * Rendered at all times, hidden by opacity. Mounting it on demand would make
   * the first frame of the bar its own layout and paint, which is the one frame
   * it most needs to be cheap.
   */
  return (
    <div
      className={styles.bar}
      data-active={startedFromPath === pathname || undefined}
      aria-hidden="true"
    />
  );
}

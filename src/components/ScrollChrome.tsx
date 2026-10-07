'use client';

/**
 * Gives the header back to the content while you are reading downwards.
 *
 * ── Why a transform and not a collapse ────────────────────────────────────
 *
 * The obvious implementation — shrink the header, hide the department strip —
 * changes the height of a `position: sticky` element. A sticky element keeps its
 * box in normal flow, so changing its height moves everything after it, and
 * because the header is stuck to the top of the viewport the move happens
 * somewhere off-screen and arrives as the page lurching under the thumb. On a
 * project whose CLS budget is 0.05 against a measured 0.0003, that is not a
 * trade worth making for a few pixels of chrome.
 *
 * Sliding the whole header out of view costs nothing in layout: the flow box
 * never changes, only where it is painted. It also gives back more room than a
 * collapse would, and brings the search back with one upward flick.
 *
 * ── Why the state lives on <html> ─────────────────────────────────────────
 *
 * So `SiteHeader` can stay a server component. It renders the cart count and
 * the signed-in name on the server; making it a client component to hold a
 * boolean would move that work into the browser and cost a round trip on the
 * one element that is on every page.
 */

import { useEffect } from 'react';

/** Above this, the header is always shown — the top of a page is not "reading". */
const ALWAYS_VISIBLE_ABOVE = 80;
/** Ignore jitter. A thumb resting on a scrolling page moves it a pixel at a time. */
const DIRECTION_THRESHOLD = 6;

export function ScrollChrome() {
  useEffect(() => {
    const root = document.documentElement;
    let lastY = window.scrollY;
    let frame = 0;

    const apply = () => {
      frame = 0;
      const y = window.scrollY;
      const delta = y - lastY;

      if (y <= ALWAYS_VISIBLE_ABOVE) {
        root.removeAttribute('data-chrome-hidden');
        lastY = y;
        return;
      }

      // A modal has the top layer and the focus; moving the page chrome behind
      // it is motion nobody asked for and can be seen through a backdrop.
      if (document.querySelector('dialog[open]')) return;

      if (delta > DIRECTION_THRESHOLD) {
        root.setAttribute('data-chrome-hidden', '');
        lastY = y;
      } else if (delta < -DIRECTION_THRESHOLD) {
        root.removeAttribute('data-chrome-hidden');
        lastY = y;
      }
    };

    const onScroll = () => {
      // One update per frame. A scroll handler that runs per event is the
      // classic way to make a phone feel slower than the page it is scrolling.
      if (frame === 0) frame = requestAnimationFrame(apply);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame !== 0) cancelAnimationFrame(frame);
      root.removeAttribute('data-chrome-hidden');
    };
  }, []);

  return null;
}

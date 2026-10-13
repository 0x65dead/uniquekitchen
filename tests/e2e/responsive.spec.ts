import { expect, test } from '@playwright/test';

import routes from '../support/responsive-routes.json';

/**
 * No route may scroll sideways, at any width a customer might hold.
 *
 * This file exists because of a real defect and the way it hid. The site was
 * 40px wider than the phone it was being read on, and `body { overflow-x: clip }`
 * in `globals.css` meant nothing scrolled: the extra 40px was simply cut off
 * the right-hand edge of every section instead. A clipped page and a correct
 * page are indistinguishable to a human scrolling, and identical to any
 * assertion made against `body.scrollWidth` — which is why that line is gone
 * and why this assertion is made against the DOCUMENT.
 *
 * Three things are asserted, in the order they catch things:
 *
 *  1. `documentElement.scrollWidth <= clientWidth`. The acceptance test.
 *
 *  2. No `position: fixed` or `sticky` element is wider than the viewport. A
 *     fixed bar cannot grow the document, so it is invisible to (1) while
 *     being perfectly visible to the customer — the bottom tab bar was
 *     430px wide on a 390px screen.
 *
 *  3. No unclipped element extends past the right edge. This is what turns a
 *     failure into a bug report: (1) says the page is wrong, (3) names the
 *     element.
 *
 * What is deliberately NOT asserted is clipped overflow — an element with
 * `overflow: hidden` whose content is wider than its box. Some of that is
 * intentional: `MarketplaceBanner`'s decorative circle is positioned at
 * `right: -70px` and clipped on purpose, and every visually-hidden label is a
 * 1px box containing a sentence. `scripts/responsive/audit.mjs` reports those
 * for review instead, where a human can tell design from defect.
 */

const PHONE_MAX = routes.phoneMaxWidth;

interface Overflow {
  layoutWidth: number;
  documentScrollWidth: number;
  offenders: { selector: string; overshoot: number; width: number }[];
  oversizedFixed: { selector: string; width: number; position: string }[];
}

/** Runs in the page: see the file comment for what each list is for. */
function probe(): Overflow {
  const root = document.documentElement;
  const layoutWidth = root.clientWidth;
  const TOLERANCE = 1;

  const describe = (element: Element): string => {
    const parts: string[] = [];
    let node: Element | null = element;
    for (let depth = 0; node && node !== root && depth < 4; depth += 1) {
      const classes = String(node.className || '')
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        // CSS Module hashes are noise in a failure message.
        .map((name) => name.replace(/^[A-Za-z-]+-module__[A-Za-z0-9_]+__/, ''))
        .slice(0, 2)
        .join('.');
      parts.unshift(
        `${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ''}${classes ? `.${classes}` : ''}`,
      );
      node = node.parentElement;
    }
    return parts.join(' > ');
  };

  const offenders: Overflow['offenders'] = [];
  const oversizedFixed: Overflow['oversizedFixed'] = [];

  for (const element of Array.from(document.body.querySelectorAll('*'))) {
    const style = getComputedStyle(element);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      Number(style.opacity) === 0 ||
      element.getClientRects().length === 0
    ) {
      continue;
    }

    const rect = element.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;

    if (style.position === 'fixed' || style.position === 'sticky') {
      if (rect.width > layoutWidth + TOLERANCE) {
        oversizedFixed.push({
          selector: describe(element),
          width: Math.round(rect.width),
          position: style.position,
        });
      }
      if (style.position === 'fixed') continue;
    }

    // Anything a scrolling or clipping ancestor is responsible for is that
    // ancestor's business: a rail's children legitimately sit off-screen.
    let clipped = false;
    for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
      const overflowX = getComputedStyle(node).overflowX;
      if (overflowX === 'auto' || overflowX === 'scroll' || overflowX === 'hidden' || overflowX === 'clip') {
        clipped = true;
        break;
      }
    }
    if (clipped) continue;

    if (rect.right > layoutWidth + TOLERANCE) {
      offenders.push({
        selector: describe(element),
        overshoot: Math.round(rect.right - layoutWidth),
        width: Math.round(rect.width),
      });
    }
  }

  offenders.sort((a, b) => b.overshoot - a.overshoot);

  return {
    layoutWidth,
    documentScrollWidth: root.scrollWidth,
    offenders: offenders.slice(0, 10),
    oversizedFixed: oversizedFixed.slice(0, 10),
  };
}

for (const width of routes.widths) {
  const phone = width <= PHONE_MAX;

  for (const theme of ['light', 'dark'] as const) {
    test.describe(`${width}px ${theme}`, () => {
      test.use({
        viewport: { width, height: phone ? 844 : 900 },
        colorScheme: theme,
        isMobile: phone,
        hasTouch: phone,
        deviceScaleFactor: 1,
      });

      for (const route of routes.routes) {
        test(`${route.id} does not scroll sideways`, async ({ page }) => {
          await page.goto(route.path, { waitUntil: 'domcontentloaded' });
          // Fonts and images change box sizes, so settle before measuring.
          await page.waitForLoadState('networkidle').catch(() => {});
          const measured = await page.evaluate(probe);

          const report = (label: string, rows: { selector: string }[]) =>
            `${label} at ${width}px (${theme}) on ${route.path}:\n` +
            rows.map((row) => `  ${JSON.stringify(row)}`).join('\n');

          expect(measured.oversizedFixed, report('fixed element wider than the viewport', measured.oversizedFixed)).toEqual([]);
          expect(measured.offenders, report('element past the right edge', measured.offenders)).toEqual([]);
          expect(
            measured.documentScrollWidth,
            `page scrolls sideways at ${width}px (${theme}) on ${route.path}: ` +
              `document is ${measured.documentScrollWidth}px in a ${measured.layoutWidth}px viewport`,
          ).toBeLessThanOrEqual(measured.layoutWidth + 1);
        });
      }
    });
  }
}

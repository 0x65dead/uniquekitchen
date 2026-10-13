/**
 * Responsive overflow audit.
 *
 * Answers one question per route, per width, per theme: does the page scroll
 * sideways, and if so, which element is responsible?
 *
 * Three decisions make the measurement trustworthy, each of which was wrong in
 * the first version of this script and produced misleading output:
 *
 *  - **The baseline is `documentElement.clientWidth`, not `window.innerWidth`.**
 *    A classic scrollbar makes those differ by ~10px, so comparing against
 *    innerWidth passes a page that overflows by less than the scrollbar.
 *
 *  - **Phone widths are measured under real mobile emulation**
 *    (`isMobile`/`hasTouch`), so the viewport meta tag goes through the same
 *    pipeline it does on a handset and scrollbars are overlays that take no
 *    layout space — as on the customer's phone.
 *
 *  - **A box is only an offender if nothing clips it.** Children of a
 *    horizontally scrolling rail legitimately extend past the right edge; the
 *    rail clips them. Counting those reported 24 offenders on a page that does
 *    not overflow at all. So the walk ignores any element with a scrolling or
 *    clipping ancestor, and reports rails and `overflow-x: hidden` separately.
 *
 *   node scripts/responsive/audit.mjs --base http://localhost:3100 --shots
 */
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index === -1 ? fallback : args[index + 1];
};
const BASE = argValue('base', 'http://localhost:3100').replace(/\/+$/, '');
const OUT = argValue('out', 'docs/responsive/evidence');
const WIDTHS = argValue('widths', '320,360,390,430,768,1024,1280').split(',').map(Number);
const THEMES = argValue('themes', 'light,dark').split(',');
const ONLY = argValue('only', null);
const SHOTS = args.includes('--shots');
const LABEL = argValue('label', 'local');

/** Widths at or below this are measured as a phone, above it as a desktop. */
const PHONE_MAX = 430;

/**
 * Every route a customer can reach, including the states that change layout.
 * Admin is excluded: staff-only, behind a login, outside this brief.
 */
const ROUTES = [
  { id: 'home', path: '/' },
  { id: 'shop', path: '/shop' },
  { id: 'shop-query', path: '/shop?q=lace' },
  { id: 'shop-filtered', path: '/shop?category=womens-fashion&sort=price-asc' },
  { id: 'shop-no-results', path: '/shop?q=zzzzqqq' },
  { id: 'department', path: '/c/womens-fashion' },
  { id: 'department-empty', path: '/c/lighting' },
  // Every seeded product is out of stock, so these are the sold-out PDP state —
  // including the long-titled one from the reported screenshots.
  { id: 'product-long-title', path: '/p/material-lace-beautiful-colour' },
  { id: 'product', path: '/p/9l-electric-oven' },
  { id: 'cart-empty', path: '/cart' },
  { id: 'checkout', path: '/checkout' },
  { id: 'kitchen-design', path: '/kitchen-design' },
  { id: 'contact', path: '/contact' },
  { id: 'track', path: '/track' },
  { id: 'sign-in', path: '/sign-in' },
  { id: 'signup', path: '/signup' },
  { id: 'forgot-password', path: '/forgot-password' },
  { id: 'account', path: '/account' },
  { id: 'legal-terms', path: '/legal/terms' },
  { id: 'legal-privacy', path: '/legal/privacy' },
  { id: 'legal-returns', path: '/legal/returns' },
  { id: 'not-found', path: '/this-route-does-not-exist' },
];

/** Evaluated in the page. */
const PROBE = () => {
  const TOLERANCE = 1;
  const root = document.documentElement;
  const layoutWidth = root.clientWidth;

  const describe = (element) => {
    const parts = [];
    let node = element;
    for (let depth = 0; node && node !== root && depth < 5; depth += 1) {
      const classes =
        typeof node.className === 'string' && node.className.trim()
          ? `.${node.className.trim().split(/\s+/).slice(0, 3).join('.')}`
          : '';
      parts.unshift(`${node.tagName.toLowerCase()}${node.id ? `#${node.id}` : ''}${classes}`);
      node = node.parentElement;
    }
    return parts.join(' > ');
  };

  const isVisible = (element, style) =>
    style.display !== 'none' &&
    style.visibility !== 'hidden' &&
    Number(style.opacity) !== 0 &&
    element.getClientRects().length > 0;

  /** True when some ancestor scrolls or clips this box horizontally. */
  const isContained = (element) => {
    for (let node = element.parentElement; node && node !== root; node = node.parentElement) {
      const overflowX = getComputedStyle(node).overflowX;
      if (overflowX === 'auto' || overflowX === 'scroll' || overflowX === 'hidden') return true;
    }
    return false;
  };

  const offenders = [];
  const masked = [];
  const rails = [];
  const fixedWide = [];

  for (const element of document.body.querySelectorAll('*')) {
    const style = getComputedStyle(element);
    if (!isVisible(element, style)) continue;

    const rect = element.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;
    const overflowX = style.overflowX;
    const scrolls = overflowX === 'auto' || overflowX === 'scroll';
    const contentOverflows =
      element.clientWidth > 0 && element.scrollWidth > element.clientWidth + TOLERANCE;

    if (style.position === 'fixed' || style.position === 'sticky') {
      if (rect.right > layoutWidth + TOLERANCE || rect.width > layoutWidth + TOLERANCE) {
        fixedWide.push({
          selector: describe(element),
          position: style.position,
          width: Math.round(rect.width),
          right: Math.round(rect.right),
        });
      }
      // A fixed bar cannot grow the document, so it is not a page offender.
      if (style.position === 'fixed') continue;
    }

    if (scrolls) {
      if (contentOverflows) {
        rails.push({
          selector: describe(element),
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
        });
      }
      continue;
    }

    if (overflowX === 'hidden') {
      if (contentOverflows) {
        masked.push({
          selector: describe(element),
          scrollWidth: element.scrollWidth,
          clientWidth: element.clientWidth,
          overshoot: element.scrollWidth - element.clientWidth,
        });
      }
      continue;
    }

    if (isContained(element)) continue;

    if (rect.right > layoutWidth + TOLERANCE) {
      offenders.push({
        selector: describe(element),
        reason: 'past-right-edge',
        right: Math.round(rect.right),
        width: Math.round(rect.width),
        overshoot: Math.round(rect.right - layoutWidth),
      });
    } else if (contentOverflows) {
      offenders.push({
        selector: describe(element),
        reason: 'content-wider-than-box',
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
        overshoot: element.scrollWidth - element.clientWidth,
      });
    }
  }

  offenders.sort((a, b) => b.overshoot - a.overshoot);

  return {
    layoutWidth,
    innerWidth: window.innerWidth,
    documentScrollWidth: root.scrollWidth,
    overflowPx: Math.max(0, root.scrollWidth - layoutWidth),
    scrollsSideways: root.scrollWidth > layoutWidth + TOLERANCE,
    offenders: offenders.slice(0, 25),
    masked: masked.slice(0, 15),
    rails: rails.slice(0, 15),
    fixedWide: fixedWide.slice(0, 10),
  };
};

async function main() {
  const routes = ONLY ? ROUTES.filter((route) => ONLY.split(',').includes(route.id)) : ROUTES;
  const browser = await chromium.launch({ channel: 'chromium' });
  const results = [];
  await mkdir(OUT, { recursive: true });
  if (SHOTS) await mkdir(join(OUT, 'shots'), { recursive: true });

  for (const theme of THEMES) {
    for (const width of WIDTHS) {
      const phone = width <= PHONE_MAX;
      const context = await browser.newContext({
        colorScheme: theme,
        viewport: { width, height: phone ? 844 : 900 },
        deviceScaleFactor: 1,
        isMobile: phone,
        hasTouch: phone,
        userAgent: phone
          ? 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
          : undefined,
      });
      const page = await context.newPage();

      for (const route of routes) {
        let probe = null;
        let error = null;
        try {
          const response = await page.goto(`${BASE}${route.path}`, {
            waitUntil: 'domcontentloaded',
            timeout: 45_000,
          });
          await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
          await page.waitForTimeout(200);
          probe = await page.evaluate(PROBE);
          probe.status = response?.status() ?? 0;
          if (SHOTS) {
            const file = join(OUT, 'shots', `${LABEL}-${route.id}-${width}-${theme}.png`);
            await page.screenshot({ path: file, fullPage: true });
            probe.screenshot = file;
          }
        } catch (caught) {
          error = String(caught?.message ?? caught).split('\n')[0];
        }
        results.push({ label: LABEL, theme, width, route: route.id, path: route.path, error, ...probe });

        const flag = error ? 'ERR ' : probe.scrollsSideways ? 'OVER' : ' ok ';
        const detail = error
          ? error
          : `+${probe.overflowPx}px (doc=${probe.documentScrollWidth} vw=${probe.layoutWidth})` +
            (probe.offenders.length ? ` offenders=${probe.offenders.length}` : '') +
            (probe.masked.length ? ` masked=${probe.masked.length}` : '') +
            (probe.fixedWide.length ? ` fixed=${probe.fixedWide.length}` : '');
        process.stdout.write(
          `[${flag}] ${theme.padEnd(5)} ${String(width).padStart(4)} ${route.id.padEnd(18)} ${detail}\n`,
        );
      }
      await context.close();
    }
  }

  await browser.close();
  const file = join(OUT, `audit-${LABEL}.json`);
  await writeFile(file, JSON.stringify(results, null, 2));

  const failing = results.filter((row) => row.error || row.scrollsSideways || row.fixedWide?.length);
  process.stdout.write(`\n${results.length} checks · ${failing.length} failing · ${file}\n`);
  return failing.length === 0 ? 0 : 1;
}

main()
  .then((code) => process.exit(code))
  .catch((error) => {
    process.stderr.write(`${error?.stack ?? error}\n`);
    process.exit(2);
  });

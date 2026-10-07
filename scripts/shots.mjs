/**
 * Baseline / after screenshot capture.
 *
 *   node scripts/shots.mjs <out-dir> [base-url]
 *
 * Captures every route in ROUTES at every viewport in VIEWPORTS, so the
 * before/after pairs in FINAL-REPORT.md are produced the same way each time.
 * Viewport list is fixed by the brief (§2.7).
 */
import { chromium } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const OUT = process.argv[2] ?? 'docs/ui-overhaul/baseline/screenshots';
const BASE = process.argv[3] ?? 'http://localhost:3200';

/*
 * THEME=dark captures the dark palette.
 *
 * There is no theme toggle to click — D7 keeps dark mode driven entirely by
 * `prefers-color-scheme` — so the preference is emulated on the context. Half
 * the token set flips, including every shadow and both focus rings, and none of
 * it is visible in a light-only pass.
 */
const THEME = process.env.THEME === 'dark' ? 'dark' : 'light';

const VIEWPORTS = [
  { name: '360x800', width: 360, height: 800, mobile: true },
  // Pixel 7, which is both the width the UI review was recorded at and the
  // device Playwright's `mobile` project emulates, so a screenshot here and a
  // failing E2E assertion describe the same pixels.
  { name: '412x915', width: 412, height: 915, mobile: true },
  { name: '390x844', width: 390, height: 844, mobile: true },
  { name: '768x1024', width: 768, height: 1024, mobile: true },
  { name: '1280x800', width: 1280, height: 800, mobile: false },
  { name: '1440x900', width: 1440, height: 900, mobile: false },
];

const ROUTES = [
  { slug: 'home', path: '/' },
  { slug: 'shop', path: '/shop' },
  { slug: 'category', path: '/c/kitchen-utensils' },
  /*
   * Resolved at run time, not hardcoded.
   *
   * The catalogue is curated through the admin, and the slug this list used to
   * name was archived — so every capture of the most important route in the shop
   * was silently a screenshot of a 404 page. `resolve` asks the live shop for a
   * product it will actually serve; `path` stays as the historical default so a
   * run against an empty shop still has something to report.
   */
  {
    slug: 'product',
    path: '/p/5-burner-gas-cooker-electric-oven',
    resolve: (page) =>
      page.evaluate(() => document.querySelector('a[href^="/p/"]')?.getAttribute('href') ?? null),
  },
  { slug: 'cart-empty', path: '/cart' },
  { slug: 'search-no-results', path: '/shop?q=zzzzqqq' },
  // Captured in the baseline as `404-kitchen-design` — the route did not
  // exist then. The slug changed with the page; the baseline files keep their
  // original names, which is the honest record of what was there.
  { slug: 'kitchen-design', path: '/kitchen-design' },
  {
    slug: 'kitchen-design-sent',
    // The confirmation page 404s without a grant cookie, by design — KQ
    // references are sequential and a URL is shared and logged. So it cannot
    // be visited; it has to be earned by really sending an enquiry.
    //
    // One phone number for all five viewports on purpose: submissions are
    // de-duplicated per (phone, layout) for fifteen minutes, so a five-viewport
    // pass leaves exactly one enquiry in the database, not five.
    async visit(page, base) {
      await page.goto(base + '/kitchen-design', { waitUntil: 'load', timeout: 60_000 });
      await page.locator('label').filter({ has: page.getByRole('radio', { name: 'L-shaped', exact: true }) }).click();
      await page.getByRole('textbox', { name: 'Length' }).fill('3200');
      await page.getByRole('textbox', { name: 'Width' }).fill('2400');
      await page.locator('label').filter({ has: page.getByRole('radio', { name: 'Modern', exact: true }) }).click();
      await page.getByRole('textbox', { name: 'Your name' }).fill('Screenshot Pass');
      await page.getByRole('textbox', { name: 'Phone number' }).fill('08039000001');
      await page.getByRole('combobox', { name: 'State' }).selectOption('Lagos');
      await page.getByRole('button', { name: 'Send my request' }).click();
      await page.waitForURL(/\/kitchen-design\/sent/, { timeout: 60_000 });
      await page.waitForLoadState('load');
      // A server-action redirect gives `waitForNavigation` nothing to return,
      // so reporting its status logged every one of these as a failure while
      // the screenshots were perfectly good. The status here is earned by
      // checking the page really is the confirmation — a reference on it —
      // rather than read off a response object that does not exist.
      const reference = await page.getByText(/KQ-\d{8}-\d+/).first().textContent();
      if (!reference) throw new Error('confirmation page rendered without a reference');
      return { status: () => 200 };
    },
  },
];

// ONLY=1280x800,1440x900 re-runs just those viewports. Useful on a loaded box,
// where a full five-viewport pass can be OOM-killed partway through.
const only = process.env.ONLY?.split(',').map((v) => v.trim()).filter(Boolean);
const targets = only?.length ? VIEWPORTS.filter((v) => only.includes(v.name)) : VIEWPORTS;

// ROUTES=kitchen-design-sent re-runs one page across every viewport, which is
// what you want when a single capture is wrong and a full pass is 40 shots.
const onlyRoutes = process.env.ROUTES?.split(',').map((v) => v.trim()).filter(Boolean);
const routeTargets = onlyRoutes?.length ? ROUTES.filter((r) => onlyRoutes.includes(r.slug)) : ROUTES;

const results = [];

for (const vp of targets) {
  // One browser per viewport. Reusing a single instance across all five grew
  // its heap until Chromium was OOM-killed mid-capture on a 8GB box.
  const browser = await chromium.launch({
    args: ['--disable-dev-shm-usage', '--no-sandbox'],
  });
  const ctx = await browser.newContext({
    colorScheme: THEME,
    // 2x on phones where it matters and the canvas is small; 1x on desktop
    // where a full-page 2x shot is four times the pixels for little gain.
    deviceScaleFactor: vp.mobile ? 2 : 1,
    viewport: { width: vp.width, height: vp.height },
    isMobile: vp.mobile,
    hasTouch: vp.mobile,
    userAgent: vp.mobile
      ? 'Mozilla/5.0 (Linux; Android 12; moto g power) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Mobile Safari/537.36'
      : undefined,
  });
  const page = await ctx.newPage();
  const dir = path.join(OUT, vp.name);
  await mkdir(dir, { recursive: true });

  // One visit to the shop answers every `resolve` in the route list.
  const resolved = new Map();
  if (routeTargets.some((r) => r.resolve)) {
    try {
      await page.goto(`${BASE}/shop`, { waitUntil: 'load', timeout: 60_000 });
      for (const route of routeTargets.filter((r) => r.resolve)) {
        const found = await route.resolve(page);
        if (found) resolved.set(route.slug, found);
      }
    } catch {
      /* fall back to each route's static path */
    }
  }

  for (const route of routeTargets) {
    const file = path.join(dir, `${route.slug}.png`);
    const target = resolved.get(route.slug) ?? route.path;
    try {
      const res = route.visit
        ? await route.visit(page, BASE)
        : await page.goto(BASE + target, {
            // Not `networkidle`. This app never reaches it: the header and
            // tap bar prefetch their routes, and two of those prefetches
            // 404 and retry, so there is always a request in flight and
            // every capture times out at 60s having written nothing. `load`
            // already waits for the images in the initial HTML, which is
            // what a screenshot needs.
            waitUntil: 'load',
            timeout: 60_000,
          });
      // Settle fonts and any late layout before capturing. Waiting on
      // `fonts.ready` rather than guessing means the 400ms is only covering
      // layout shift, not a webfont swap mid-shot.
      await page.evaluate(() => document.fonts.ready);
      // A full-page shot expands the scrollport to the height of the document,
      // and the sticky header then sticks to the bottom of *that* — so it came
      // out painted halfway down the page with an empty band where it belongs,
      // which reads as a broken header to anyone reviewing the evidence. It is
      // not: in a real viewport it sits at top 0. A sticky element occupies its
      // normal flow position anyway, so pinning it to `static` for the capture
      // moves nothing and shows the page exactly as it looks at scroll 0.
      // The fixed tap bar has the mirror-image problem: it paints at the
      // bottom edge of the *initial* viewport, which lands it a tenth of the
      // way down a tall page, interrupting the content. Pinned to static it
      // renders at the end of the document, where the layout already reserves
      // space for it. Both rules are capture-only and neither moves anything
      // a customer sees.
      await page.addStyleTag({
        content: 'header,nav[aria-label="Primary"]{position:static!important}',
      });
      await page.waitForTimeout(400);
      await page.screenshot({ path: file, fullPage: true });
      results.push({ vp: vp.name, route: route.slug, status: res?.status() ?? 0, file, target });
      process.stdout.write(
        `  ${vp.name.padEnd(9)} ${route.slug.padEnd(20)} ${res?.status()}` +
          `${resolved.has(route.slug) ? `  (${target})` : ''}\n`,
      );
    } catch (err) {
      results.push({ vp: vp.name, route: route.slug, status: 'ERROR', error: err.message });
      process.stdout.write(`  ${vp.name.padEnd(9)} ${route.slug.padEnd(20)} ERROR ${err.message.split('\n')[0]}\n`);
    }
  }
  await ctx.close();
  await browser.close();
}

const failed = results.filter((r) => r.status !== 200);
console.log(`\n${results.length} captured (${THEME}), ${failed.length} non-200`);
for (const f of failed) console.log(`  ${f.vp} ${f.route} -> ${f.status}`);

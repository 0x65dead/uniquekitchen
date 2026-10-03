/**
 * Performance budget measurement.
 *
 * The gate for this project sets numeric budgets — CLS under 0.05, first-load JS
 * not growing more than ~15 KB gzipped per route, a tap answered in under 100 ms
 * — and nothing in the repository measured any of them. `axe-scan.mjs` covers
 * accessibility and `shots.mjs` covers appearance; this covers speed.
 *
 *   NEXT_DIST_DIR=.next-s1 npx next start -p 3301 &
 *   node scripts/perf.mjs .next-s1 http://127.0.0.1:3301 [out.md]
 *
 * ── Why not Lighthouse ────────────────────────────────────────────────────
 *
 * D13 says Lighthouse runs through `npx`, which needs a registry fetch at the
 * moment it is wanted, and it reports a composite score where what is actually
 * needed is four numbers that can be diffed between two builds. Playwright's
 * chromium is already installed and `zlib` is in the standard library, so this
 * adds nothing to the dependency tree.
 *
 * ── What the numbers are, and are not ─────────────────────────────────────
 *
 * LCP and CLS are read from the browser's own PerformanceObserver entries, so
 * they are the same metrics a field tool would report — but gathered in one
 * scripted load on a throttled desktop Chromium, not from real visitors. They
 * are comparable between two runs of this script, which is what a budget needs,
 * and they are not a substitute for field data.
 *
 * INP cannot be synthesised: it is a field metric over real interactions. What
 * is measured instead is honest about itself — `tapToPaint`, the time from
 * dispatching a click to the next frame being painted. That is the number the
 * "tap answered in under 100 ms" budget is really about.
 *
 * Throttling matches `bad-day.spec.ts`'s project (4× CPU, Slow 4G) so a
 * regression here and a timeout there describe the same machine.
 */

import { gzipSync } from 'node:zlib';
import { readFileSync, existsSync } from 'node:fs';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { chromium } from '@playwright/test';

const DIST = process.argv[2] ?? '.next';
const BASE = process.argv[3] ?? 'http://127.0.0.1:3301';
const OUT = process.argv[4] ?? null;

/** Slow 4G, the same shape Playwright's own throttling helper uses. */
const NETWORK = {
  offline: false,
  downloadThroughput: (400 * 1024) / 8,
  uploadThroughput: (400 * 1024) / 8,
  latency: 400,
};
const CPU_THROTTLE = 4;

/*
 * Storefront routes worth a budget, with the app-router page key each maps to.
 *
 * Product and category paths are resolved from the live site rather than
 * hardcoded: the catalogue is curated through the admin, so a slug that was
 * published when this script was written is not necessarily published when it
 * runs, and a 404 would be measured as a very fast page.
 */
const ROUTES = [
  { slug: 'home', path: '/', page: '/page' },
  { slug: 'shop', path: '/shop', page: '/shop/page' },
  { slug: 'cart', path: '/cart', page: '/cart/page' },
  { slug: 'signin', path: '/signin', page: '/signin/page' },
  { slug: 'kitchen-design', path: '/kitchen-design', page: '/kitchen-design/page' },
  { slug: 'product', path: null, page: '/p/[slug]/page' },
  { slug: 'category', path: null, page: '/c/[slug]/page' },
];

/* ------------------------------------------------------ first-load JS -- */

/**
 * The gzipped weight of the JavaScript a route loads before it is interactive.
 *
 * `app-build-manifest.json` lists every chunk a page needs, and
 * `build-manifest.json` lists the ones the root shell loads regardless. The
 * union, deduplicated, is what the browser fetches on a cold navigation — which
 * is the number Next prints as "First Load JS" and the number the budget names.
 */
function firstLoadJs() {
  const appManifest = JSON.parse(readFileSync(join(DIST, 'app-build-manifest.json'), 'utf8'));
  const buildManifest = JSON.parse(readFileSync(join(DIST, 'build-manifest.json'), 'utf8'));
  const root = buildManifest.rootMainFiles ?? [];

  const sizes = new Map();
  const gzipped = (file) => {
    if (sizes.has(file)) return sizes.get(file);
    const path = join(DIST, file);
    const size = existsSync(path) ? gzipSync(readFileSync(path)).length : 0;
    sizes.set(file, size);
    return size;
  };

  const out = {};
  for (const [page, files] of Object.entries(appManifest.pages)) {
    const unique = [...new Set([...root, ...files])].filter((f) => f.endsWith('.js'));
    out[page] = unique.reduce((total, file) => total + gzipped(file), 0);
  }
  return out;
}

/* --------------------------------------------------------- field-ish -- */

/**
 * LCP, CLS and tap-to-paint for one URL on a throttled page.
 *
 * The observers are installed through an init script so they are listening
 * before the document starts parsing — registered after `goto` they would miss
 * the entries they exist to catch, and report a suspiciously good zero.
 */
async function measure(browser, url) {
  const ctx = await browser.newContext({
    viewport: { width: 412, height: 915 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();

  await page.addInitScript(() => {
    window.__perf = { lcp: 0, cls: 0, shifts: 0 };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) window.__perf.lcp = entry.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        // Shifts the user caused by scrolling or typing are excluded from CLS
        // by definition; `hadRecentInput` is how the entry says so.
        if (!entry.hadRecentInput) {
          window.__perf.cls += entry.value;
          window.__perf.shifts += 1;
        }
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });

  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', NETWORK);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU_THROTTLE });

  let status = 0;
  try {
    const response = await page.goto(url, { waitUntil: 'load', timeout: 120_000 });
    status = response?.status() ?? 0;
    await page.evaluate(() => document.fonts.ready);
    // CLS keeps accruing after load — a late webfont swap or a lazy image
    // settling is exactly what it is meant to catch, so give it a moment.
    await page.waitForTimeout(2500);
  } catch (error) {
    await ctx.close();
    return { status: 'ERROR', error: error.message.split('\n')[0] };
  }

  const perf = await page.evaluate(() => window.__perf);
  await ctx.close();
  return { status, lcp: Math.round(perf.lcp), cls: Number(perf.cls.toFixed(4)), shifts: perf.shifts };
}

/**
 * Time from a click reaching the page to the next frame being painted.
 *
 * Deliberately not throttled: this budget is about whether the application
 * answers a tap optimistically or waits for a server, and a 4× CPU penalty
 * would measure the throttle instead of the decision. Returns null when the
 * control is not on the page, which is a fact worth printing rather than a zero.
 */
async function tapToPaint(browser, url, selector) {
  const ctx = await browser.newContext({
    viewport: { width: 412, height: 915 },
    isMobile: true,
    hasTouch: true,
  });
  const page = await ctx.newPage();
  try {
    await page.goto(url, { waitUntil: 'load', timeout: 60_000 });
    await page.evaluate(() => document.fonts.ready);
    // Hydration has to have finished, or the click posts the form natively, the
    // page navigates, and what gets measured is a round trip rather than the
    // application's own answer to a tap.
    await page.waitForTimeout(1500);

    const target = page.locator(selector).first();
    if ((await target.count()) === 0) {
      await ctx.close();
      return { ms: null, why: 'control not on the page' };
    }
    await target.scrollIntoViewIfNeeded();

    /*
     * Click, then wait for the first DOM mutation anywhere — a label becoming
     * "Adding…", a count changing, a toast appearing. That is "visual feedback"
     * as the budget means it, and it does not assume which mechanism provides
     * it, so the same measurement keeps working once the action becomes
     * optimistic.
     *
     * A server action does not navigate (it posts and re-renders), so the
     * execution context survives the click. The 2s cap distinguishes "slow" from
     * "nothing happened at all", which are different failures.
     */
    const result = await page.evaluate(async (sel) => {
      const el = document.querySelector(sel);
      if (!el) return { ms: null, why: 'control vanished' };
      return await new Promise((resolve) => {
        const started = performance.now();
        const observer = new MutationObserver(() => {
          observer.disconnect();
          requestAnimationFrame(() =>
            resolve({ ms: performance.now() - started, why: null }),
          );
        });
        observer.observe(document.body, {
          subtree: true,
          childList: true,
          characterData: true,
          attributes: true,
        });
        setTimeout(() => {
          observer.disconnect();
          resolve({ ms: null, why: 'no DOM change within 2s of the tap' });
        }, 2000);
        el.click();
      });
    }, selector);

    await ctx.close();
    return { ms: result.ms === null ? null : Math.round(result.ms), why: result.why };
  } catch (error) {
    await ctx.close();
    return { ms: null, why: error.message.split('\n')[0] };
  }
}

/* -------------------------------------------------------------- main -- */

/** Ask the running site for a slug it will actually serve. */
async function resolveDynamicPaths(browser) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const found = { product: null, category: null };
  try {
    await page.goto(`${BASE}/shop`, { waitUntil: 'load', timeout: 60_000 });
    found.product = await page.evaluate(
      () => document.querySelector('a[href^="/p/"]')?.getAttribute('href') ?? null,
    );
    found.category = await page.evaluate(
      () => document.querySelector('a[href^="/c/"]')?.getAttribute('href') ?? null,
    );
  } catch {
    /* leave both null; the caller reports them as unresolved */
  }
  await ctx.close();
  return found;
}

const weights = firstLoadJs();
const browser = await chromium.launch({ args: ['--disable-dev-shm-usage', '--no-sandbox'] });
const dynamic = await resolveDynamicPaths(browser);

/**
 * How many times each route is loaded. Default three.
 *
 * One reading is not a measurement. The product page, with the same bytes to
 * within 2%, reported LCP at 17,488 ms and then at 23,452 ms minutes apart on
 * this profile — a 34% spread. A before/after built on single readings cannot
 * tell a regression from a bad afternoon, so every number below is a median and
 * every number is reported with its range.
 */
const RUNS = Math.max(1, Number(process.env.PERF_RUNS ?? 3));

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
};

const rows = [];
for (const route of ROUTES) {
  const path = route.path ?? dynamic[route.slug];
  if (!path) {
    rows.push({ ...route, status: 'NO ROUTE', js: weights[route.page] ?? 0 });
    process.stdout.write(`  ${route.slug.padEnd(16)} no published ${route.slug} to measure\n`);
    continue;
  }

  const attempts = [];
  for (let run = 0; run < RUNS; run += 1) attempts.push(await measure(browser, BASE + path));

  // A route that errored on any run is reported as errored rather than having
  // the bad run quietly dropped out of the median.
  const failed = attempts.find((a) => a.status === 'ERROR');
  const js = weights[route.page] ?? 0;

  if (failed) {
    rows.push({ ...route, path, js, ...failed });
    process.stdout.write(`  ${route.slug.padEnd(16)} ERROR  ${failed.error ?? ''}\n`);
    continue;
  }

  const lcps = attempts.map((a) => a.lcp);
  const clss = attempts.map((a) => a.cls);
  const result = {
    status: attempts[0].status,
    lcp: median(lcps),
    lcpMin: Math.min(...lcps),
    lcpMax: Math.max(...lcps),
    cls: Number(median(clss.map((c) => c * 1e6)) / 1e6).toFixed(4),
    clsMax: Math.max(...clss),
    shifts: median(attempts.map((a) => a.shifts)),
    runs: RUNS,
  };
  rows.push({ ...route, path, js, ...result });
  process.stdout.write(
    `  ${route.slug.padEnd(16)} ${String(result.status).padEnd(6)} ` +
      `LCP ${String(result.lcp).padStart(6)}ms [${result.lcpMin}-${result.lcpMax}]  ` +
      `CLS ${String(result.cls).padStart(7)}  JS ${(js / 1024).toFixed(1).padStart(6)} KB\n`,
  );
}

/*
 * The two interactions the budget names. Both are measured on the live page by
 * selector, so when a later phase makes them optimistic the number moves here
 * rather than in a claim.
 */
const taps = {};
if (dynamic.product) {
  // Scoped to the forms themselves. A bare `button[type="submit"]` matches the
  // header's search button first, which really does navigate — that measured a
  // page load and reported it as a missing control.
  taps['add to cart'] = await tapToPaint(
    browser,
    BASE + dynamic.product,
    'form:has(input[name="quantity"]) button[type="submit"]',
  );
  taps['wishlist save'] = await tapToPaint(
    browser,
    BASE + dynamic.product,
    'form:has(input[name="next"]) button[type="submit"]',
  );
}
for (const [label, result] of Object.entries(taps)) {
  const shown = result.ms === null ? `— (${result.why})` : `${result.ms} ms`;
  process.stdout.write(`  ${label.padEnd(16)} tap → paint ${shown}\n`);
}

await browser.close();

const table = [
  '| Route | Status | LCP median (ms) | LCP range | CLS | Shifts | First-load JS (gz) |',
  '|---|---|---|---|---|---|---|',
  ...rows.map(
    (r) =>
      `| \`${r.path ?? r.slug}\` | ${r.status} | ${r.lcp ?? '—'} | ` +
      `${r.lcpMin === undefined ? '—' : `${r.lcpMin}–${r.lcpMax}`} | ${r.cls ?? '—'} | ` +
      `${r.shifts ?? '—'} | ${(r.js / 1024).toFixed(1)} KB |`,
  ),
].join('\n');

const tapTable = [
  '| Interaction | Tap → paint |',
  '|---|---|',
  ...Object.entries(taps).map(
    ([k, v]) => `| ${k} | ${v.ms === null ? `— (${v.why})` : `${v.ms} ms`} |`,
  ),
].join('\n');

const report =
  `Measured ${new Date().toISOString()} against ${BASE} (dist \`${DIST}\`).\n` +
  `412×915, 4× CPU throttle, Slow 4G for LCP/CLS; unthrottled for tap → paint.\n` +
  `LCP and CLS are medians of ${RUNS} loads per route, with the observed range.\n\n` +
  `${table}\n\n${tapTable}\n`;

console.log(`\n${report}`);
if (OUT) {
  writeFileSync(OUT, report);
  console.log(`written to ${OUT}`);
}

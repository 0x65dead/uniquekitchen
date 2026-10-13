/**
 * Accessibility checks that belong to a responsive change.
 *
 * Three things the overflow audit cannot see:
 *
 *  - **Touch target size.** A control smaller than 44×44dp is hard to hit on a
 *    phone. Links inside running prose are reported separately rather than as
 *    failures: WCAG 2.2's target-size criterion exempts targets in a sentence,
 *    and lumping them in buries the real ones under dozens of body links.
 *
 *  - **Text at 200%.** The root font size is doubled and the page re-measured.
 *    Type in this project is set in rem, so everything should grow and reflow;
 *    what this catches is a box with a pixel height that then clips its own
 *    text, and any layout that only fits at the default size.
 *
 *  - **axe-core**, at WCAG 2.2 AA, which is the brief's bar.
 *
 *   node scripts/responsive/a11y.mjs --base http://localhost:3200
 */
import { chromium } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index === -1 ? fallback : args[index + 1];
};
const BASE = argValue('base', 'http://localhost:3200').replace(/\/+$/, '');
const OUT = argValue('out', 'docs/responsive/evidence');
const WIDTHS = argValue('widths', '320,390').split(',').map(Number);

/** The five flows the brief calls the top ones. */
const FLOWS = [
  { id: 'home', path: '/' },
  { id: 'shop', path: '/shop' },
  { id: 'product', path: '/p/material-lace-beautiful-colour' },
  { id: 'cart', path: '/cart' },
  { id: 'checkout', path: '/checkout' },
];

const TARGETS = () => {
  const MIN = 44;
  const SELECTOR = 'a[href], button, input, select, textarea, summary, [role="button"], [tabindex]:not([tabindex="-1"])';
  const label = (el) => {
    const classes = String(el.className || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((name) => name.replace(/^[A-Za-z-]+-module__[A-Za-z0-9_]+__/, ''))
      .slice(0, 2)
      .join('.');
    return `${el.tagName.toLowerCase()}${classes ? `.${classes}` : ''}`;
  };
  /** A link whose parent is running prose is exempt. */
  const inProse = (el) => {
    const parent = el.parentElement;
    if (!parent) return false;
    if (!['P', 'LI', 'SPAN', 'SMALL', 'DD', 'DT', 'LABEL'].includes(parent.tagName)) return false;
    return (parent.textContent ?? '').trim().length > (el.textContent ?? '').trim().length + 12;
  };

  const visible = (el) => {
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && el.getClientRects().length > 0;
  };

  /*
   * Index every link destination that IS reachable through a target big enough
   * to tap. WCAG 2.2's target-size criterion is met when an equivalent control
   * on the same page is large enough, and a product card is the usual case: a
   * 31px two-line title next to a 180px photograph that goes to the same
   * place. Without this distinction the count is dominated by second links to
   * destinations that are already comfortably tappable, and the handful that
   * are genuinely unreachable by thumb are lost in it.
   */
  const bigEnoughHrefs = new Set();
  for (const el of document.querySelectorAll('a[href]')) {
    if (!visible(el)) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width >= MIN - 0.5 && rect.height >= MIN - 0.5) bigEnoughHrefs.add(el.getAttribute('href'));
  }

  const small = [];
  const proseLinks = [];
  const hasLargerEquivalent = [];
  for (const el of document.querySelectorAll(SELECTOR)) {
    if (!visible(el)) continue;
    if (el.type === 'hidden') continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    /*
     * A control clipped to a pixel is visually hidden on purpose — the native
     * <select> behind `PremiumSelect`'s enhanced control, for instance. The
     * thing a finger lands on is its visible replacement, so this is not a
     * target-size finding.
     */
    if (rect.width <= 1 || rect.height <= 1) continue;
    if (rect.width >= MIN - 0.5 && rect.height >= MIN - 0.5) continue;
    const entry = { selector: label(el), width: Math.round(rect.width), height: Math.round(rect.height),
                    text: (el.textContent ?? '').trim().slice(0, 30) };
    const href = el.tagName === 'A' ? el.getAttribute('href') : null;
    if (inProse(el)) proseLinks.push(entry);
    else if (href && bigEnoughHrefs.has(href)) hasLargerEquivalent.push({ ...entry, href });
    else small.push(entry);
  }
  return { small, proseLinks, hasLargerEquivalent };
};

const CLIPPED_TEXT = () => {
  const clipped = [];
  for (const el of document.body.querySelectorAll('*')) {
    const style = getComputedStyle(el);
    if (style.display === 'none' || el.getClientRects().length === 0) continue;
    const ownText = Array.from(el.childNodes).some(
      (node) => node.nodeType === 3 && (node.textContent ?? '').trim().length > 0,
    );
    if (!ownText) continue;
    // A clamped line count is a deliberate truncation; a box too short for one
    // line of its own text is not.
    const clamp = style.webkitLineClamp;
    const hidden = style.overflow === 'hidden' || style.overflowY === 'hidden' || style.overflowX === 'hidden';
    if (!hidden) continue;
    // A clamped line count and an ellipsis are both deliberate truncations
    // that stay deliberate at any text size; a box that simply cuts its text
    // off is not.
    if (clamp && clamp !== 'none') continue;
    if (style.textOverflow === 'ellipsis') continue;
    // Visually-hidden text is a sentence inside a 1px box by design.
    if (el.clientWidth <= 1 || el.clientHeight <= 1) continue;
    if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) {
      clipped.push({
        selector: `${el.tagName.toLowerCase()}.${String(el.className || '').split(/\s+/)[0]}`,
        scrollHeight: el.scrollHeight, clientHeight: el.clientHeight,
        scrollWidth: el.scrollWidth, clientWidth: el.clientWidth,
        text: (el.textContent ?? '').trim().slice(0, 40),
      });
    }
  }
  return clipped.slice(0, 15);
};

const axeSource = await readFile('node_modules/axe-core/axe.min.js', 'utf8');
const browser = await chromium.launch({ channel: 'chromium' });
const results = [];
await mkdir(OUT, { recursive: true });

for (const width of WIDTHS) {
  const context = await browser.newContext({
    viewport: { width, height: 844 }, isMobile: width <= 430, hasTouch: width <= 430, deviceScaleFactor: 1,
  });
  const page = await context.newPage();

  for (const flow of FLOWS) {
    await page.goto(`${BASE}${flow.path}`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(200);

    const targets = await page.evaluate(TARGETS);

    await page.addScriptTag({ content: axeSource });
    const axe = await page.evaluate(async () => {
      const run = await window.axe.run(document, {
        runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      });
      return run.violations.map((violation) => ({
        id: violation.id, impact: violation.impact, help: violation.help,
        nodes: violation.nodes.length,
        sample: violation.nodes.slice(0, 2).map((node) => node.target.join(' ')),
      }));
    });

    // 200% text: double the root font size and look for overflow and clipping.
    await page.evaluate(() => {
      document.documentElement.style.setProperty('font-size', '200%', 'important');
    });
    await page.waitForTimeout(300);
    const scaled = await page.evaluate(() => ({
      overflowPx: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
    }));
    const scaledClipped = await page.evaluate(CLIPPED_TEXT);
    await page.evaluate(() => document.documentElement.style.removeProperty('font-size'));

    results.push({ width, flow: flow.id, path: flow.path, targets, axe, scaled: { ...scaled, clipped: scaledClipped } });

    const blockers = axe.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    process.stdout.write(
      `${String(width).padStart(4)} ${flow.id.padEnd(9)} ` +
        `targets<44: ${String(targets.small.length).padStart(2)} ` +
        `(+${targets.hasLargerEquivalent.length} with a larger equivalent, ` +
        `${targets.proseLinks.length} in prose) · ` +
        `axe: ${axe.length} violations (${blockers.length} serious+) · ` +
        `200%: +${scaled.overflowPx}px, ${scaledClipped.length} clipped\n`,
    );
  }
  await context.close();
}

await browser.close();
const file = join(OUT, 'a11y.json');
await writeFile(file, JSON.stringify(results, null, 2));
process.stdout.write(`\nwritten ${file}\n`);

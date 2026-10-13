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

/**
 * Focus rings: declared for every control, and not clipped away.
 *
 * `globals.css` draws focus as `box-shadow: 0 0 0 2px …, 0 0 0 4px …`, painted
 * up to 4px OUTSIDE the border box — and a box-shadow is clipped by any
 * ancestor with a clipping overflow. A control that fills such an ancestor
 * exactly shows no ring at all. axe cannot see that; it is geometry.
 *
 * The rings are found by MATCHING RULES rather than by focusing elements, and
 * that is not a shortcut — it is the only way to get a true answer here.
 * Chromium does not apply `:focus-visible` to a programmatically focused text
 * input, but does to a programmatically focused link, so a probe that calls
 * `.focus()` and reads the computed style reports every input on the site as
 * having no focus ring at all. (Measured: `input[type=number].input` matches
 * `:focus-visible` false under `.focus()`, while `FilterPanel.module.css`
 * plainly gives it `box-shadow: var(--uk-focus-ring)`.)
 *
 * So: collect every `:focus-visible` and `:focus-within` rule from the
 * stylesheets, ask which of them would match this element or an ancestor, and
 * read the ring geometry out of the declaration — resolving the one level of
 * `var()` that the ring tokens use, since only the lengths matter.
 *
 * What this cannot tell you is whether a ring is distinguishable once painted.
 * Contrast is not checked here.
 */
const FOCUS_RINGS = () => {
  const SELECTOR = 'a[href], button, input, select, textarea, summary, [role="button"], [tabindex]:not([tabindex="-1"])';
  const CLIPPING = ['hidden', 'clip', 'auto', 'scroll'];
  const root = document.documentElement;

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

  /** Substitute custom properties one level deep; only lengths matter here. */
  const resolveVars = (value) =>
    value.replace(/var\((--[\w-]+)(?:\s*,[^)]*)?\)/g, (_, name) => {
      const resolved = getComputedStyle(root).getPropertyValue(name).trim();
      return resolved || '0px';
    });

  /** Collect focus rules, recursing through @media and friends. */
  const focusVisibleRules = [];
  const focusWithinRules = [];
  const walk = (rules) => {
    for (const rule of rules) {
      if (rule.cssRules) {
        // A media rule that does not apply to this viewport is irrelevant.
        if (rule.media && !matchMedia(rule.media.mediaText).matches) continue;
        walk(rule.cssRules);
        continue;
      }
      if (!rule.selectorText || !rule.style) continue;
      const ring = `${rule.style.getPropertyValue('box-shadow')} ${rule.style.getPropertyValue('outline')} ${rule.style.getPropertyValue('outline-width')} ${rule.style.getPropertyValue('border-color')} ${rule.style.getPropertyValue('background')}`.trim();
      if (!ring) continue;
      if (rule.selectorText.includes(':focus-visible')) {
        focusVisibleRules.push({
          selector: rule.selectorText,
          boxShadow: rule.style.getPropertyValue('box-shadow'),
          outlineWidth: rule.style.getPropertyValue('outline-width'),
          outlineStyle: rule.style.getPropertyValue('outline-style') || rule.style.getPropertyValue('outline'),
          outlineOffset: rule.style.getPropertyValue('outline-offset'),
        });
      } else if (rule.selectorText.includes(':focus-within') || rule.selectorText.includes(':focus')) {
        focusWithinRules.push({ selector: rule.selectorText });
      }
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      walk(Array.from(sheet.cssRules));
    } catch {
      // A stylesheet we cannot read; nothing to do about it here.
    }
  }

  /**
   * Strip the focus pseudo so the selector can be tested against an element.
   * A bare `:focus-visible` — which is how `globals.css` gives every control
   * its ring — strips to nothing, and nothing means "any element", so it
   * becomes `*` rather than being dropped.
   */
  const withoutFocusPseudo = (selector) =>
    selector
      .split(',')
      .map((part) => part.replace(/:focus-visible|:focus-within|:focus/g, '').trim())
      .map((part) => (part === '' ? '*' : part));

  /** The declared ring for an element: its outside extent, or inset. */
  const declaredRing = (el) => {
    let extent = 0;
    let inset = false;
    let found = false;
    for (const rule of focusVisibleRules) {
      const matched = withoutFocusPseudo(rule.selector).some((part) => {
        try {
          return el.matches(part);
        } catch {
          return false;
        }
      });
      if (!matched) continue;
      found = true;
      const shadow = resolveVars(rule.boxShadow || '');
      if (shadow && shadow !== 'none') {
        for (const layer of shadow.split(/,(?![^(]*\))/)) {
          const lengths = (layer.match(/-?\d*\.?\d+px/g) ?? []).map(parseFloat);
          if (lengths.length === 0) continue;
          if (layer.includes('inset')) { inset = true; continue; }
          const [x = 0, y = 0, , spread = 0] = lengths;
          extent = Math.max(extent, Math.abs(x) + spread, Math.abs(y) + spread, spread);
        }
      }
      const width = parseFloat(resolveVars(rule.outlineWidth || '0')) || 0;
      if (width > 0 && rule.outlineStyle && rule.outlineStyle !== 'none') {
        extent = Math.max(extent, width + (parseFloat(resolveVars(rule.outlineOffset || '0')) || 0));
      }
    }
    return { found, extent, inset };
  };

  /** Does some ancestor light up on :focus-within instead? */
  const ancestorIndicates = (el) => {
    for (const rule of focusWithinRules) {
      for (const part of withoutFocusPseudo(rule.selector)) {
        try {
          if (part && el.closest(part)) return true;
        } catch {
          // Unsupported selector; skip it.
        }
      }
    }
    return false;
  };

  const clipped = [];
  const inScrollers = [];
  const noRing = [];
  let checked = 0;

  for (const el of Array.from(document.querySelectorAll(SELECTOR))) {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || el.getClientRects().length === 0) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 1 || rect.height <= 1) continue;
    checked += 1;

    const ring = declaredRing(el);
    if (!ring.found || (ring.extent === 0 && !ring.inset)) {
      if (!ancestorIndicates(el)) {
        noRing.push({ selector: label(el), text: (el.textContent ?? '').trim().slice(0, 24) });
      }
      continue;
    }
    // Drawn inside the border box: no ancestor can clip it away.
    if (ring.extent === 0) continue;

    for (let node = el.parentElement; node && node !== root; node = node.parentElement) {
      const nodeStyle = getComputedStyle(node);
      const clipsX = CLIPPING.includes(nodeStyle.overflowX);
      const clipsY = CLIPPING.includes(nodeStyle.overflowY);
      if (!clipsX && !clipsY) continue;

      const box = node.getBoundingClientRect();
      const left = box.left + parseFloat(nodeStyle.borderLeftWidth || '0');
      const right = box.right - parseFloat(nodeStyle.borderRightWidth || '0');
      const top = box.top + parseFloat(nodeStyle.borderTopWidth || '0');
      const bottom = box.bottom - parseFloat(nodeStyle.borderBottomWidth || '0');

      const sides = [];
      if (clipsX && rect.left - left < ring.extent) sides.push('left');
      if (clipsX && right - rect.right < ring.extent) sides.push('right');
      if (clipsY && rect.top - top < ring.extent) sides.push('top');
      if (clipsY && bottom - rect.bottom < ring.extent) sides.push('bottom');
      if (sides.length === 0) continue;

      const entry = {
        selector: label(el),
        text: (el.textContent ?? '').trim().slice(0, 24),
        clippedBy: label(node),
        overflow: `${nodeStyle.overflowX}/${nodeStyle.overflowY}`,
        ringExtentPx: ring.extent,
        sides,
      };
      const canScroll =
        (node.scrollWidth > node.clientWidth + 1 && ['auto', 'scroll'].includes(nodeStyle.overflowX)) ||
        (node.scrollHeight > node.clientHeight + 1 && ['auto', 'scroll'].includes(nodeStyle.overflowY));
      (canScroll ? inScrollers : clipped).push(entry);
      break;
    }
  }

  return {
    checked,
    clippedCount: clipped.length,
    inScrollersCount: inScrollers.length,
    noRingCount: noRing.length,
    clipped: clipped.slice(0, 10),
    inScrollers: inScrollers.slice(0, 5),
    noRing: noRing.slice(0, 5),
  };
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
    const rings = await page.evaluate(FOCUS_RINGS);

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

    results.push({ width, flow: flow.id, path: flow.path, targets, rings, axe, scaled: { ...scaled, clipped: scaledClipped } });

    const blockers = axe.filter((v) => v.impact === 'critical' || v.impact === 'serious');
    process.stdout.write(
      `${String(width).padStart(4)} ${flow.id.padEnd(9)} ` +
        `targets<44: ${String(targets.small.length).padStart(2)} ` +
        `(+${targets.hasLargerEquivalent.length} with a larger equivalent, ` +
        `${targets.proseLinks.length} in prose) · ` +
        `rings: ${String(rings.clippedCount).padStart(2)}/${rings.checked} clipped ` +
        `(${rings.inScrollersCount} in scrollers, ${rings.noRingCount} with none) · ` +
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

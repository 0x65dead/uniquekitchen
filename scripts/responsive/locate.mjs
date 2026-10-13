/**
 * Name the element responsible for a page's horizontal overflow.
 *
 * `audit.mjs` says a route overflows and lists the boxes that stick out. That
 * list is not always the cause: once a page is wider than the viewport,
 * percentage and `1fr` sizes resolve against the wrong number and dozens of
 * innocent elements measure too wide. On the product page one missing grid
 * track definition produced six "offenders", none of which was the bug.
 *
 * So this asks a different question, element by element: **is this element
 * necessary for the overflow?** Hide it; if the page stops scrolling sideways,
 * it is on the path to the cause. Walk down that path until no single child is
 * necessary, and the element you stopped at is where the overflow is produced.
 *
 * Hiding one element at a time, rather than isolating a subtree, matters: in a
 * grid or flex container, hiding the siblings changes the track sizes and the
 * answer with them.
 *
 *   node scripts/responsive/locate.mjs --path /p/some-product --width 320
 */
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index === -1 ? fallback : args[index + 1];
};
const BASE = argValue('base', 'http://localhost:3100').replace(/\/+$/, '');
const PATHS = argValue('path', '/').split(',');
const WIDTHS = argValue('width', '390').split(',').map(Number);
const THEME = argValue('theme', 'light');
/**
 * Root font size, as a percentage. `--fontScale 200` is the browser-level
 * "very large text" setting, which is a layout test as much as a type one:
 * rem-based boxes grow with it and a row that only just fitted stops fitting.
 */
const FONT_SCALE = argValue('fontScale', null);

const WALK = () => {
  const root = document.documentElement;
  const layoutWidth = root.clientWidth;
  const overflow = () => root.scrollWidth - layoutWidth;

  const label = (element) => {
    const classes = String(element.className || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((name) => name.replace(/^[A-Za-z-]+-module__[A-Za-z0-9_]+__/, ''))
      .slice(0, 2)
      .join('.');
    return `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''}${classes ? `.${classes}` : ''}`;
  };

  const metrics = (element) => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return {
      box: {
        width: Math.round(rect.width),
        right: Math.round(rect.right),
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth,
      },
      css: {
        display: style.display,
        position: style.position,
        gridTemplateColumns: style.gridTemplateColumns.slice(0, 70),
        flex: style.flex,
        width: style.width,
        minWidth: style.minWidth,
        whiteSpace: style.whiteSpace,
        overflowX: style.overflowX,
        margin: `${style.marginLeft} / ${style.marginRight}`,
        padding: `${style.paddingLeft} / ${style.paddingRight}`,
      },
    };
  };

  if (overflow() <= 1) return { overflows: false, layoutWidth, trail: [] };

  const trail = [];
  let node = document.body;

  for (let depth = 0; node && depth < 20; depth += 1) {
    const children = Array.from(node.children).filter(
      (child) =>
        child.tagName !== 'SCRIPT' &&
        child.tagName !== 'STYLE' &&
        getComputedStyle(child).display !== 'none',
    );

    let necessary = null;
    for (const child of children) {
      const previous = child.style.display;
      child.style.display = 'none';
      const remaining = overflow();
      child.style.display = previous;
      if (remaining <= 1) {
        necessary = child;
        break;
      }
    }

    if (!necessary) {
      trail.push({
        element: label(node),
        verdict: 'overflow is produced here — no single child accounts for it',
        ...metrics(node),
        children: children
          .slice(0, 8)
          .map((child) => `${label(child)} = ${Math.round(child.getBoundingClientRect().width)}px`),
      });
      break;
    }

    trail.push({ element: label(necessary), verdict: 'necessary', ...metrics(necessary) });
    node = necessary;
  }

  return { overflows: true, layoutWidth, documentScrollWidth: root.scrollWidth, trail };
};

const browser = await chromium.launch({ channel: 'chromium' });
for (const width of WIDTHS) {
  const phone = width <= 430;
  const context = await browser.newContext({
    viewport: { width, height: phone ? 844 : 900 },
    isMobile: phone,
    hasTouch: phone,
    deviceScaleFactor: 1,
    colorScheme: THEME,
  });
  const page = await context.newPage();

  for (const path of PATHS) {
    await page.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
    await page.waitForTimeout(200);
    if (FONT_SCALE) {
      await page.evaluate((scale) => {
        document.documentElement.style.setProperty('font-size', `${scale}%`, 'important');
      }, FONT_SCALE);
      await page.waitForTimeout(300);
    }
    const report = await page.evaluate(WALK);

    process.stdout.write(
      `\n=== ${path} @ ${width}px (${THEME}${FONT_SCALE ? `, text ${FONT_SCALE}%` : ''}) ===\n`,
    );
    if (!report.overflows) {
      process.stdout.write('no horizontal overflow\n');
      continue;
    }
    process.stdout.write(
      `document is ${report.documentScrollWidth}px in a ${report.layoutWidth}px viewport\n`,
    );
    for (const step of report.trail) {
      process.stdout.write(`\n  ${step.element} — ${step.verdict}\n`);
      process.stdout.write(`    box: ${JSON.stringify(step.box)}\n`);
      process.stdout.write(`    css: ${JSON.stringify(step.css)}\n`);
      if (step.children) process.stdout.write(`    children: ${step.children.join(', ')}\n`);
    }
  }
  await context.close();
}
await browser.close();

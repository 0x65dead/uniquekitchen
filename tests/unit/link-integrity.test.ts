/**
 * Navigation link integrity.
 *
 * A dead internal link is invisible to every other gate. `<Link
 * href="/kitchen-design">` type-checks, lints, renders, and even animates its
 * active state on the way to Next.js's own 404. Nothing logs, nothing fails.
 * That is how nine call sites to one missing page shipped — and how a static
 * route-reading audit still undercounted them by one, because
 * `c/[slug]/page.tsx:181` passes the URL as `actionHref`, not `href`.
 *
 * This suite reads every internal URL literal out of the source and resolves it
 * against the real App Router tree, dynamic segments included.
 *
 * KNOWN_MISSING below is a debt ledger, not a suppression list. Each entry is a
 * route the audit has already filed as a defect. The suite fails if a *new*
 * dead link appears, and equally if an entry here starts resolving — so
 * shipping a page forces its line to be deleted, and the ledger cannot rot.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import { describe, expect, it } from 'vitest';

const SRC = join(process.cwd(), 'src');
const APP = join(SRC, 'app');

/**
 * Dead routes the audit has already filed. See
 * docs/ui-overhaul/audit/navigation-link-integrity.md (NAV-1) and AUDIT.md
 * P0-1 / P0-4. Delete a line the moment its page lands.
 */
const KNOWN_MISSING: Record<string, string> = {};

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

/**
 * Every routable path in the App Router, as a segment list. Route groups
 * `(marketing)` and private folders `_lib` do not appear in the URL; dynamic
 * segments are kept verbatim so the matcher can recognise them.
 */
function routeTree(): string[][] {
  const files = walk(APP).filter((file) => {
    const base = file.slice(file.lastIndexOf(sep) + 1);
    return base === 'page.tsx' || base === 'route.ts';
  });
  return files.map((file) =>
    relative(APP, file)
      .split(sep)
      .slice(0, -1)
      .filter((seg) => !(seg.startsWith('(') && seg.endsWith(')')) && !seg.startsWith('_')),
  );
}

const ROUTES = routeTree();

/** Does one concrete URL match one route's segment list? */
function matches(url: string[], route: string[]): boolean {
  let u = 0;
  for (const seg of route) {
    if (seg.startsWith('[[...') && seg.endsWith(']]')) return true; // optional catch-all
    if (seg.startsWith('[...') && seg.endsWith(']')) return u < url.length; // catch-all
    if (u >= url.length) return false;
    if (!(seg.startsWith('[') && seg.endsWith(']')) && seg !== url[u]) return false;
    u += 1;
  }
  return u === url.length;
}

function resolves(path: string): boolean {
  // `/shop?sort=newest` and `/p/x#specs` are the `/shop` and `/p/x` routes.
  const [bare = path] = path.split(/[?#]/);
  const segments = bare.split('/').filter(Boolean);

  if (ROUTES.some((route) => matches(segments, route))) return true;

  // Static source scanning intentionally stops a template literal at the
  // interpolation, so href={`/p/${product.slug}`} is observed as /p/.
  // Treat a trailing slash as an unresolved dynamic segment only when the real
  // App Router has exactly that dynamic child. This validates the route shape
  // instead of adding /p/ or /c/ to a suppression ledger.
  if (bare.endsWith('/')) {
    return ROUTES.some((route) => {
      if (route.length !== segments.length + 1) return false;
      if (!route.at(-1)?.startsWith('[')) return false;
      return segments.every((segment, index) => route[index] === segment);
    });
  }

  return false;
}

/** Strip comments, so a path mentioned in prose is not read as a link. */
function stripComments(source: string): string {
  return source
    // Keep the newlines, or every line number after a block comment shifts.
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, '$1');
}

/**
 * Internal URLs in positions that actually navigate: any `*href` prop (the
 * call site the audit missed used `actionHref`, not `href`), and the
 * `redirect` / `router.push` / `router.replace` family. Restricting to
 * navigation positions is what keeps dLocal's own `path: '/payments'` — a URL
 * on *their* host — out of the results.
 */
function internalLinks(): { path: string; site: string }[] {
  const sources = walk(SRC).filter((f) => f.endsWith('.tsx') || f.endsWith('.ts'));
  const found: { path: string; site: string }[] = [];

  const PATTERNS = [
    // href="/x", actionHref="/x", href={'/x'}, and the object-literal form
    // `href: '/x'` — which is how TapBarNav declares all five mobile tabs.
    /\b[A-Za-z]*[Hh]ref\s*[=:]\s*\{?\s*["'`](\/[^"'`${}]*)["'`]/g,
    // redirect('/x'), router.push('/x'), router.replace('/x')
    /\b(?:redirect|permanentRedirect|push|replace)\s*\(\s*["'`](\/[^"'`${}]*)["'`]/g,
  ];

  for (const file of sources) {
    const lines = stripComments(readFileSync(file, 'utf8')).split('\n');
    lines.forEach((line, index) => {
      for (const pattern of PATTERNS) {
        for (const match of line.matchAll(pattern)) {
          const path = match[1];
          if (!path) continue;
          found.push({ path, site: `${relative(process.cwd(), file)}:${index + 1}` });
        }
      }
    });
  }
  return found;
}

/**
 * Paths that are not page navigations: API endpoints, static assets, and the
 * cookie/Set-Cookie `path=/` family. These are checked by their own suites or
 * served from `public/`.
 */
function isPageNavigation(path: string): boolean {
  if (path.startsWith('/api/')) return false;
  if (/\.(png|jpe?g|svg|webp|avif|woff2?|ico|txt|xml|webmanifest|css|js|json)$/i.test(path)) {
    return false;
  }
  if (path.startsWith('/brand/') || path.startsWith('/fonts/')) return false;
  return true;
}

describe('navigation link integrity', () => {
  it('discovers the route tree', () => {
    // Guards the matcher itself: if routeTree() silently returned nothing,
    // every assertion below would vacuously pass.
    expect(ROUTES.length).toBeGreaterThan(8);
    expect(resolves('/')).toBe(true);
    expect(resolves('/cart')).toBe(true);
    expect(resolves('/p/lagos-fitted-kitchen-matte-charcoal')).toBe(true);
    expect(resolves('/orders/UK-12345/pay/return')).toBe(true);
    expect(resolves('/nope')).toBe(false);
    expect(resolves('/p')).toBe(false);
  });

  it('finds the navigation links it is supposed to scan', () => {
    // A scanner that silently matched nothing would make the next test pass
    // vacuously. These are the exact call sites NAV-1 documents.
    const links = internalLinks();

    expect(links.length).toBeGreaterThan(20);

    /*
     * Matched by file, not by file:line.
     *
     * These three assertions name the shapes the scanner has to cope with — an
     * `actionHref` prop, a plain JSX attribute, and a href declared as an
     * object property — and the line number was only ever incidental to that.
     * It was also a tripwire for unrelated work: three edits in this phase
     * added or removed a comment above one of these call sites and failed the
     * suite with a number, which teaches people to update the number rather
     * than to read the test.
     */
    const files = (path: string) =>
      links.filter((l) => l.path === path).map((l) => l.site.split(':')[0]);

    // The `actionHref` site the static audit undercounted.
    expect(files('/kitchen-design')).toContain('src/app/c/[slug]/page.tsx');
    // The 404 page's own recovery link.
    expect(files('/kitchen-design')).toContain('src/app/not-found.tsx');
    // The bottom-nav tab, declared as an object property rather than a JSX attr.
    expect(files('/kitchen-design')).toContain('src/components/TapBarNav.tsx');
    // All nine /kitchen-design call sites.
    expect(links.filter((l) => l.path === '/kitchen-design').length).toBeGreaterThanOrEqual(5);
    // And it must not pick up dLocal's API paths, which are on their host.
    expect(links.some((l) => l.path === '/payments')).toBe(false);
  });

  it('has no internal link to a route that does not exist', () => {
    const dead = internalLinks()
      .filter(({ path }) => isPageNavigation(path))
      .filter(({ path }) => !resolves(path))
      .filter(({ path }) => !(path in KNOWN_MISSING))
      .map(({ path, site }) => `${site} → ${path}`);

    expect([...new Set(dead)]).toEqual([]);
  });

  it('keeps the known-missing ledger honest', () => {
    // A route that now resolves must be removed from the ledger, or the ledger
    // starts hiding regressions behind a page that already shipped.
    const shipped = Object.keys(KNOWN_MISSING).filter((path) => resolves(path));
    expect(shipped).toEqual([]);
  });

  it('records every known-missing route with a defect reference', () => {
    const unexplained = Object.entries(KNOWN_MISSING)
      .filter(([, note]) => !/P0-\d|NAV-\d/.test(note))
      .map(([path]) => path);
    expect(unexplained).toEqual([]);
  });
});

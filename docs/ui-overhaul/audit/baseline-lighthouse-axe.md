# Measured baseline — Lighthouse and axe

The last open item on the Phase 0 gate. Run **2026-09-25** against commit
`f28afc7`, on a **production build** (`NEXT_DIST_DIR=.next-kitchen next build`)
served by `next start` on port 3311 — not the dev server, which injects overlays
and unminified code a customer never sees.

Reproduce:

```
NEXT_DIST_DIR=.next-kitchen npx next build
NEXT_DIST_DIR=.next-kitchen npx next start -p 3311 &
node scripts/axe-scan.mjs                       # 5 viewports x 8 routes
CHROME_PATH=~/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome \
  npx lighthouse@13.5.0 http://127.0.0.1:3311/ --quiet \
  --chrome-flags="--headless=new --no-sandbox"
```

Lighthouse is run through `npx`, deliberately **not** added to `package.json`.
It is a measurement tool, not something the build depends on, and this
repository is currently a shared working tree — see `DECISIONS.md`.

---

## 1. Lighthouse scores

| Category | Mobile | Desktop |
|---|---|---|
| Performance | **79** | 100 |
| Accessibility | **96** | 100 |
| Best Practices | **96** | 96 |
| SEO | 100 | 100 |
| Agentic Browsing | **50** | 100 |

| Metric | Mobile | Desktop |
|---|---|---|
| First Contentful Paint | 1.1 s | 0.3 s |
| Largest Contentful Paint | 2.5 s | 0.6 s |
| Speed Index | 2.5 s | 0.3 s |
| Time to Interactive | 2.6 s | 0.6 s |
| Total Blocking Time | **720 ms** | 30 ms |
| Cumulative Layout Shift | **0** | **0** |

**CLS is exactly zero at every viewport.** The `aspect-ratio` wrappers noted in
`AUDIT.md` do their job, and this is the single best number in the report. It
must be protected when real photography lands (MEDIA-7): an `<img>` without
reserved space is the usual way a site goes from 0 to 0.2.

Mobile is where this site lives and mobile is where every problem is. Desktop
scores 100 on performance and tells us nothing useful.

## 2. axe — 45 violation instances, only 2 distinct rules

`scripts/axe-scan.mjs`, 5 viewports × 8 routes = 40 page scans. Full output in
`audit/axe-results.json`.

| Rule | Impact | Instances | Where |
|---|---|---|---|
| `link-name` | serious | 32 | Every route, **360×800 and 390×844 only** |
| `color-contrast` | serious | 13 | `/shop` and `/category`, every viewport |

Two rules across an entire storefront is a good result, and it reflects the
design-token work already done. Both remaining failures are real.

## 3. A11Y-4 · P1 — two header links have no accessible name on phones

`src/components/SiteHeader.module.css:169`:

```css
/* Account and cart are icon-only on a phone; the tap bar carries the labels. */
.actionLabel {
  display: none;
}
```

`display: none` removes the text from the accessibility tree, not just from the
screen. So on a phone, `header-account` and `header-cart` are links containing
an SVG and nothing else. The comment's reasoning is sound — the labels *are*
redundant visually, because the tap bar repeats them — but a screen-reader user
does not get the visual redundancy, they get two unlabelled links on all eight
routes.

This one line is more expensive than it looks. It is the **only** accessibility
violation Lighthouse finds, and it costs two categories:

- Accessibility **96** instead of 100 ("Links do not have a discernible name", 2 nodes)
- Agentic Browsing **50** instead of 100 ("Accessibility tree is not well-formed")

**Fix:** swap `display: none` for the visually-hidden pattern the codebase
already has at `src/styles/globals.css:463` (`.uk-visually-hidden`), which keeps
the text in the accessibility tree while removing it from the layout.

## 4. A11Y-5 · P1 — `--uk-ink-subtle` still fails AA, and my earlier fix was incomplete

axe's own measurement on `/shop`:

```
#7c716a on #faf7f2 — ratio 4.43:1, required 4.5:1
(p[role="status"], 15.06px, normal weight)
```

`A11Y-1` was recorded as resolved in `db3cc3e`. That was **incomplete**, and I
should correct it here rather than leave the record wrong. The token was
darkened until it passed on `--uk-surface`, and it does. But it is also used on
two other grounds, and it fails on both:

| Ground | Token | Ratio | AA |
|---|---|---|---|
| `--uk-surface` `#ffffff` | `#7c716a` | 4.74 | pass |
| page `#faf7f2` | `#7c716a` | **4.44** | fail |
| `--uk-surface-sunken` `#f2ede5` | `#7c716a` | **4.07** | fail |

Tuning a token against one background is what caused this, so the fix solves for
the **darkest** ground it appears on rather than the lightest:

| Ground | `#746962` | AA |
|---|---|---|
| `--uk-surface` `#ffffff` | 5.33 | pass |
| page `#faf7f2` | 4.99 | pass |
| `--uk-surface-sunken` `#f2ede5` | 4.57 | pass |

The dark theme's `#8f8377` was checked the same way and **already passes** on
both dark grounds (4.72 and 5.20). It needs no change.

## 5. Performance — the whole mobile deficit is main-thread work

| Main thread | Mobile |
|---|---|
| Other | 1,005 ms |
| Script Evaluation | 966 ms |
| Style & Layout | 557 ms |
| Script Parsing & Compilation | 108 ms |
| Parse HTML & CSS | 71 ms |

Nothing here is a payload problem. The bytes are already fine — `MEDIA.md`
measured 138.5 KB for a modern Android homepage — and it shows in FCP 1.1 s and
LCP 2.5 s. What costs the score is **720 ms of blocking after** the pixels
arrive, with Max Potential First Input Delay at 400 ms. A shopper sees the page
quickly and then taps a filter that does not respond.

Ranked, with Lighthouse's own estimates:

1. **Total Blocking Time 720 ms** (score 41) and **Max Potential FID 400 ms**
   (score 17) — hydration of client components. The real work.
2. **Legacy JavaScript, ~11 KiB** — the `noModule` polyfill bundle. `MEDIA.md`
   MEDIA-8 explains why this is *mostly* a phantom: a modern browser never
   downloads it. Lighthouse counts it anyway.
3. **Render-blocking requests, ~50 ms.**
4. **Forced reflow** — a layout read interleaved with writes during hydration.

## 6. Two findings that are not performance, but showed up here

**Back/forward cache is disabled site-wide.** Both failure reasons are
`cache-control: no-store` on the main document. Every route in the build output
is `ƒ (Dynamic)`, so Next sets `no-store` on all of them, and the browser cannot
restore a page from bfcache. **The back button does a full round trip instead of
an instant restore** — which brief §2.8 asks specifically to test. Lighthouse
labels this "Not actionable" because it cannot know the framework's intent; at
the application level it is actionable, by letting genuinely static routes render
statically. Worth its own investigation in Phase 5.

**Three 404s are logged to the console on the homepage.** Two are captured
directly:

```
404  /account?_rsc=…
404  /sign-in?_rsc=…
```

These are Next.js **prefetching the dead routes** referenced by the header and
tap bar. This is the measured confirmation of the note already sitting in
`tests/unit/link-integrity.test.ts`: the 404 is paid on *every page load* by
*every visitor*, not only by someone who taps. It also costs Best Practices
(96 rather than 100) on both mobile and desktop.

It raises the value of **P0-4** again. That backlog item was already ranked the
highest value-per-minute fix in the project on the grounds that it hides a
working sign-in page; it also turns out to be firing two failed requests per
page load on a market's worth of slow connections.

## 7. What this baseline does not cover

- **One page.** Lighthouse was run against `/` only. `/shop`, `/p/[slug]` and
  `/checkout` carry more client JavaScript and will score worse on TBT.
- **No throttled Playwright run yet.** Brief §2.8 asks for Slow 4G, 4× CPU,
  offline, back button, double taps and mid-flow refresh. Lighthouse's mobile
  preset applies its own throttling, so these numbers are *a* throttled
  measurement, but they are not that test.
- **Dark theme is unmeasured by Lighthouse.** axe covered it only through the
  default theme; the token arithmetic in §4 covers the dark grounds directly.

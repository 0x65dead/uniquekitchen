# Measured baseline — Lighthouse and axe

The last open item on the Phase 0 gate. Run **2026-09-25** against a **production
build** (`NEXT_DIST_DIR=.next-kitchen next build`) served by `next start` on port
3311 — not the dev server, which injects overlays and unminified code a customer
never sees.

Two accessibility defects were found, fixed and re-verified in the same sitting;
both are recorded below with before and after numbers. Performance was measured
but **not** changed.

Both code fixes are in `a9722f2`. They were written here but were picked up by a
concurrent session's broad commit before this document was ready, so they carry
that commit's unrelated message rather than their own. The working tree is shared;
history was not rewritten to tidy this up. The two files are
`src/components/SiteHeader.module.css` and `src/styles/tokens.css`, and
`scripts/axe-scan.mjs` went in the same way.

Reproduce:

```
NEXT_DIST_DIR=.next-kitchen npx next build
NEXT_DIST_DIR=.next-kitchen npx next start -p 3311 &
node scripts/axe-scan.mjs                       # 5 viewports x 8 routes
CHROME_PATH=~/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome \
  npx lighthouse@13.5.0 http://127.0.0.1:3311/ --quiet \
  --chrome-flags="--headless=new --no-sandbox"
```

Lighthouse runs through `npx`, deliberately **not** added to `package.json`. It
is a measurement tool, not something the build depends on, and this repository is
currently a shared working tree — see `DECISIONS.md`.

---

## 1. Scores

| Category | Mobile before | Mobile after | Desktop |
|---|---|---|---|
| Performance | 79 | 80–89 (noise — see §5) | 100 |
| **Accessibility** | **96** | **100** | 100 |
| Best Practices | 96 | 96 | 96 |
| SEO | 100 | 100 | 100 |
| **Agentic Browsing** | **50** | **100** | 100 |

| Metric | Mobile | Desktop |
|---|---|---|
| First Contentful Paint | 1.1 s | 0.3 s |
| Largest Contentful Paint | 2.3–2.6 s | 0.6 s |
| Speed Index | 2.5 s | 0.3 s |
| Time to Interactive | 2.6 s | 0.6 s |
| Total Blocking Time | **390–720 ms** | 30 ms |
| Cumulative Layout Shift | **0** | **0** |

**CLS is exactly zero at every viewport, on every run.** The `aspect-ratio`
wrappers noted in `AUDIT.md` do their job, and this is the single best number in
the report. It must be protected when real photography lands (MEDIA-7): an
`<img>` without reserved space is the usual way a site goes from 0 to 0.2.

Mobile is where this site lives and mobile is where every problem is. Desktop
scores 100 on performance and tells us nothing useful.

## 2. axe — 45 violation instances before, 0 after

`scripts/axe-scan.mjs`, 5 viewports × 8 routes = 40 page scans. Full output in
`audit/axe-results.json`.

| Rule | Impact | Before | After | Where |
|---|---|---|---|---|
| `link-name` | serious | 32 | **0** | Every route, 360×800 and 390×844 only |
| `color-contrast` | serious | 13 | **0** | `/shop` and `/category`, every viewport |

Two rules across an entire storefront was already a good result, and it reflects
the design-token work done earlier. Both were nonetheless real, and both are now
fixed.

## 3. A11Y-4 · P1 — two header links had no accessible name on phones — **RESOLVED**

`src/components/SiteHeader.module.css:169` read:

```css
/* Account and cart are icon-only on a phone; the tap bar carries the labels. */
.actionLabel {
  display: none;
}
```

`display: none` removes text from the accessibility tree, not just from the
screen. So on a phone, `header-account` and `header-cart` were links containing
an SVG and nothing else. The comment's reasoning was sound — the labels *are*
visually redundant, because the tap bar repeats them — but a screen-reader user
does not get the visual redundancy. They got two unlabelled links on all eight
routes.

That one line was more expensive than it looked. It was the **only**
accessibility violation Lighthouse found, and it cost two whole categories:

| | Before | After |
|---|---|---|
| Accessibility | 96 ("Links do not have a discernible name", 2 nodes) | **100** |
| Agentic Browsing | 50 ("Accessibility tree is not well-formed") | **100** |

**Fix:** the visually-hidden pattern the codebase already had at
`src/styles/globals.css:463`, which keeps the text in the accessibility tree
while removing it from the layout. The visual result is identical.

## 4. A11Y-5 · P1 — `--uk-ink-subtle` still failed AA, and my earlier fix was incomplete — **RESOLVED**

axe's own measurement on `/shop`:

```
#7c716a on #faf7f2 — ratio 4.43:1, required 4.5:1
(p[role="status"], 15.06px, normal weight)
```

`A11Y-1` was recorded as resolved in `db3cc3e`. **That was incomplete, and the
record was wrong.** The token had been darkened until it passed on
`--uk-surface`, and it did. But it is used on two other grounds, and it failed on
both:

| Ground | `#7c716a` (was) | `#746962` (now) |
|---|---|---|
| `--uk-surface` `#ffffff` | 4.74 pass | **5.33** pass |
| page `#faf7f2` | **4.44 fail** | **4.99** pass |
| `--uk-surface-sunken` `#f2ede5` | **4.07 fail** | **4.57** pass |

Tuning a token against one background is precisely what caused this, so the new
value solves for the **darkest** ground it appears on rather than the lightest,
and `tokens.css`' own header comment now says so — the comment was part of the
bug, because it documented only the white case.

The dark theme's `#8f8377` was checked the same way and **already passed** on
both dark grounds (4.72 and 5.20). It was left alone.

## 5. Performance — measured, unchanged, and noisier than a single run can resolve

The scores moved from 79 to 80–89 across the fix, and TBT from 720 ms to
390–650 ms. **None of that is attributable to the accessibility fix**, and it is
not claimed as an improvement. Swapping `display: none` for `position: absolute`
on one `<span>` does not recover 300 ms of main-thread time.

Four runs of the identical build, same machine, nothing else changed:

| Run | Performance | TBT | LCP |
|---|---|---|---|
| after-1 | 85 | 470 ms | 2.5 s |
| after-2 | 80 | 650 ms | 2.6 s |
| after-3 | 87 | 430 ms | 2.3 s |
| after-4 | 89 | 390 ms | 2.3 s |

**TBT on this box swings ±260 ms between identical runs**, and Performance
swings 9 points with it. The pre-fix reading of 79 / 720 ms sits at the bottom of
that spread, not outside it.

This is the most useful thing in this document for whoever optimises next: **a
single Lighthouse run here cannot detect a change smaller than about 250 ms of
TBT.** Take the median of at least three, and treat any Performance delta under
~10 points as unproven. The box is shared and oversubscribed.

### What the deficit actually is

| Main thread | Mobile |
|---|---|
| Other | 1,005 ms |
| Script Evaluation | 966 ms |
| Style & Layout | 557 ms |
| Script Parsing & Compilation | 108 ms |
| Parse HTML & CSS | 71 ms |

Nothing here is a payload problem. The bytes are already fine — `MEDIA.md`
measured 138.5 KB for a modern Android homepage — and it shows in FCP 1.1 s and
LCP 2.3–2.6 s. What costs the score is blocking **after** the pixels arrive, with
Max Potential First Input Delay at 400 ms. A shopper sees the page quickly and
then taps a filter that does not respond.

Ranked, with Lighthouse's own estimates:

1. **Total Blocking Time** (score 41) and **Max Potential FID 400 ms**
   (score 17) — hydration of client components. The real work, and a Phase 5 job.
2. **Legacy JavaScript, ~11 KiB** — the `noModule` polyfill bundle. `MEDIA.md`
   MEDIA-8 explains why this is *mostly* a phantom: a modern browser never
   downloads it. Lighthouse counts it anyway.
3. **Render-blocking requests, ~50 ms.**
4. **Forced reflow** — a layout read interleaved with writes during hydration.

## 6. Two findings that are not performance, but surfaced here

**Back/forward cache is disabled site-wide.** Both failure reasons are
`cache-control: no-store` on the main document. Every route in the build output
is `ƒ (Dynamic)`, so Next sets `no-store` on all of them and the browser cannot
restore a page from bfcache. **The back button does a full round trip instead of
an instant restore** — which brief §2.8 asks specifically to test. Lighthouse
labels it "Not actionable" because it cannot know the framework's intent; at the
application level it is actionable, by letting genuinely static routes render
statically. Worth its own investigation in Phase 5.

**Three 404s are logged to the console on the homepage**, two of them captured
directly:

```
404  /account?_rsc=…
404  /sign-in?_rsc=…
```

These are Next.js **prefetching the dead routes** referenced by the header and
tap bar. It is the measured confirmation of the note already sitting in
`tests/unit/link-integrity.test.ts`: the 404 is paid on *every page load* by
*every visitor*, not only by someone who taps. It also costs Best Practices
(96 rather than 100) on both mobile and desktop, and is the one category the
accessibility fixes did not move.

It raises the value of **P0-4** again. That backlog item was already ranked the
highest value-per-minute fix in the project, on the grounds that it hides a
working sign-in page; it also turns out to be firing two failed requests per page
load across a market's worth of slow connections.

## 7. What this baseline does not cover

- **One page.** Lighthouse was run against `/` only. `/shop`, `/p/[slug]` and
  `/checkout` carry more client JavaScript and will score worse on TBT.
- **No throttled Playwright run yet.** Brief §2.8 asks for Slow 4G, 4× CPU,
  offline, back button, double taps and mid-flow refresh. Lighthouse's mobile
  preset applies its own throttling, so these numbers are *a* throttled
  measurement, but they are not that test.
- **Dark theme is unmeasured by Lighthouse.** axe covered it only through the
  default theme; the token arithmetic in §4 covers the dark grounds directly.

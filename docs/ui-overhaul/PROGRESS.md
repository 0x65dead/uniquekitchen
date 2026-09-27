# Progress

Living log so the work survives a context reset. Updated at every milestone.
**Last updated:** 2026-09-26

**Branch:** `ui-overhaul` — **Baseline commit:** `01eda39`

**Running the gate.** A peer session owns the dev server on :3000, so nothing
here touches the default `.next`:

```
NEXT_DIST_DIR=.next-kitchen pnpm build
NEXT_DIST_DIR=.next-kitchen PORT=3311 pnpm start
E2E_BASE_URL=http://localhost:3311 npx playwright test
```

`E2E_BASE_URL` makes Playwright reuse that server instead of starting its own.
**Never rebuild while that server is serving** — see the caution under *Measured,
2026-09-26*.

---

## Where things stand

| Phase | Status |
|---|---|
| 0 — Audit | **Done, gate closed** — six dimensions, `AUDIT.md`, `MEDIA.md`, Lighthouse, axe, screenshots at five widths, throttled E2E, `BACKLOG.md`. Two caveats stated, not hidden: Lighthouse covers `/` only, and its Performance score is unresolved rather than good |
| 1 — Trust and foundations | **In progress** — contrast, link integrity, content honesty and the kitchen enquiry have landed |
| 2 — Discovery | Not started |
| 3 — Buying | Not started |
| 4 — Design Studio v1 | Not started |
| 5 — Speed and resilience | Not started |
| 6 — Battle test | Not started |

Phase 0 was read-only throughout, as §2.1 requires; `src/` has been modified
only since Phase 1 began. Phase 1 started before Phase 0 was completely
finished, which was a deliberate call — the two outstanding audit dimensions
were data-layer and media, and neither gated the trust work. Both have since
been written, and the gate is closed.

Two fixes in `src/` came *out* of Phase 0's own measurements rather than from
Phase 1's plan: the throttled E2E run found a defect on the product page and, by
generalising my own mistake in fixing it, a second on checkout. Measuring
changed the code, which is the point of measuring.

This repository is shared with a second agent session working on auth,
payments and admin. Everything below is mine unless it says otherwise, and
commits stage explicit paths so the two streams never carry each other's
work.

---

## Done and verified

### Version control safety net
- Wrote `.gitignore` — the repo had **none**, so any `git add -A` would have
  committed `.env` and `.env.local`.
- Verified `.env`, `.env.local` and `..env.swp` are all IGNORED via
  `git check-ignore`.
- Verified `.env.example` contains only placeholders before allowing it to be
  tracked.
- `git init` → baseline commit `01eda39`, 171 files, none from `node_modules/`
  or `.next/` → branched to `ui-overhaul`.

### Ground truth established
The brief's §4 defect list and §3 "confirmed stack" both describe a different
system from the one in this repo — see [DECISIONS.md](DECISIONS.md) D1. The app
is a mature Next.js 15.5 / React 19 storefront that already has nonce-based CSP,
security headers, AVIF/WebP, design tokens, dark mode, a skip link,
anti-enumeration order access and considered empty states.

Counted and confirmed: 13 route files, 18 components, 16 `src/lib` modules,
17 `src/server` modules, 6 SQL migrations, 15 unit/integration test files,
1 Playwright e2e spec.

### Design foundations prepared (files staged, not yet installed)
- **Palette** — derived from the real logo, all 14 pairs WCAG 2.2 AA verified.
  D2.
- **Typography** — Fraunces + Figtree, subset, ≈64 KB total, with the naira
  (₦ = U+20A6, latin-ext) rule that prices always render in the sans. D3.
- **Logo** — 1.87 MB → **1.9 KB** header WebP, plus a full transparent icon,
  maskable and OG set, each visually checked. D4.

Staged in `/tmp/uk-fonts/files/` and `/tmp/uk-logo/` — **to be installed into
the repo in Phase 1.** (Risk: `/tmp` does not survive a reboot. If these are
gone, they are reproducible from `logo.png` and the font sources.)

---

## Audit coverage

Written, in `docs/ui-overhaul/audit/`:

| Dimension | Output file |
|---|---|
| Design system, a11y, content honesty | `audit/design-a11y-content.md` |
| Navigation and link integrity | `audit/navigation-link-integrity.md` |
| Payments and checkout | `audit/payments-checkout.md` |
| Media and performance | `MEDIA.md` (§13 names this path, so it sits at the top level) |
| Data model and commerce | `audit/data-model.md` |

Every defect any of them found is consolidated and ordered in **`BACKLOG.md`**,
which is the one file to read if you want to know what to do next.

**All six audit dimensions are now written.** These write to disk specifically
so a context reset cannot lose them again.

### Data model and commerce — the schema is the strongest part of this codebase

Full detail in `audit/data-model.md`. The headline is that it needs very little:
money is integer kobo throughout with zero floats, the accounting identity
(`total = subtotal - discount + delivery + tax`) is a CHECK constraint rather
than a convention, `compare_at_kobo >= price_kobo` enforces brief §2.9's
strike-through honesty structurally, and `order_items` snapshots name/SKU/price
so no catalogue edit can falsify a historical receipt. Verified in live data:
all 88 orders have `subtotal` equal to the sum of their lines, none is
line-item-less, and all 72 inventory rows show zero reserved stock against 88
expired orders — the expiry sweep provably releases reservations.

Two findings worth acting on, both P2 and both cheap:

- **DATA-1** — `pruneExpiredCarts` has no caller anywhere, while its own comment
  says "Called by the maintenance route". No cart is ever deleted. Nothing has
  been missed yet: the earliest `expires_at` falls due 2026-10-18. Same defect
  class as PAY-2 — a comment documenting a caller nobody wrote.
- **DATA-2** — 1,582 of 1,594 carts (99.2%) are empty because `addToCart`
  creates the cart row at `cart.ts:272`, *above* three `ok: false` guards
  (out of stock, over available, over 99) and outside any transaction. Every
  rejected add-to-cart leaves an orphan row. The fix is to move one block below
  the guards.

### Media and performance — the two findings worth reading now

Full detail in `MEDIA.md`. Two of its findings change what other work should do,
so they are repeated here rather than left in a file someone might not open.

**MEDIA-2 — fixing the fonts naively will break every price on the site.**
Verified against the subset range files on disk: ₦ (U+20A6) is in the
**latin-ext** subset and not in latin. D3 handles this correctly by ruling that
prices render in Figtree, never Fraunces, which is what lets Fraunces ship
latin-only and save 32 KB. But `Price.module.css:9-10` puts `.current` — the
main price, the most important string in the shop — in `--uk-font-display`, the
Fraunces slot. It is harmless today only because that token still resolves to
system serifs. The moment MEDIA-1 is fixed, every price falls back mid-string
for its ₦, which is the exact glitch D3 was written to prevent. **MEDIA-1 and
MEDIA-2 must land in the same change.** The fix is one line.

**MEDIA-9 — the bundle secret scan passes, but 7 of its 10 checks were vacuous.**
`scripts/scan-bundles-for-secrets.mjs` against `.next-kitchen` reports
`PASS — 0 problem(s)`. Three variables were actually set and came back clean:
`DATABASE_URL`, `SESSION_SECRET`, `RECEIPT_TOKEN_SECRET`. The other seven —
including `PINATA_JWT`, the one §13 cares about most — were `not set`, and a
scan cannot find a value that does not exist. The honest reading is "no leak
detected, and most checks proved nothing." §8 is satisfied when this is re-run
with real credentials, not now.

Measured first-visit weight, production build, gzip, modern Android (the
`noModule` polyfill bundle is not downloaded): **138.5 KB** for the homepage —
24.7 KB HTML plus 113.8 KB of JS and CSS. That is 0.7s of pure transfer at
1.6 Mbit, excluding RTT and CPU. It is a byte count, not a Lighthouse score, and
is not offered as one.

---

## Measured baseline — Phase 0 gate

Run 2026-09-24. These are the numbers Phase 1 onwards must not regress.

| Check | Command | Result |
|---|---|---|
| Types | `npx tsc --noEmit` | **exit 0**, clean |
| Lint | `npx eslint .` | **exit 0**, clean |
| Unit tests | `npx vitest run` | **244 / 244 pass**, 7.33 s |
| Integration tests | `npm run test:integration` | **67 / 67 pass**, 12.37 s |
| Production build | `npx next build` | **exit 0** |
| Bundle secret scan | `scripts/scan-bundles-for-secrets.mjs` | **PASS**, 0 problems |
| Screenshots | `scripts/shots.mjs` | 35 PNGs, 7 routes x 5 viewports |

**Bundle weight** (the figure that decides whether a mid-range Android on 4G
can use this site):

| | |
|---|---|
| First Load JS shared by all | **102 kB** |
| Heaviest route (`/checkout`) | 109 kB |
| Lightest route (`/_not-found`) | 102 kB |
| Middleware | 34.6 kB |

102 kB shared is a good starting point and is **not** where the performance
problem lives. Every route is within 7 kB of the shared baseline, so no single
page is carrying a heavy client dependency. The real weight will arrive with
product photography, which is exactly the thing that does not exist yet -- so
the image pipeline is where Phase 5 effort belongs, not JS.

**Two contrast failures** measured with `scripts/contrast-check.py`: A11Y-1
(`--uk-ink-subtle`, fails AA in both themes, 12+ call sites) and A11Y-2
(`--uk-forest` as a foreground, 2.75:1 in dark mode, including the active
tab-bar item). See [audit/design-a11y-content.md](audit/design-a11y-content.md).

### Measured, 2026-09-25 — Lighthouse and axe are now done

Two of the three deferred measurements have been taken, against a production
build served on port 3311 (never the peer session's dev server on :3000). Full
write-up in
[audit/baseline-lighthouse-axe.md](audit/baseline-lighthouse-axe.md).

| | Mobile before | Mobile after | Desktop |
|---|---|---|---|
| Performance | 79 | 80–89 (unchanged — noise) | 100 |
| **Accessibility** | **96** | **100** | 100 |
| Best Practices | 96 | 96 | 96 |
| SEO | 100 | 100 | 100 |
| **Agentic Browsing** | **50** | **100** | 100 |

axe, 5 viewports × 8 routes: **45 violation instances → 0**, two distinct rules,
both fixed in `a9722f2`.

- **`link-name`, 32 instances** — `.actionLabel` used `display: none`, which
  removes text from the accessibility tree as well as the layout, leaving the
  header's account and cart links with no accessible name on phones. One CSS
  line was holding down *two* Lighthouse categories: Accessibility 96 and
  Agentic Browsing 50. Fixed with the visually-hidden pattern the codebase
  already had.
- **`color-contrast`, 13 instances** — `--uk-ink-subtle` was still failing AA,
  and my earlier fix in `db3cc3e` was **incomplete**: it had been tuned until it
  passed on white, and it did, but it failed on the page ground (4.44) and on
  `--uk-surface-sunken` (4.07). Now `#746962`, solved for the **darkest** ground
  it lands on: 4.57 / 4.99 / 5.33.

**CLS is 0 at every viewport on every run** — the best number in the report, and
the one to protect when real photography lands.

**The performance figures did not improve, and no improvement is claimed.** They
appeared to move 79 → 85 with TBT 720 → 470 ms, which a CSS visibility change
cannot cause. Four runs of the identical build gave Performance 85/80/87/89 and
TBT 470/650/430/390 ms. **TBT swings ±260 ms between identical runs on this
box**, so a single run cannot detect a change smaller than about 250 ms, and any
Performance delta under ~10 points is unproven. Take the median of three. The
real deficit is main-thread hydration — TBT 390–720 ms, Max Potential FID
400 ms — and it is Phase 5 work, not a Phase 0 finding.

### Measured, 2026-09-26 — the throttled run, and the two defects it found

The last open Phase 0 measurement is taken. `tests/e2e/bad-day.spec.ts` runs
**8 tests under CDP Slow 4G (1.6 Mbit/s down, 750 Kbit/s up, 150 ms RTT) and
4× CPU slowdown**, passing on desktop and mobile — 38 E2E in total across the
suite. Throttling is applied through `Network.emulateNetworkConditions` and
`Emulation.setCPUThrottlingRate` rather than route interception, so it lands on
every byte including RSC payloads and server-action round-trips.

Covered, per brief §2.8: buying on Slow 4G; double taps with and without
variants; choosing and tapping **before the JavaScript lands**; the back button;
a mid-flow refresh; and losing the connection mid-purchase.

**It found two real defects, both now fixed.** Both are the same React 19 trap —
a form action resolving calls `form.reset()`, which restores a `<select>` to its
*attribute* default rather than to what React last rendered — and both produced
a dead button with nothing rendered to explain it:

1. **Add to cart, on the 9 of 54 published products that have variants.** After
   a successful add the chosen variant was wiped, `required` refused the next
   tap, and the form still displayed "Added to your cart" from the previous add.
   A customer buying two tapped twice, was told twice, and got one — the header
   count was measured stuck at 1.
2. **Checkout, for a delivery state chosen before hydration.** Measured
   clobbered within 500 ms of hydration under a 6× CPU throttle, leaving "Place
   order" refused by native validation on the last screen before payment. Found
   only because my own first fix for (1) made the same mistake, which suggested
   where to look; a clean post-hydration control proved the mechanism is
   specifically the pre-hydration window.

Both fixes carry a guard **confirmed to go red against the pre-fix build** — the
checkout one failing with `Expected: "Abia", Received: ""`. `DECISIONS.md` D15
records why the four affected forms keep three deliberately different
techniques, and what happens if someone unifies them.

**A third finding is open, not fixed:** an add that fails because the connection
dropped escalates to the root `src/app/error.tsx`, replacing the page body and
taking the buy button with it. It does *not* claim a sale that did not happen —
that invariant is asserted and holds — but it should be an inline retry. Filed
as **RESIL-1** (`BACKLOG.md` P1-7); the test is written against the requirement
so it keeps passing once it is fixed.

**Two cautions for whoever runs this next.** Rebuilding `.next-kitchen` while a
server is serving it deletes the chunks that server's HTML references, so the
page never hydrates — and a test asserting "the choice survived hydration" then
passes for entirely the wrong reason. I hit exactly that while verifying the
guard could fail, and caught it only because `pnpm start` had quietly exited
with `EADDRINUSE` while the old process kept answering. `lsof -ti :3311` did not
see that listener; `ss -lptn` did. Kill by the pid `ss` reports, confirm the
port is free, *then* rebuild.

**Provenance, and why the gate was run twice.** For the second time, a peer
session swept my working tree into one of its own commits — here `7c667d1`
("first commit"), alongside a merge from `origin/main`. Both form fixes, all 8
tests, the `BACKLOG.md` and `DECISIONS.md` entries and the lint tidy are intact
in `HEAD`; verified file by file rather than assumed. I am recording that rather
than rewriting history in a tree someone else is working in.

It does mean the tree I measured no longer exists, so the gate was re-run
against `HEAD` before Phase 0 was called closed: **tsc clean, `npx eslint .`
exit 0 with no output, 391 unit, 139 integration, production build clean, 38 E2E
passing on desktop and mobile.** Those are the numbers this section claims.

The production build is run into an isolated `NEXT_DIST_DIR` because several
sessions share this checkout and a stray `.next` rewrite silently breaks another
session's running server.

## Confirmed defects so far

**P0 — the three that stop the business working**
1. `/kitchen-design` does not exist. It is the homepage hero CTA, the centre
   mobile tab, and the *only* made-to-measure purchase path. All 404.
2. No sign-in, sign-up or account route exists. A complete auth backend sits in
   `src/server/auth.ts` and `session.ts` that **no page or handler ever calls**.
3. No order-lookup path. Both advertised recovery links 404, so a guest who
   loses their email cannot reach their order.
4. dLocal is unconfigured — `POST /api/webhooks/dlocal` → 503. **No payment can
   complete.**
5. No product photography exists anywhere. (Owner blocker — item 1.)

**P1**
6. Two of five bottom-tab targets 404; `/contact` 404s.
7. No legal pages; no `robots.txt`, `sitemap.xml`, or favicon (all confirmed 404).
8. No admin area despite STAFF/ADMIN roles in the schema.
9. No font is self-hosted and `next/font` is used nowhere. **Now fully diagnosed
   in `MEDIA.md` (MEDIA-1):** the D3 fonts were subset and committed to
   `public/fonts/`, but no `@font-face` was ever written, so on a mid-range
   Android the display face falls all the way through to Android's default
   serif. Carries a trap — see MEDIA-2 below.
10. `logo.png` is referenced by no application code at all. **Widened by
   MEDIA-3:** 342 KB of brand and font assets ship and are referenced by
   nothing — no icon link, no manifest, and no `og:image`, so a link shared to
   WhatsApp gets no picture. The source `logo.png` is also no longer on disk at
   `/root/logo.png`; the derived assets in `public/brand/` are committed and are
   what survives.

**P2**
11. The 404 page's own recovery button leads to another 404.
12. No `/search` route (search does work via `/shop?q=`).

**Six hrefs 404 sitewide:** `/kitchen-design`, `/account`, `/sign-in`,
`/account/orders`, `/track`, `/contact`.

**What already works well:** 19 categories and 30+ products all 200; search via
`/shop?q=`; three distinct no-results recovery states; the `/checkout` →
`/cart` 307 guard; identical 404s for unknown and other people's orders
(deliberate anti-enumeration); a genuinely well-written 404 page.

---

## Still to do in Phase 0

- [x] Collect the audit fragments and review every claim against the code —
      six dimensions, all written to `audit/` or the top level
- [x] Write `AUDIT.md` (routes, components, data model, API map, defects)
- [x] Baseline **Lighthouse** and **axe** numbers — `audit/baseline-lighthouse-axe.md`,
      `audit/lighthouse/baseline.json`, `audit/axe-results.json`
- [x] Baseline **E2E** numbers under Slow 4G / 4× CPU — `tests/e2e/bad-day.spec.ts`,
      8 tests passing on desktop and mobile; found two defects, fixed both,
      filed RESIL-1. The harness carries into Phase 6's battle test
- [x] Baseline screenshots at 360×800, 390×844, 768×1024, 1280×800, 1440×900 —
      in `baseline/screenshots/`, seven pages at each of the five widths
- [x] Prioritised backlog — `BACKLOG.md`
- [x] Commit the Phase 0 gate

**Resolved:** the build/dev-server collision was solved by building into
`NEXT_DIST_DIR=.next-kitchen` and serving on :3311, so the production build,
bundle scan, axe and Lighthouse all ran without the peer session's :3000 server
ever going down. No waiting for an idle box was needed after all.

**Phase 0 is closed.** Every item on the gate is ticked and evidenced: the
audits, `AUDIT.md`, Lighthouse and axe, the five-width screenshot pass, the
throttled E2E run, and `BACKLOG.md`.

**What Phase 0 deliberately does not claim.** Lighthouse was run on `/` only,
and its Performance score is unresolved rather than good — four runs of one
identical build scored 79/80/87/89 with TBT between 390 ms and 720 ms, so
nothing under ~10 points or ~250 ms of TBT can be called a change on this box.
`/shop`, `/p/[slug]` and `/checkout` are unmeasured. Both are carried into
Phase 5, and `BACKLOG.md` lists them under what is still owed.

---

## Phase 1 — trust and foundations (in progress)

### Accessibility: all three measured contrast failures fixed

| ID | What | Before | After | Commit |
|---|---|---|---|---|
| A11Y-1 | `--uk-ink-subtle`, tertiary text | 3.75:1 light / 3.95:1 dark | **4.74 / 4.72** | `db3cc3e` |
| A11Y-2 | `--uk-forest` as a foreground, incl. the active tab | 2.75:1 dark | **4.81** | `db3cc3e` |
| A11Y-3 | every form control boundary, incl. the six checkout fields | 1.65:1 light / 1.58:1 dark | **3.22 / 3.23** | this pass |

Two new tokens carry the fix, both following the `--uk-brass-ink` idiom the
palette already used: `--uk-forest-ink` for forest as text or border (plain
`--uk-forest` stays put in the nine places it correctly paints a background),
and `--uk-line-control` for control boundaries (`--uk-line`/`--uk-line-strong`
keep their soft values for dividers). 18 call sites repointed; three left on the
old tokens on purpose, each justified in the audit.

**Evidence.**

- Token maths: `python3 scripts/contrast-check.py` — every pair PASS in both
  themes. The script's pair list was corrected in this pass; it had been
  reporting three settled questions as failures.
- Browser-resolved, not just computed: the active tab reads
  `rgb(62,149,121)` on `rgb(29,25,22)` = **4.81:1** in dark and 13.14:1 in
  light, taken from `getComputedStyle` through the real cascade.
- 30 screenshots at 360x800, 390x844, 768x1024, 1280x800, 1440x900 in both
  themes, in `docs/ui-overhaul/screenshots/phase1-a11y/`.
- Gate: `tsc` 0, `eslint` 0, `vitest` 316/316 across 13 files.

**Regression guards** in `tests/unit/tokens.test.ts`, both mutation-tested —
reverting each token turns the suite red with the measured ratio in the message:

1. a contrast table resolved per theme through the cascade, at 4.5:1 for text
   and 3:1 for non-text that carries meaning;
2. agreement between the two dark blocks. The dark palette is declared twice,
   under `prefers-color-scheme` and under `[data-theme]`; editing one alone
   ships a theme that changes when the user toggles it. I nearly did exactly
   that, which is why the check exists.

### Corrections to my own earlier work

- **A11Y-3 was a non-finding in my audit.** I had recorded `--uk-line-strong` as
  fine because 1.4.11 does not cover decorative separators. True for separators;
  I never checked that the same token drew the border of every form control,
  where it does apply. Corrected in the audit with the reasoning kept, since the
  divider half was right.
- **The dark focus ring was never broken.** I measured forest-in-a-focus-ring at
  2.94:1 and briefly treated it as a fourth failure. Both dark blocks already
  override the ring to `--uk-brass` (8.51:1). The value I measured never applies.
- **`.gitignore` `.next-*/` matched nothing.** The rule I added in `1155280`
  carried an inline comment, which `.gitignore` has no syntax for. Fixed in
  `ae67ae4`.
- **I nearly filed my own audit's P0-1 as a new discovery.** After the a11y
  commits I smoke-tested routes, found `/kitchen-design` 404ing, crawled 58
  links, found six dead, and wrote a document opening "This dimension was
  missing from my Phase 0 audit." It was not missing. `AUDIT.md` §3 already
  listed all six, and the register already carried them as P0-1 and P0-4 — with
  **8 call sites** where my crawl found 4, because the crawl seeded only five
  pages. The audit was more complete than the re-discovery. The document is now
  framed as a runtime re-verification, which is what it actually is.

---

## Link integrity (NAV-1) — guard landed, pages still owed

The one thing the crawl genuinely added was a **ninth** `/kitchen-design` call
site that neither the audit nor the crawl had seen: `c/[slug]/page.tsx:181`
passes it as `actionHref`, not `href`, so an empty-category shopper is handed
the dead route as their escape. `AUDIT.md` is corrected to 9.

That one call site is the argument for a test rather than another read-through,
so `tests/unit/link-integrity.test.ts` now resolves every internal URL in the
source against the real App Router tree:

| Guard | What it catches |
|---|---|
| dead-link scan | any `*href` prop or `redirect`/`push`/`replace` target with no matching route |
| ledger rot-check | a route in `KNOWN_MISSING` that has since shipped — so the page landing forces its line out |
| ledger references | a ledger entry with no `P0-n`/`NAV-n` defect reference |
| scanner self-check | the scan finding the 9 known sites, so it cannot pass vacuously |

`KNOWN_MISSING` is a debt ledger, not a suppression list: the six known-dead
routes are listed with their defect IDs, and the suite fails on a *new* dead
link or on a stale entry. Four mutations were run to prove it can go red — a new
dead `href`, dropping `/track` from the ledger, shipping `/contact` while
leaving it listed, and breaking the route scanner. All four fail; all four were
reverted.

Scope caveat, stated rather than left implicit: this is a **static** scan of URL
literals. It cannot see a template-literal target such as a computed category
or product URL, so it proves no *literal* link is dead — not that every runtime
URL resolves. Those are excluded deliberately.

The six pages themselves are still owed. Nothing here fixes P0-1; it stops the
seventh dead link from being invisible.

---

## Content honesty (H-1, and a second defect found beside it)

H-1 was filed as "the bestseller rail claims sales that never happened". Probing
the database read-only to confirm the numbers turned up a second, separate
fabrication in the same rail's link.

Measured on 2026-09-24 against the live database:

| Surface | Claim | Data |
|---|---|---|
| homepage rail | "Bestsellers — What Nigerian homes are buying most" | 71 orders, **0 paid**, 0 payment rows |
| product cards | "Bestseller" badge, 8 products | `is_bestseller` is a hand-set showroom flag |
| shop sort bar | "Top rated" | 54 products, **0 rated**; `reviews` empty |

The second one is the one I would have missed by reading the code alone.
`ORDER BY rating_avg DESC, rating_count DESC, name ASC` looks like a rating
sort; with every `rating_avg` at 0.0 the tie-break decides it, so **"Top rated"
silently returned the catalogue in alphabetical order** — kettle, soundbar,
battery, inverter. And the "Bestsellers" rail linked straight to it, so two
unrelated fabrications were stitched to one button.

Fixed:

| Before | After |
|---|---|
| "Bestsellers — What Nigerian homes are buying most" | "Showroom picks — The pieces our showroom team keeps coming back to." |
| card badge "Bestseller" | "Showroom pick" |
| rail links to `?sort=rating` | `?sort=relevance` — which really does rank flagged products first |
| "Top rated" always offered | withheld while `ratedProducts === 0`, returns by itself at the first review |

The rail keeps all eight products and its merchandising job; only the claim
about *why* they are there changed. The sort option is hidden, not deleted, and
`sortOptionsFor` now defaults to withholding it so a future call site that
forgets the argument fails safe. `catalogueFacets` supplies the count from an
aggregate added to a scan it already ran — no extra round trip — and the
DB-failure fallback passes 0, so an outage withholds the control too.

This follows a precedent already in that function: `relevance` is relabelled
"Featured" on a plain listing because *"calling that 'Best match' would be a lie
about what the button does."* Same rule, one step further.

**Evidence.** Rendered DOM at all five required viewports (360×800, 390×844,
768×1024, 1280×800, 1440×900): sort controls read `Featured, Newest, Price: low
to high, Price: high to low` with no "Top rated", and every badge reads
"Showroom pick" with no "Bestseller" — asserted in-browser, not inferred from
HTML. 10 screenshots in `screenshots/phase1-honesty/`. Checked the longer badge
label does not overflow the card at 360px. Confirmed the 16 badge strings in the
HTML are 8 in the DOM plus 8 in the RSC payload, not duplicated cards.

**Guards.** `tests/unit/content-honesty.test.ts` — 7 tests. The sort is asserted
absent at zero ratings and present at one, the no-argument default is asserted
to withhold, the pre-existing "Featured" relabel is locked so this change cannot
regress it, and a copy tripwire fails on the removed phrases in copy positions
only (`listCurated('bestseller', 8)` passes a DB key, not a sentence, so
scanning every string literal would flag the data layer for the copy's sins).
Proven red by restoring each of the three claims in turn.

Recorded as DECISIONS **D9**. Owner items: 10's "Related" note is now marked
done, and new item **11** explains the withdrawn sort in plain language and
states that no reviews will be invented to fill the space.

**Also verified while here:** item 10's claim that the six invented "before"
prices were removed is true — 0 published products carry a `compare_at_kobo`
above their price, and nothing renders a strike-through. The discount feature
stays built for real reductions.

---

## Made-to-measure kitchen enquiry (P0-1) — live, and three defects fixed on the way

The brief's second buying path — *design a kitchen and request a quote* — now
exists. `/kitchen-design` asks eight questions, `/kitchen-design/sent` answers
with a `KQ-DDMMYYYY-N` reference, and the row lands in `kitchen_requests`. It
is server-rendered and submits through a server action, so it works with
JavaScript switched off or still downloading; JavaScript only adds the pending
state on the button.

Three things guard it against the ways a form like this goes wrong in public:

- **Sequential references are not a password.** `KQ-25092026-4` is guessable
  and a URL is shared and logged, so the confirmation page refuses anyone
  without a signed grant cookie naming that reference. Asked for someone
  else's, it 404s — verified in a fresh browser context, not just in a unit
  test.
- **One enquiry per intent.** A double tap, a refresh and a back button all
  produce one row. `pg_advisory_xact_lock(hashtext(phone))` serialises
  concurrent submissions, a fifteen-minute window per (phone, layout) returns
  the *first* reference rather than minting a second, and the POST redirects so
  a refresh cannot replay it.
- **Nothing invented.** No prices, no lead times, no response-time promise. The
  page says what happens next only as far as the owner has actually told me,
  and NEEDS-FROM-OWNER item 8 asks for the rest — including whether the
  pre-existing homepage claim *"no obligation, and nothing to pay to start"* at
  `src/app/page.tsx:130` is true. I will not put a response time on the page
  until the owner gives me one they can keep.

### Three defects, found by testing rather than by reading

**1. zod was being downloaded by customers — on this page only.** 13 kB
gzipped of schema library, on the flagship mobile page, for a brief whose
premise is a mid-range Android on unreliable 4G. It nearly went unnoticed: the
route's own chunk was clean, and only `app-build-manifest.json` showed the page
also pulled a shared chunk containing zod. A per-route sweep showed
`/kitchen-design` was the only route in the app paying for it.

The cause was an import pointing the wrong way: the client form imported four
plain option arrays from `validation.ts`, and because that module calls
`z.object(...)` at the top level, webpack cannot shake it out — one value
import drags the whole library in. The fix was not a workaround but the correct
dependency direction, already precedented by `validation.ts` importing
`NIGERIAN_STATES` from `taxonomy.ts`: vocabulary first, then the schema that
accepts it.

| | Route JS | First Load JS | zod in the browser |
|---|---|---|---|
| Before | 18.7 kB | 121 kB | yes — 13 kB gzipped |
| After | **4.37 kB** | **106 kB** | no |

106 kB is exactly the shared baseline, so the page now costs nothing beyond the
framework. zod appears in no client chunk anywhere in the app.

**2. Every radio card announced itself twice.** The label wraps the whole card
so all 56px of it is a tap target, which also put the hint inside the label and
made the accessible name `"Straight run One wall of units."`. `aria-labelledby`
outranks a wrapping label, so the name is now the choice and the hint became
its description — which is what a hint is. The ARIA snapshot reads
`radio "Straight run"`.

**3. The worst one: tapping Send did nothing at all.** `required` on a radio
input is normally right. These inputs are visually hidden 1px controls, and a
browser told to block submission on one has nowhere to anchor its *"Please
select one of these options"* bubble. Measured in Chrome: the submit is
cancelled, the hidden input takes focus, and **the customer sees nothing
happen**. It reproduced whenever question 1 was left unanswered. On a phone
that is not a bug report, it is a lost customer.

The requirement is enforced by the schema instead, which answers with a styled
message the fieldset already points at through `aria-describedby`. `required`
stays on the visible text inputs, where a bubble has somewhere to go and the
browser can answer instantly without a round trip on a metered connection.

### One fix beyond this page

`globals.css` had `scroll-padding-top` for the sticky header but nothing for
the fixed tap bar, so anything scrolled to by the browser rather than by a
thumb — a radio card focused with the arrow keys, an error jumped to after a
failed submit — could land underneath the bottom navigation. That affected
every page, not just this one. `scroll-padding-bottom` now reserves the bar's
height during a scroll the way the layout already reserves it at end of page.

**Evidence.** 7 Playwright tests × desktop and mobile = 14, all green, against
a real database with nothing below the browser stubbed. Real rows confirmed by
direct query: `KQ-25092026-2` through `-5`, zero references violating the
`KQ-[0-9]{8}-[1-9][0-9]*` constraint, ₦1,500,000 stored as `150000000` kobo,
`3200` mm kept as millimetres, and the answers with no column of their own
folded into `notes` behind their labelled preamble. Screenshots at all five
required viewports in `screenshots/phase1-kitchen-design/`.

**Guards.** `tests/unit/kitchen-enquiry.test.ts` gained three bundle-weight
tests that fail if anything reachable from the client imports `zod` or
`validation.ts` — the defect above cannot come back silently. The E2E suite
asserts the invariant behind defect 3 rather than its symptom: *whatever*
control blocks a submit must be big enough to explain itself. Restoring
`required` on the radios was built and served on a throwaway port, and the
guard measured the blocking control at **1px wide** and went red. All four new
guards proven red before being trusted green.

Recorded as DECISIONS **D10** (answers with no column fold into `notes`),
**D11** (no photo upload in v1) and **D12** (option lists live in the domain
module).

**Not done here, and not claimed:** no Lighthouse or axe run on this page yet,
and no Slow-4G / 4×-CPU throttled pass — §2.8 wants both and they are still
owed. The two console 404s on the page are RSC prefetches of `/account` and
`/sign-in` from the shared header and tap bar; both are already on the
`KNOWN_MISSING` ledger in `tests/unit/link-integrity.test.ts`, and neither
comes from this page.

**Gate status at the time of this commit.** `tsc --noEmit` clean, `vitest run`
368 passed across 17 files, `playwright test tests/e2e/kitchen-design.spec.ts`
14 passed across both projects. `next build` compiles but then fails lint on
`src/server/payments.ts:46` — an unused import in the other session's in-flight
refund work, not mine and not something I should edit underneath them. My own
source built green earlier in the same session (`4.37 kB / 106 kB`), and
nothing that enters the build has changed on my side since. Reported, not
patched.

While here I re-verified the secrets rule the brief sets out in §2.4: the only
settings file git tracks is `.env.example`, and `.gitignore` excludes `.env`,
`.env.*`, `*.swp`, `*.swo` and `*~`. Filenames only — no value has been read,
printed or logged. Owner item 9 is closed: the `..env.swp` leftover is gone
from the server. I did not delete it and never opened it.

---

### Typography: the committed webfonts are loaded for the first time

P1-1 (MEDIA-1 + MEDIA-2) and the font half of MEDIA-4, as one commit because
loading the fonts without moving prices first would have broken every price.

Four subset `woff2` files had been in `public/fonts/` since 24 Sep with **no
`@font-face` rule anywhere in the tree** — `git grep font-face HEAD -- src/`
returned nothing — so every visitor up to now read the system stack. They are
loaded now: Figtree for interface, Fraunces for display, both at their full
variable weight ranges, `latin` subsets only.

**The documented plan was right for the wrong reason, and measuring changed the
work.** `MEDIA.md` verified its central claim against the *range files* — the
`--unicodes` arguments the subsetter was asked for — rather than the cmaps of
the binaries that came out. Those disagree: ₦ (U+20A6) is in exactly one of the
four files, `fraunces-latin-ext`, and in **neither** Figtree subset, because
upstream Figtree has no naira glyph at all. So the naira falls back on every
platform no matter which face prices use, and shipping `figtree-latin-ext`
would have bought nothing. A second reason the audit missed outweighs the first:
Fraunces exposes no `tnum`, so `tabular-nums` on `.current` would have silently
stopped aligning prices the moment the display face loaded. Both findings are in
D16; `MEDIA.md` carries a correction block rather than a quiet edit.

**The swap moved the page, so it was measured and then fixed.** Pixel 5,
150 ms / 1.6 Mbps / 4× CPU, fonts blocked against fonts allowed on one build:

| Page | before | after, first attempt | after, shipped |
|---|---|---|---|
| `/` | 0.0000 | 0.0000 | 0.0000 |
| `/shop` | 0.0000 | 0.0000 | 0.0000 |
| `/p/[slug]` | 0.0000 | 0.0001 | 0.0000 |
| `/cart` | 0.0000 | — | 0.0003 |
| `/p/*` not-found | 0.0000 | **0.0553**, 4 of 5 runs | **0.0020** |

The not-found page moved a category list by a full 32 px line: Figtree's average
lowercase advance is 0.4988 em against the container fallback's 0.5633 em, so a
name wrapped to two lines and unwrapped when the font arrived. Two
`size-adjust`ed `local()` faces now match the fallback's metrics to Figtree's,
which cost no bytes and took it to 0.0020.

**Honest caveat.** That 0.0553 is partly a property of this container, which
falls back to DejaVu Sans. A real mid-range Android falls back to Roboto, within
~2% of Figtree, and would have shifted much less untreated. The faces are kept
because they are free and they make the number true on a device that does land
on a wide font.

**Gate, run against the change:** tsc clean, eslint exit 0, 391 unit, 139
integration, `next build` clean, 38 E2E on desktop and mobile. Screenshots at
all five required widths plus a 4× crop of the naira join are in
`screenshots/media-fonts/`.

**Two traps worth carrying forward.**

1. `npm run e2e` is **not** safe to run concurrently with another session. It
   builds into `.next-e2e` regardless of `E2E_PORT`, so two runs clobber each
   other's dist dir; mine died at "Collecting build traces" with `ENOENT` on
   `edge-runtime-webpack.js` while a peer's run held the same directory. Passing
   `NEXT_DIST_DIR` explicitly and calling `next build && playwright test`
   directly is the way to isolate.
2. `tsconfig.json` accumulates a `types` glob per dist directory, `.next`
   included. Since `.next` belongs to whichever session is not using an isolated
   one, that session's rebuild makes `tsc --noEmit` fail here with `TS6053` on a
   file that existed when the glob expanded and was gone when tsc opened it. It
   is not a fault in the code under test, and it passes on retry. Also: building
   into a new dist dir makes Next *append* that glob to the shared
   `tsconfig.json`, which should be reverted rather than committed.

## Known risks

| Risk | Mitigation |
|---|---|
| Context resets have already destroyed background work twice | Everything is written to disk as it is produced, not held in the transcript |
| 4-CPU box caps sub-agent concurrency at 2 | Keep fan-outs small; prefer direct work |
| Staged assets live in `/tmp` | Install them into the repo early in Phase 1 |
| Two owner blockers (photos, dLocal keys) gate real proof | Build designed fallbacks so neither blocks shipping |

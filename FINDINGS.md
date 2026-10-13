# Mobile layout bleed — root causes and fixes

**Branch:** `fix/mobile-responsive-overflow` · **Date:** 2026-10-13
**Reported:** the site renders as if the viewport were desktop-width and bleeds
off the right edge; right-hand content is clipped in every section.

Four independent causes, all confirmed by measurement and all fixed. A fifth
change removes the thing that was hiding them.

---

## How this was measured, and why the obvious measurement lied

The tooling is in `scripts/responsive/`, and three corrections to it were needed
before its output could be trusted. They are worth recording because each one
produced a confident wrong answer first.

1. **`window.innerWidth` is the wrong baseline.** With a classic scrollbar it is
   ~10px wider than the layout viewport, so a page overflowing by less than the
   scrollbar measured as passing. The baseline is `documentElement.clientWidth`.

2. **Phone widths must be measured under mobile emulation.** `isMobile` /
   `hasTouch` put the viewport meta tag through the same pipeline a handset
   uses and make scrollbars overlays that take no layout space. Without it the
   numbers differ from the phone by the scrollbar width.

3. **A box past the right edge is only a bug if nothing clips it.** The children
   of a horizontally scrolling rail legitimately sit off-screen — the rail clips
   them. Counting those reported *24 offenders on a page that did not overflow
   at all*.

And one correction that mattered more than all three: **`body { overflow-x: clip }`
made the page-level assertion meaningless.** Clipping the body means the
document has no horizontal scrollable overflow, so `documentElement.scrollWidth`
reads as the viewport width however far a child sticks out. The only reason the
home page showed up at all was a side effect — Chrome widens the layout viewport
it uses for `position: fixed` elements, so the bottom tab bar measured 430px on
a 390px screen while the element actually at fault was invisible to every
measurement. See cause 5.

Two instruments came out of this:

- `scripts/responsive/audit.mjs` — every route × 7 widths × 2 themes, reports
  page overflow, unclipped offenders, oversized fixed bars, intentional rails
  and masked (clipped) overflow separately.
- `scripts/responsive/locate.mjs` — names the element responsible, by hiding one
  element at a time and asking whether the overflow survives. This was necessary
  because the offender *list* is not the cause: once a page is too wide,
  percentage and `1fr` sizes resolve against the wrong number and innocent
  elements measure too wide. On the product page, one missing grid track
  definition produced six "offenders", none of which was the bug.

---

## Cause 1 — a department illustration sized against the viewport

**Where:** `src/components/CategoryIllustration.module.css` (`.illustration`),
consumed by `src/app/page.tsx` through `.departmentArt` in
`src/app/marketplace-page.module.css`.

**Symptom it produced:** home page 40px wider than the screen at 390px, 33px at
320px. Department tiles rendering as near-empty cream boxes with clipped
headings — *the reported symptom exactly*.

**Evidence:** the `<svg>` in each tile measured `width: 390px, left: 40, right:
430` inside a 174px tile. Hiding `ul.departmentGrid` removed the overflow;
hiding any single tile did not.

**Why:** `.illustration` is `position: absolute` with `top/left/width/height` in
percentages, because its first consumer — `CategoryTile` — uses it as a
background layer and provides `position: relative`. The newer department tile
provides no positioned ancestor, so the illustration's containing block became
the viewport: `width` resolved against 390px, and an absolutely positioned box
**escapes the `overflow: hidden` of any ancestor that is not its containing
block**, so the tile could not clip it either.

**Fix:** `.departmentArt` is now a containing block (`position: relative`) *and*
the illustration is returned to normal flow for this consumer
(`position: static`). Either alone is sufficient; both are kept so the next tile
to reuse the component inherits the guard. Separately,
`CategoryIllustration` now merges a caller's `className` instead of discarding
it — it previously wrote `className={styles.illustration}` after `{...props}`,
which left a consumer no way to re-position the art.

---

## Cause 2 — a grid with no column definition, sized to its widest child

**Where:** `src/components/ProductGallery.module.css` (`.gallery`).

**Symptom:** every product page **432px wider than a 320px phone** — the single
worst overflow found, and reproduced on the live deployment with the identical
figure.

**Evidence:** `.gallery` measured `clientWidth: 288, scrollWidth: 712`, its one
grid track computed to `712px`, and `nav.thumbs` measured 712px wide.

**Why:** `.gallery` set `display: grid` with no `grid-template-columns`, so it
got one **implicit auto track**, and an auto track is sized to the *max-content*
of its widest item. The widest item is the thumbnail strip: eleven 64px thumbs
plus gaps ≈ 712px. `overflow-x: auto` on that strip gives it a min-content of
zero, but a track asks for max-content. Everything after that was arithmetic on
a wrong number — `.strip` sets `grid-auto-columns: 100%`, so each slide became
712px too, and the buy box laid itself out against a 712px row.

`min-width: 0`, already present, could not help: it constrains the gallery as an
item of *its* parent, not the tracks inside it.

**Fix:** `grid-template-columns: minmax(0, 1fr)`, plus a rule for the
`.thumbs` wrapper, which had none at all and so defaulted to its content's width.

---

## Cause 3 — a scroll affordance removed at the width that needed it

**Where:** `src/components/FilterPanel.module.css` (`.sorts`).

**Symptom:** `/shop`, `/shop?q=…` and every department page 70–85px too wide at
**768px** — tablet, which the brief requires to be correct.

**Evidence:** `nav.sorts` measured 542px wide at `left: 295` inside a 439px
column, with `white-space: nowrap` on each chip.

**Why:** the sort row was `nowrap` at every width, with a scrolling rail added
only below `47.9375rem`. `48rem` is also where `browse.module.css` switches the
page to `15rem minmax(0, 1fr)` — so the breakpoint that took the scroll
affordance away was the same breakpoint that cut the results column from the
full width to ~440px. The row stopped being able to scroll at exactly the width
where it stopped fitting.

**Fix:** wrapping is now the default, which cannot overflow at any width, and
phones opt *out* of it to keep the existing (and correct) reasoning that a
three-line sort row pushes the first product below the fold. Nothing is hidden
at any width.

---

## Cause 4 — a dead rule's negative margins on a fixed bar

**Where:** `src/app/p/[slug]/page.module.css` (`.actionsRow`).

**Symptom:** the sold-out action bar on every product page was **32px wider than
the screen** at 320–430px. This is the "promo/toast pill spans wider than the
screen" in the report.

**Evidence:** `.actionsRow` computed `position: fixed, width: 352px` in a 320px
viewport, in 16 of the audited route/width/theme combinations.

**Why:** the file had **two `@media (max-width: 760px)` blocks** defining the
same element. The later one (the marketplace redesign) restyles the bar as
`position: fixed; inset-inline: 0`. Every property of the earlier rule was
already being overridden by it — every property except
`margin-inline: calc(var(--uk-gutter) * -1)`, a full-bleed trick that is correct
for an in-flow bar and wrong for a fixed one, where `inset-inline: 0` has
already made the box the width of the viewport. The margins then added a gutter
at each end.

A fixed element cannot grow the document, so this was invisible to a
page-level overflow assertion while being perfectly visible to a customer.

**Fix:** the superseded rule is removed, so the bar has one definition rather
than two that have to agree.

---

## Cause 6 — the page scrolled sideways at a 200% browser text size

**Where:** `src/components/ProductGrid.module.css` and
`src/components/ProductRail.module.css` (`.head`),
`src/components/MarketplaceChrome.module.css` (the home trust strip).

**Symptom:** with text set to 200% — a browser setting, not a zoom — the home
page was 102px wider than the screen at 390px and 15px at 320px.

**Why:** the same "cannot shrink" family as causes 2 and 3, triggered by type
rather than by content. The section headers are flex rows holding a heading and
a "see all" link with no `flex-wrap`, and the heading is set in rem, so at 200%
the row needed 460px in a 326px column. In the trust strip, each item's text
block had no `min-width: 0`, so its automatic minimum size was its longest
word — wider than a 160px column at 200%.

**Fix:** the header rows wrap, which changes nothing at normal text size. The
trust text can shrink and, at the extreme, break a word: a broken word is
worse-looking than a neat one and much better than a page that scrolls sideways
because somebody enlarged their text.

`ProductGrid`'s `.section` also gained an explicit `minmax(0, 1fr)` track. It
was not overflowing, but it had the same implicit-auto-track shape that made the
product gallery 712px wide, and a named track cannot do that.

---

## Cause 7 — touch targets below 44px, and one card with no target at all

**Symptom:** 41 controls under 44px on the home page alone at 390px.

The one that mattered was not a size. In `RecommendedGrid` the product
photograph was not a link — unlike `ProductCard` and `LightningDeals`, which
both link theirs — so the two-line title was the only way into the product and
the only target on the card, at 150×31px. **A thumb landing on the picture did
nothing.** The image is now a link, matching the other two card components,
with `QuickAddToCart` left as its sibling so the two targets do not nest.

The rest were sizes, and most were the same mistake as cause 4 — a later rule
quietly overriding a correct earlier one:

| Control | Was | Now |
|---|---|---|
| Header icon buttons (cart, account) | declared 44×44, then `clamp(38px, 11vw, 44px)` on phones and 36px below 360px — 44px only above ~400px | 44px at every width; the header's `minmax(0, 1fr)` search column gives up the space |
| Header search field | 42px | 44px |
| Sort chips | declared 44px, overridden to 42px further down the same file | 44px |
| Category strip links | 36px on phones, 40px elsewhere | 44px |
| Footer navigation links | 36px | 44px |
| Breadcrumb links | no height set; measured 13px | small type kept, 44px hit area |

**Result:** zero controls under 44px without a larger equivalent, on all five
flows at 320px and 390px. axe-core reports zero violations at WCAG 2.2 AA
before and after.

Two distinctions were added to `scripts/responsive/a11y.mjs` to make that count
mean something:

- **A larger equivalent counts.** WCAG 2.2's target-size criterion is met when
  an equivalent control on the page is big enough, which is the normal case for
  a product card: a 31px title beside a 180px photograph going to the same
  place. Without this, the count is dominated by second links to destinations
  that are already comfortably tappable — 41 raw findings on the home page
  reduce to 4 real ones.
- **A control clipped to one pixel is not a target.** The native `<select>`
  behind `PremiumSelect`'s enhanced control is 1×1 by design; the thing a finger
  lands on is its replacement.

Deliberate truncation is likewise not counted as clipped text: `.category` on a
product card is `white-space: nowrap; overflow: hidden; text-overflow: ellipsis`,
and an ellipsis is a designed truncation at any text size.

### Not changed, and why

- **The promo bar's "Shop now →" link (63×17px).** It sits in a 32px
  announcement strip; a 44px target inside it means a 44px strip, which costs
  12px above the fold on every page. `/shop` is reachable from the bottom tab
  bar and the category strip, both comfortably over 44px, so the equivalent
  control is there. Recorded rather than fixed.

---

## Cause 5 — `body { overflow-x: clip }`, which hid all of the above

**Where:** `src/styles/globals.css`.

This was not a cause of overflow; it was the reason the overflow presented as
*clipping*. The page was 40px wider than the phone, nothing scrolled, and the
extra 40px was cut off the right-hand edge of every section instead — the chip
row cut mid-word, the hero card cut, the price cards cut. One cause, many
symptoms.

It also could not have worked as a fix even on its own terms: the offender in
cause 1 was absolutely positioned with the viewport as its containing block, and
such a box escapes an ancestor's overflow.

**Fix:** removed, with the reasoning recorded in the file. Overflow is now a
visible test failure, which is the only state in which
`tests/e2e/responsive.spec.ts` means anything.

---

## Hypotheses from the brief that the evidence disproved

Each was checked against the running page, not read off the stylesheet.

| Hypothesis | Verdict |
|---|---|
| (a) Viewport meta wrong or missing | **No.** `width=device-width, initial-scale=1, viewport-fit=cover` — correct in the repo *and* in the live HTML. |
| (b) `100vw` / fixed pixel widths ignoring safe areas | **No.** Every `100vw` use is inside a `max()`/`min()` guard or a desktop media query; on a phone `max(gutter, calc((100vw - 1240px)/2))` resolves to the gutter. None contributed. |
| (c) Grid/flex items that cannot shrink | **Yes** — causes 2 and 3. |
| (d) `white-space: nowrap` rows that never wrap | **Yes** — cause 3. |
| (e) Breakpoints that never collapse desktop layouts | **Mostly no.** Home, footer, product and browse layouts all collapse correctly. The real breakpoint defect was cause 3: an affordance removed at the join between two adjacent queries. |
| (f) Negative margins, absolute or decorative layers sized to a desktop canvas | **Yes** — causes 1 and 4. |
| (g) Long unbreakable strings (prices, SKUs) | **No.** Prices use tabular numerals; spec values already set `overflow-wrap: break-word`. The 30-character product title from the reported screenshot wraps correctly. |
| (h) Desktop components rendered unconditionally on mobile | **No, in the current code.** The footer is mobile-first (1 → 2 → 4 columns at 40rem / 64rem); breadcrumbs are a contained, horizontally scrollable trail. See the decisions below. |

---

## Decisions on the "web leftovers"

The brief requires these to be adapted rather than deleted, and that the choice
be recorded.

- **Breadcrumbs on product and department pages — kept as they are.** They are
  already the honest mobile treatment: a single scrollable row
  (`overflow-x: auto` with `nowrap` inside) that is contained and contributes no
  page overflow. They carry real navigational value up the category tree and are
  the page's structured trail. Deleting them would remove a feature to fix a bug
  that is not there.
- **The site footer — kept, unchanged.** It is already mobile-first: one column
  on a phone, two at 40rem, four at 64rem. The multi-column desktop footer in
  the report is what the *deployed* build renders; the current code does not.
- **The category chip row — kept as a full-bleed scrolling rail.** A chip cut by
  the screen edge is the affordance that says "this scrolls". Its appearance in
  the report ("Wor…", "Shop /" cut mid-word) was the page-level overflow plus
  the body clip, not the rail: with cause 1 fixed, the rail scrolls and nothing
  is lost.
- **`MarketplaceBanner`'s clipped circle — left alone, deliberately.** Its
  `::after` is positioned at `right: -70px` inside `overflow: hidden`, so the
  audit reports 70px of "masked" overflow on that card. It is decoration,
  correctly clipped, and contributes nothing to the page. This is why the CI
  test asserts on *unclipped* overflow only and the audit script reports clipped
  overflow separately, for a human to tell design from defect.

---

## The deployed build

Asked, as the brief requires, rather than assumed.

- **The live build is not meaningfully stale, and it has these bugs.** It serves
  the same component markup (`departmentArt`, `departmentGrid`) and the same
  product slugs as this checkout, and the product page at 320px measured
  **+432px of overflow — identical to the local pre-fix figure** for cause 2.
- **Live measurement from this environment is unreliable.** Vercel's Security
  Checkpoint answers some requests with HTTP 403 and a page of its own. Readings
  that appeared clean at 360/390/412px were measuring *that* page, not the
  application — the `departmentArt` element was absent and `body`'s computed
  `overflow-x` was `visible`, neither of which is true of the app. Only the
  320px run got through to the real site. Anything claimed about the live site
  here rests on that one render plus the fetched HTML.
- **A redeploy is required** for any of this to reach the reported phone. These
  fixes are in the repository, not in the deployment.

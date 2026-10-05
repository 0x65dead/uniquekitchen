# Phase 2 — Home, and the gate that was dark

## Step 0 — turn the progressive-enhancement gate back on

`bad-day.spec.ts` could not run. Its setup needs a published, buyable product
**with variants**; this catalogue has 54 products, 52 archived, and the two
published ones have no variants between them. Four tests failed on the
precondition and twelve never ran — and it had been that way since before the UI
work started (verified at the `pre-phase-1` tag: identical 4 failed, 12 did not
run).

Per decision 3 the suite now brings its own product. `tests/support/fixtures.ts`
inserts one published product with three active variants and 40 units of stock
each, and takes it away afterwards. **No real product is published, unarchived or
edited.** Nothing below the fixture block in the spec changed — no assertion was
touched.

Two things were got wrong first and are worth recording:

- **The fixture was keyed per project.** `beforeAll` does not run once per
  project; with `fullyParallel` it runs in *every worker* that receives any of
  the file's tests, so two workers raced on the same SKU and one died on
  `duplicate key value violates unique constraint "products_sku_key"`. The key
  is now project **and** `parallelIndex`, which also stops two workers drawing
  down the same stock.
- **The zero-rows assertion was in the wrong place.** A worker cannot honestly
  assert "no fixture rows anywhere" while a sibling worker is still shopping. It
  moved to `global-teardown.ts`, which is the only thing that runs after every
  worker has finished. It also sweeps leftovers from a killed worker and throws
  if any survive.

Deleting the fixture is safe, and that was checked against the live schema rather
than assumed: `product_variants`, `inventory`, `cart_items`, `product_media`,
`product_delivery_options`, `reviews` and `wishlist_items` all cascade from
`products`, while **`order_items.product_id` is `ON DELETE SET NULL`**. The
orders `bad-day` really places keep their history and their own snapshot of what
was bought. Nothing deletes an order or an order item.

### What it caught within minutes: two Phase 1 regressions

| | Pre-phase-1 app | Phase 1 app |
|---|---|---|
| `losing the connection mid-purchase never claims a sale that did not happen` | pass | **fail** |
| `a refresh in the middle of shopping keeps the cart` | pass | **fail** |
| `a delivery state chosen before the JavaScript lands is not erased` | **fail** | **fail** |

Blame was assigned by running the *current* spec against a build of the
`pre-phase-1` tag on its own port, so the only variable was the application.

Both regressions were the **optimistic cart count**, and the second one is the
serious half:

- **Offline, a tap still moved the badge to 1.** Nothing had been added and
  nothing could be. The shop said otherwise.
- **On Slow 4G it lost real items.** The badge reached 1 while the POST was still
  in flight. A customer who believes the badge and navigates immediately cancels
  that request — the item is gone, having just been confirmed to them. The spec
  reloads at exactly that moment and the cart came back empty.

The second is why this was not fixed with a timeout or a cleverer
reconciliation. A predicted count tells someone an item is theirs before it is,
and acting on that belief is what destroys it. So the badge now shows the
server's count and nothing else: `CartProvider` is gone, `AddToCartForm` no
longer predicts, and `CartBadge` is a plain component with no hooks and no client
state — which means it reads correctly **before hydration**, which is the whole
point on this connection.

Instant feedback moved to where it can be honest: the button flips to "Adding…"
on the frame of the tap (13 ms measured) and the toast fires on a confirmed
success. The plan permits predicting counts; it does not require it, and the
evidence here says not to.

`bad-day` is now **14 passed, 2 failed** — byte-identical to the pre-phase-1
app, with the single remaining failure proven pre-existing.

### Still failing, pre-existing: the delivery state select

`a delivery state chosen before the JavaScript lands is not erased` fails on both
builds, waiting 90 s for `select[name="deliveryAddress.state"]`. It is checkout's
own, it predates this work, and **Phase 6 owns it** — that phase rebuilds the
state picker and must keep the native select as the no-JS path, which is exactly
what this test guards. It is fixed there, not patched here.

## Phase 2 — Home

The pain point was not that the home page lacked content. It was that at 412px
the first screen was a headline, two buttons and nothing to touch: eleven
departments and three product rails all sat below a full screen of hero, so a
visitor who did not already know they wanted "Kitchens & Cabinets" had to scroll
to discover that departments existed.

### The department rail

`CategoryChips` — one full-bleed, snapped, horizontally scrolling row of all
eleven departments plus "All products", placed inside the hero directly under the
buttons. The chip cut off at the right edge is what says there is more, without a
scrollbar, an arrow or a line of instruction. From 48rem up it wraps into a group
instead, because nothing is hidden off-screen there.

**No JavaScript and no database.** The names come from `CATEGORY_TAXONOMY`, a
module constant, so the rail is in the first bytes of HTML and works before — and
without — hydration. `listCategories` would have added artwork and counts, but it
would have put the one thing that must appear instantly behind a query, and a
count beside a department name is a claim that goes stale the moment something is
archived.

### The hero, tightened

Phone padding reduced, lede and actions pulled up, and the four assurance panels
turned from a stacked grid into a snapped horizontal strip — about 320px of a
phone screen reduced to about 80px, with the half-visible panel doing the same
job the chips do. From 40rem up it is the grid it always was. The typographic
hero, the forest/cream/brass palette and the serif headline are untouched.

### Rails, and the rule against padding them

`ProductRail` now renders nothing below `MIN_RAIL_ITEMS` (3), up from "nothing
when empty". Two products under "New arrivals" does not mean the shop has new
arrivals; it means the shop has two products, and a heading over a half-empty
strip is a merchandising claim the catalogue cannot support.

Added `listNewestByDepartment`, which gets the newest published products for
**every** department in one round trip — a recursive term maps each category to
the top-level department it sits under, since products hang off leaves like
`lace` rather than off `womens-fashion`, and `ROW_NUMBER` takes the newest few
per department. The alternative was eleven queries on a `force-dynamic` page with
no cache to hide behind. At most three departments get a row, so the front page
shows the shape of the shop rather than dumping the catalogue.

"New in <department>" is a statement about publish order, which is a fact in the
data — unlike a bestseller or a rating, which this shop has no basis for (D9).

### Loading: an explicit boundary, not a `loading.tsx`

Per decision 2 there is no `loading.tsx` here. The hero and the department rail
render outside any boundary — neither touches the database — and everything that
does is inside one `<Suspense>` with a `SkeletonRail` fallback. The home page has
no action form, but the rule is applied anyway so the next person to add one does
not have to rediscover the hang.

### Proving the rails render

`tests/e2e/home-rails.spec.ts` asserts the boundary from both sides with
test-owned products: two are **not** dressed up as a rail, three are, the
per-department row fills from the same set, and after cleanup the rail is gone
again. It captures `screenshots/phase-2-rails/home-with-rails.png`, which is the
only way to see the rails as a customer with a full catalogue would.

It runs in **one project only**. It asserts a whole-catalogue property — how many
published products carry `is_featured` — so it needs sole ownership while it
runs. The first version failed for exactly that reason: `desktop` and `mobile`
each added two products and the rail correctly saw four.

Afterwards: **0 fixture products, 0 orphan inventory rows, 54 products total** —
the number the owner started with.

## Gate 2 — results

| Gate | Result |
|---|---|
| `tsc --noEmit` / `eslint .` | clean / clean |
| Unit | **540 passed** |
| Integration | **206 passed** |
| Playwright | **48 passed, 2 skipped, 2 failed** |
| `action-trials.mjs` | **12/12** product add, **12/12** cart "+" |
| `status-codes.spec.ts` | **8 passed** |
| `axe-scan.mjs` | **0 violations**, 5 viewports × 8 routes |
| Screenshots | 48 light + 48 dark, all 200 |

Playwright went from Gate 1's *33 passed / 13 skipped / 4 failed* to **48 passed /
2 skipped / 2 failed** — the twelve `bad-day` tests that never ran now run, and
ten of them pass.

Both remaining failures are the same test in two projects,
`a delivery state chosen before the JavaScript lands is not erased`, proven
pre-existing against a build of the `pre-phase-1` tag. Both skips are declared
and documented (`admin-catalogue` desktop-only; `home-rails` one-project-only).

One failure during the gate was mine and was fixed, not excused: `bad-day`'s
`beforeAll` now does a database round trip *and* a page load per candidate
product, which overran the default 60 s hook budget under the full suite's
parallel load — on `desktop` while `mobile` passed, which is the signature of
load rather than a bug. The hook was given 180 s. No assertion was touched.

### One accessibility regression, found and fixed

`axe` reported 2 serious `scrollable-region-focusable` violations at 360px and
390px on the home page. They were mine: the assurances strip scrolls but, unlike
the department rail, contains no links, so a keyboard user could not reach the
panels off-screen. It is now a labelled tab stop with a visible focus ring.

`scripts/axe-scan.mjs` was also changed to print *which* element on *which route
and viewport* broke each rule. It reported only counts before, so the first move
after every scan was to reproduce the violation by hand.

### Performance — median of 3, 412×915, 4× CPU, Slow 4G

| Route | LCP median | range | CLS | First-load JS | Δ vs pre-phase-1 |
|---|---|---|---|---|---|
| `/` | **1876 ms** | 1856–1964 | 0.0000 | 104.7 KB | +0.6 |
| `/shop` | 7656 ms | 7652–7660 | 0.0003 | 104.9 KB | +0.5 |
| `/cart` | 1916 ms | 1872–1960 | 0.0002 | 105.7 KB | +0.5 |
| `/signin` | 1852 ms | 1820–1860 | 0.0000 | 101.5 KB | +0.5 |
| `/kitchen-design` | 2080 ms | 2072–2092 | 0.0000 | 104.7 KB | +0.4 |
| `/p/material-lace` | 16428 ms | 16404–16544 | 0.0000 | 107.5 KB | +1.2 |
| `/c/kitchens-cabinets` | 2328 ms | 2320–2392 | 0.0000 | 104.9 KB | +0.4 |

Tap → paint: add to cart **14 ms**, wishlist **17 ms**.

The home page got **faster** (2012 ms at Gate 1 → 1876 ms) while gaining a
department rail, because the hero and the rail no longer wait on a database query
to paint. Its JS grew by 0.1 KB, since the rail ships no client code at all.

The product page's LCP is the image-bandwidth problem Phase 3 owns, with the
acceptance criteria already written into the plan.

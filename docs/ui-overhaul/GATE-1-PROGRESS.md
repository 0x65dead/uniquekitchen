# Gate 1 — progress log

Running note so a lost session can be picked up at the last clean commit.
Rollback for the whole phase: `git reset --hard pre-phase-1-20261002_041113`.

## Step 0 — serve-prod.sh (done)

`scripts/serve-prod.sh [port] [dist]` is now the only sanctioned way to stand up
a build. It kills the old process **both** by command line and by whoever the
kernel says holds the port (the first alone is not enough — `next start` spawns
the listener as a child), waits for the port to actually free, builds, restores
`tsconfig.json`, starts, and then **fetches a stylesheet the served HTML names
and requires a 200**.

That last check is the point. Three separate "regressions" in this phase were a
stale server: a build had replaced the chunks a running server still had in
memory, every asset 400'd, and pages came back unstyled and unhydrated while
still answering 200. Two of them cost a full round of false diagnosis.

## Step 1 — the 404 regression (done)

**What it was.** `loading.tsx` wraps a segment's page in Suspense; Next commits
the HTTP status with the first streamed bytes, so a later `notFound()` renders
the 404 *screen* inside a **200 OK**. Archived products were being served to
crawlers, caches and link previews as pages that exist.

**Corrected finding.** The Gate 1 report said `generateMetadata` was the fix and
the layouts were redundant. **That was wrong**, and wrong for the same reason as
everything else in this phase: it was measured against a stale server. Removing
the layouts put all three cases straight back to 200 with the metadata refusal
still in place. The **segment `layout.tsx` is the mechanism** — it renders
outside the Suspense boundary its own `loading.tsx` creates. The metadata
refusal is kept as belt and braces and is documented as such.

| Route | pre-phase-1 | after loading.tsx | now |
|---|---|---|---|
| `/p/<archived>` | 404 | 200 | **404** |
| `/p/<unknown>` | 404 | 200 | **404** |
| `/c/<unknown>` | 404 | 200 | **404** |
| `/p/<live>` | 200 | 200 | 200 |
| `/c/<live>` | 200 | 200 | 200 |
| `/shop`, `/cart` | 200 | 200 | 200 |

`/shop`, `/cart` and `/account` were never at risk: none calls `notFound()`
(`/account` redirects, 307).

**Guard.** `tests/e2e/status-codes.spec.ts` asserts the three 404s *and* that
live routes are still 200, so "refuse everything" cannot pass. 11 passed across
both projects, with `admin-catalogue.spec.ts` step 18 unchanged.

**Also fixed.** `link-integrity.test.ts` pinned three call sites by `file:line`.
Three edits this phase moved a line and failed the suite on a number, which
teaches people to update the number instead of reading the test. Now matched by
file, with the shapes it is really testing spelled out.

**Known wart:** `tsconfig.json`'s `**/*.ts` matches `.next-s1/types/**`, so
deleting a route leaves stale generated types and `tsc` fails until the next
build. `rm -rf .next-s1/types` clears it.

## Next: step 2 — pricing (9dc9a1f)

Read the commit message and the live checkout copy, confirm "fee confirmed after
checkout" is intended, then rewrite the six stale integration tests in a
test-only commit. `src/server/pricing.ts` is not to be touched. Target:
integration 0 failed.

Then: 3 images, 4 JS budget, 5 finish the gate.

## Step 2 — pricing tests (done)

**Is the behaviour intended?** Yes, and both sources say so independently.
The commit message is `feat: confirm delivery fee separately after checkout`.
The live customer copy agrees on every surface: `CheckoutForm.tsx` — "Delivery
is not charged online. After your order is confirmed, the delivery partner will
contact you to confirm the destination and current service fee before
dispatch."; the order page — "Your delivery partner will contact you after the
order is confirmed to agree the…"; and `checkout-state.ts` — "Delivery is
confirmed separately after checkout." Nothing contradicts it.

`src/server/pricing.ts` untouched. Six stale tests rewritten to the new
contract, each carrying the reason in the test rather than in a commit nobody
will read again. The assertions were **inverted rather than deleted**: the
property still worth guarding is a property about money — the order is written
with the goods total and nothing else, so it can never be charged for a
delivery nobody quoted.

**Integration: 206 passed, 0 failed.**

**One consequence worth a decision.** The zone is no longer resolved at all, not
merely unpriced: `deliveryZoneName`, `minDays` and `maxDays` all come back null,
so checkout now shows the customer neither who delivers nor roughly when, and
the hour-level windows in `product_delivery_options` reach nobody on this path.
I have asserted the nulls so the behaviour is recorded rather than assumed, but
whether the *estimate* should have gone along with the *fee* looks like a
product question rather than an implementation one.

## Next: step 3 — images

`img-quality` plus a width cap (gallery ~1000–1200px, cards ~600–800px; phones
at 412 CSS px are 2–3× DPR so do not under-resolve). Measure KB and LCP on Slow
4G before and after, and compare 412px screenshots for sharpness.

## Step 3 — image delivery (done, with a caveat)

Rollback for this step alone: `git reset --hard pre-images-20261002_161614`.

**What the gateway actually does**, measured on a real product CID across the
whole ladder before changing anything:

| width | plain | `img-quality=76` | `webp` + q76 |
|---|---|---|---|
| 320 | jpeg 56.4 KB | jpeg **44.3 KB** | webp 53.0 KB |
| 480 | jpeg 112.0 KB | jpeg **88.2 KB** | webp 102.4 KB |
| 640 | jpeg 178.1 KB | jpeg **139.1 KB** | webp 155.2 KB |
| 800 | jpeg 250.1 KB | jpeg **195.2 KB** | webp 211.9 KB |
| 1000 | jpeg 291.4 KB | jpeg **208.3 KB** | webp 225.3 KB |
| 1200 | jpeg 291.4 KB | jpeg 208.3 KB | webp 225.3 KB |
| 1600 | jpeg 291.4 KB | jpeg 208.3 KB | webp 225.3 KB |

Three conclusions, all evidence not guesswork:

1. **`img-quality` works** — 21–28% off at every width.
2. **WebP is worse here, at every single width.** The sources are
   already-compressed JPEGs; re-encoding costs more than it saves. And
   `img-format=auto` is a plain no-op — identical bytes to omitting it. So the
   srcSet's old `format: 'auto'` bought nothing, and the obvious "serve WebP"
   improvement would have made the page heavier. Both are now documented in
   `media.ts` so nobody re-adds them.
3. **The source is ~1000px.** 1000, 1200 and 1600 return the identical object,
   so the old 1440 and 1920 rungs were instructions to send the full file
   dressed up as a responsive ladder.

**Changed.** `img-quality=76` on every transform; ladder capped to
`[320, 480, 640, 800, 1000, 1200]`; a shorter `[320…800]` ladder for cards, with
`scale="full"` on gallery slides. 1200 rather than 1000 so a sharper source
uploaded later still serves well and a 412px/3× phone is not under-resolved.

**Result on the product page at 412px:**

| | before | after |
|---|---|---|
| image bytes | 1,137 KB | **900 KB** (−21%) |
| requests | 9 | 9 |
| LCP (Slow 4G, 4× CPU) | 18,568 ms | **17,488 ms** (−6%) |

**The caveat, stated plainly: this is not the win the page needs.** The
remaining weight is structural, not a transform setting — the gallery loads
**all four** slides at ~208 KB each because a horizontal scroll strip puts them
inside the scrollport, so `loading="lazy"` never defers anything. Fixing that is
worth ~600 KB and several seconds, far more than quality was, but it is gallery
behaviour (Phase 4) rather than image delivery, so it is **not** done here.

Screenshots for the sharpness check are at
`docs/ui-overhaul/screenshots/step-3-images/412x915/product.png` against
`…/phase-0-baseline/412x915/product.png`. **I have not compared them visually
myself** — owed verification, and the one thing in this step I cannot assert.

## Next: step 4 — JS budget

Lazy-load `Sheet`, `SearchSheet` and the drag code with prefetch on
touchstart/focus/idle; no-JS fallback unchanged; report first-load JS per route
before and after. Current: 116.3–119.4 KB per route against a 101.0–106.3 KB
baseline. Then step 5, finish the gate.

## Step 3a — gallery deferral: attempted, reverted

Tag: `pre-gallery-defer-20261002_171310`. Tree returned to `b37a046`.

**Diagnosis first (read-only).** On the throttled profile at 412px the LCP element is the
first gallery slide (`img-width=1000&img-quality=76`). It is already `loading="eager"`,
already `fetchpriority="high"`, and its `sizes` correctly selects 1000w for a 412px screen
at DPR 2. **All three things are already right.** The page simply fetches nine images at
load — `1000w:196KB 320w:44KB 1000w:165KB 320w:40KB 320w:43KB 1000w:203KB 320w:38KB
1000w:168KB` = 899 KB — because the strip scrolls sideways, so every slide is inside the
scrollport and `loading="lazy"` defers nothing. At ~50 KB/s that is ~18 s of image traffic
competing with the LCP image, which alone is 196 KB ≈ 4 s.

**The fix did not work, twice, and the measurement said so both times.** `data-src` parking
on slides 2+, promoted on first scroll or `requestIdleCallback`:

  - with `<noscript>{slides.map(...)}</noscript>`: React renders `<noscript>` *children* as
    real DOM on the client, so the fallback re-fetched exactly what had been deferred.
    **9 requests before, 9 after.**
  - with `<noscript dangerouslySetInnerHTML>`: the server HTML was verifiably correct
    (`data-src` ×3, one eager `src`), and Chrome parsed the `<noscript>` anyway during
    hydration. **Still 9 requests**, with JS on and with JS off.

So a `data-src` + `<noscript>` gallery cannot work. That makes this a gallery restructure,
which is out of scope here, so it was reverted rather than left half-done. Recorded in the
plan as Phase 3 acceptance criteria (initial image bytes < ~350 KB, LCP < 4 s, no-JS still
shows every image) plus two candidate structures to choose between by measurement.

## Step 3b — measurement hygiene

`scripts/perf.mjs` now runs each route `PERF_RUNS` times (default 3) and reports
`median [min–max]` for LCP, the median CLS and the worst CLS. The reason is in the numbers:
the same product page with the same bytes reported LCP at 17,488 ms, then 23,452 ms, then a
median of 15,392 ms across three runs. A 34% spread between single readings makes any
before/after built on them meaningless.

**Baseline re-stated on the new method** (median of 3, same build as the step-3 commit):

| Route | LCP median | range | CLS | First-load JS |
|---|---|---|---|---|
| `/` | 2,028 ms | 1,928–2,524 | 0.0000 | 116.3 KB |
| `/shop` | 7,560 ms | 7,560–7,572 | 0.0000 | 116.6 KB |
| `/cart` | 2,068 ms | 2,020–2,380 | 0.0002 | 117.4 KB |
| `/signin` | 2,096 ms | 1,984–2,140 | 0.0000 | 113.2 KB |
| `/kitchen-design` | 2,136 ms | 2,124–2,236 | 0.0000 | 116.5 KB |
| `/p/material-lace` | **15,392 ms** | 14,032–15,456 | 0.0000 | 119.7 KB |
| `/c/kitchens-cabinets` | 2,400 ms | 2,396–2,424 | 0.0000 | 116.7 KB |

Tap → paint: add to cart 15 ms, wishlist 9 ms. Both far inside the 100 ms budget.

## Next: step 4 — JS budget

Lazy-load `Sheet`, `SearchSheet` and the drag code with prefetch on touchstart/focus/idle.
Target +8 KB of the 101.0–106.3 KB baseline. Current 113.2–119.7 KB.

## Step 4 — winning back the JS budget

The brief was to lazy-load `Sheet`, `SearchSheet` and the drag code with prefetch on
touchstart, focus and idle, and to land within **+8 KB** of baseline per route.

### What the split actually bought: nothing

`SiteHeader` lives in the root layout, so `Sheet` and the ~180 lines of pointer arithmetic
behind the drag were in the shared first-load chunk of every route — including routes where
no sheet can be opened. Splitting them out is clearly right, so it was done:
`SearchSheet` keeps the inline `<form>` and a boolean, and `SearchSheetBody` (which imports
`Sheet`, and through it `lib/gesture.ts`) is a `next/dynamic` import.

Measured, that split moved the shared chunk by **+0.5 KB in the wrong direction**. The
`next/dynamic` wrapper and the extra module record cost marginally more than the ~1 KB of
component code they deferred. The split was kept anyway — it is correct in principle, it is
what makes the drag code absent from pages that cannot drag, and it will matter as Phases
3–6 add sheets — but it is not where the budget went.

### Where the budget actually went: a one-line config flag

Bisected by building the same tree twice with nothing but the flag changed:

| `experimental.viewTransition` | Shared first-load chunk |
|---|---|
| `true` | **115 KB** (66.2 + 46.3 + 2.1) |
| `false` | **103 KB** (45.8 + 54.2 + 2.6) |

**12 KB gzipped, on every route, for a flag.** That is the entire overrun, and it is an
order of magnitude more than every component built in Phase 1 put together (~1 KB).

It is now `false`, with the measurement written into `next.config.ts` so the next person
does not re-enable it casually. What it currently buys is a root cross-fade — the
`::view-transition-old/new(root)` rules in `globals.css` are harmless and stay, dormant. The
shared-element card→page morph the flag exists for is **Phase 4** work. That is the right
moment to judge 12 KB, because that is the first moment there is something to judge it
against.

### Per-route first-load JS, gzipped

| Route | Pre-phase-1 | Now | Δ |
|---|---|---|---|
| `/` | 104.1 KB | 104.6 KB | **+0.5** |
| `/shop` | 104.4 KB | 104.9 KB | **+0.5** |
| `/cart` | 105.2 KB | 105.7 KB | **+0.5** |
| `/signin` | 101.0 KB | 101.5 KB | **+0.5** |
| `/kitchen-design` | 104.3 KB | 104.7 KB | **+0.4** |
| `/p/[slug]` | 106.3 KB | 107.7 KB | **+1.4** |
| `/c/[slug]` | 104.5 KB | 104.9 KB | **+0.4** |

Worst route **+1.4 KB** against a +8 KB target and a +15 KB budget. For that we have sheets,
drag, toasts, an optimistic cart, a route progress bar, a collapsing header and five route
skeletons.

### The first open of the search sheet, on the throttled profile

412×915, 4× CPU, Slow 4G (400 kb/s, 400 ms RTT), production build. Measured in-page with
`performance.now()` across `requestAnimationFrame` so Playwright's own round trips are not
counted.

**Prefetch alone was not enough.** The chunk arrived in time — *zero* chunk requests after
the tap, whether the sheet was tapped 3 s or 9 s after load, so `touchstart`/`focus`/idle all
win the race. But tap → `data-state="open"` was still **410 ms**, because the network had
been removed and React's mounting had not. 410 ms after a deliberate tap reads as a missed
tap.

So the warm path now also *mounts* the sheet, closed, as soon as the chunk lands. The tap
then only flips an attribute:

| | tap → sheet open |
|---|---|
| Lazy + prefetch only | 410 ms |
| Prefetch + pre-mount closed (now) | **123–157 ms** |

This is safe to do because `Sheet` renders its children only while it is present, so the
sheet's `autoFocus` input does not exist until it opens — pre-mounting cannot raise the
keyboard on somebody who never asked for it. That is noted in the component, because it is
the kind of thing a later refactor breaks silently.

123–157 ms is on a **4× CPU throttle**, i.e. deliberately worse than the phone. It is not a
real-hardware number and is not claimed as one.

## Step 5 — the gate, and the bug it found

The gate found a real bug, in Phase 1 code, that no single test run would have
caught. It is written up first because it is the most important thing on this page.

### `loading.tsx` on a route with a server action makes that action hang

**Symptom.** Add to cart sits disabled on "Adding…" for ever. No console error, no
unhandled rejection, no network failure. The item **is** in the cart — the server did its
job — but the button never comes back, no confirmation is announced, and the cart badge
never moves. About **one attempt in six**.

**How it was found.** Six end-to-end tests failed. Two were a separate problem of mine (see
below). The rest looked like flake, and were not.

**Measurement.** Twelve trials per build, phone-sized, against a production build,
reproduced with `scripts/action-trials.mjs`:

| Build | Product "Add to cart" | Cart "+" |
|---|---|---|
| Pre-phase-1 (`9dc9a1f`) | **10/10** | — |
| Phase 1, with `loading.tsx` | **4/10**, then 8/10, then 10/12 | **10/12** |
| Phase 1, `loading.tsx` removed | **12/12** | — |
| Phase 1, fix applied | **12/12** | **12/12** |

**What it was not.** Four hypotheses were measured and killed, each one wrong:

  - *The duplicate POST.* Every add fires a second request that Chrome reports as
    `ERR_ABORTED`. It is in the pre-phase-1 build too, 9 times in 10, and that build never
    hangs. It is an unread response body, not a fault.
  - *My `submit` wrapper.* `action={(fd) => { bump(); formAction(fd) }}` really does
    dispatch twice, and was really wrong, but removing it did not fix the hang.
  - *The optimistic `bump()`.* Removed entirely: still 8/10.
  - *A remount.* A JS property set on the `<form>` node survived every failure, and no
    skeleton ever appeared. The subtree is never replaced.

**What it is.** The response arrives complete and intact — 33,569 bytes in every trial,
passing and failing alike, with the *fastest* complete stream among them belonging to a
failing trial. React simply never applies it: the button stays `disabled`, no toast is
raised, the badge stays empty. The action promise never settles. The one variable that
changes the outcome is the presence of the route-level Suspense boundary that `loading.tsx`
creates on the route the action posts to. Because the update is inside a transition React
shows no fallback, so the wait is completely invisible.

**The fix.** `loading.tsx` is removed from the three routes that host server-action forms:

| Route | Action forms | Skeleton |
|---|---|---|
| `/p/[slug]` | `AddToCartForm`, `ReviewForm`, wishlist | **removed** |
| `/cart` | `CartLineControls` (±, remove) | **removed** |
| `/account` (covers `/account/wishlist`) | `removeWishlistAction` | **removed** |
| `/shop` | none | kept |
| `/c/[slug]` | none | kept |

A working buy button beats a loading skeleton, and it is not close. The two read-only browse
routes keep theirs and are unaffected.

**This costs part of a Phase 1 deliverable and part of amendment F**, and it is a decision
for you — it is in the gate report's "waiting on you" list. It is not closed: Phase 3 can
try an explicit `<Suspense>` inside `page.tsx` instead of a segment `loading.tsx`, with
`scripts/action-trials.mjs` as the acceptance test. That carries its own risk, because an
inner boundary can commit the HTTP status early, which is exactly the 404 bug this gate
already fixed once.

### A second bug of mine, in the same place

The toast live region was `role="status"`. The inline message under every Add-to-cart button
is also `role="status"`, so `getByRole('status')` became ambiguous and six tests failed on a
strict-mode violation. The tests were right: a screen-reader user enumerating statuses would
have found a permanent empty one. The region is now `aria-live="polite"` with no role, which
announces identically.

### `bad-day.spec.ts` cannot run, and could not before Phase 1

The progressive-enhancement gate is **dark**, and this is the one gate the plan calls
non-negotiable, so it is stated plainly rather than buried.

Its setup needs a published, buyable product **with variants**. The database has 54
products, 52 archived, and the two published ones — `material-lace` and `uk-pot-0001` —
have **zero** rows in `product_variants` between them. The precondition cannot be met.

Verified pre-existing by running the spec from the `pre-phase-1-20261002_041113` tag against
a build of that tag, on its own port: **4 failed, 12 did not run** — identical to now. Phase
1 changed nothing about it.

I did not fix it, because fixing it means creating product data, and the standing
instruction is not to unarchive or edit product data and not to run `pnpm db:seed`. It needs
a decision, and it is in the "waiting on you" list.

### The six checkout failures, resolved

Four were the hang. Two were the `role="status"` collision. One more assertion was stale
rather than failing: `Delivery — Lagos` was the settle signal for a delivery re-price that
`9dc9a1f` removed, the same change whose six integration assertions were rewritten earlier
in this gate. It now asserts the contract that actually holds — delivery reads
"To be confirmed" — so a future change that silently starts pricing delivery at checkout is
still caught.

## Gate 1 — results

Production build, isolated dist dir `.next-s1`, served on port 3301 via
`scripts/serve-prod.sh` (which refuses to hand back a server whose assets 404).

| Gate | Result |
|---|---|
| `tsc --noEmit` | clean |
| `eslint .` | clean |
| Unit (`vitest`) | **540 passed**, 24 files |
| Integration | **206 passed**, 11 files |
| Playwright | **33 passed, 4 failed, 13 skipped** — every failure and skip is `bad-day.spec.ts` or the documented desktop-only admin skip |
| `axe-scan.mjs` | **0 violations**, 5 viewports × 8 routes |
| Screenshots | 48 light + 48 dark, all 200, incl. 412×915 |
| Sheet drag, throttled | passes, 5 behaviours (below) |

### Playwright, test by test

Pre-phase-1 figures are **observed**, by building the `pre-phase-1-20261002_041113` tag in a
separate worktree and running it on its own port — not inferred.

| Test | Pre-phase-1 | Now | Cause |
|---|---|---|---|
| `checkout.spec.ts` guest buy (desktop, mobile) | pass | **pass** | was failing mid-gate on the action hang **and** a stale `Delivery — Lagos` assertion; both fixed |
| `checkout.spec.ts` second order (desktop, mobile) | pass | **pass** | was failing on the `role="status"` collision and the hang |
| `checkout.spec.ts` order access (desktop, mobile) | pass | **pass** | same |
| `admin-catalogue.spec.ts` (desktop) | pass | **pass** | step 18 untouched |
| `admin-catalogue.spec.ts` (mobile) | skip | **skip** | declared `test.skip` — asserts the exact generated slug, so it must be the only claimant of that name. Documented in the file since before this phase |
| `bad-day.spec.ts` variant purchase (desktop, mobile) | **fail** | **fail** | `the catalogue should publish a buyable product with variants` |
| `bad-day.spec.ts` back button (desktop, mobile) | **fail** | **fail** | same precondition |
| `bad-day.spec.ts` other 6 × 2 projects | **did not run** | **did not run** | the precondition above fails first |
| everything else | pass | **pass** | |

The "13 did not run" the last report owed exact numbers for: **12** are `bad-day.spec.ts`
(6 tests × 2 projects) blocked by the variant precondition, and **1** is the declared
desktop-only admin skip. The numbers are identical before and after Phase 1.

### Performance — median of 3, 412×915, 4× CPU, Slow 4G

| Route | LCP median | range | CLS | First-load JS | Δ vs baseline |
|---|---|---|---|---|---|
| `/` | 2012 ms | 1784–2200 | 0.0000 | 104.6 KB | +0.5 |
| `/shop` | 7752 ms | 7652–7760 | 0.0000 | 104.9 KB | +0.5 |
| `/cart` | 2052 ms | 1956–2220 | 0.0002 | 105.6 KB | +0.4 |
| `/signin` | 2032 ms | 1956–2032 | 0.0000 | 101.5 KB | +0.5 |
| `/kitchen-design` | 2228 ms | 2164–3496 | 0.0000 | 104.7 KB | +0.4 |
| `/p/material-lace` | 16508 ms | 16340–17324 | 0.0000 | 107.7 KB | +1.4 |
| `/c/kitchens-cabinets` | 2392 ms | 2380–2448 | 0.0000 | 104.9 KB | +0.4 |

| Budget (amendment D) | Threshold | Result |
|---|---|---|
| CLS, every route | < 0.05 | **0.0000–0.0002** |
| First-load JS growth | < ~15 KB | **+1.4 KB worst route** |
| Tap → visual feedback | < 100 ms | **add to cart 13 ms, wishlist 10 ms** |

The product page's 16.5 s LCP is the image-bandwidth problem diagnosed earlier in this
document. It is **not** regressed by Phase 1 and it is **not** fixed: it is Phase 3 work with
written acceptance criteria in the plan.

### The sheet drag, on the throttled profile

4× CPU, Slow 4G, 412×915, production build. Driven with real touch events through
`Input.dispatchTouchEvent` — the drag ignores `pointerType === 'mouse'` by design, so a
synthetic mouse drag proves nothing and the first attempt that used one was wrong.

| Behaviour | Result |
|---|---|
| Long drag down (460 px) | dismisses; panel tracked the finger across **29 samples, 33px → 460px** |
| Short drag (40 px) | springs back, stays open |
| Fast flick (120 px, high velocity) | dismisses on velocity, as designed |
| Escape | closes |
| Close button | present, closes |

**The drag has not been tried by a human on a real phone.** Everything above is throttled
Chromium. Throttling models a slow CPU and a slow network; it does not model a real
touchscreen's sampling rate, a real compositor, or what the gesture actually feels like
under a thumb. That check is still owed and is in the "waiting on you" list.

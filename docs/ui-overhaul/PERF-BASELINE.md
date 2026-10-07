# Performance baseline — before the app-experience work

Captured 2026-10-02 against a production build of `9dc9a1f`
(tag `pre-phase-1-20261002_041113`), served from `.next-s1` on port 3301.

Method: `node scripts/perf.mjs .next-s1 http://127.0.0.1:3301`. 412×915, 4× CPU
throttle and Slow 4G for LCP/CLS; unthrottled for tap → paint. LCP and CLS come
from the browser's own PerformanceObserver entries in one scripted load — they are
comparable between runs of this script, and they are not field data.

Screenshots: `docs/ui-overhaul/screenshots/phase-0-baseline/412x915/` and
`…/phase-0-baseline-dark/412x915/`.

## Routes

| Route | Status | LCP (ms) | CLS | Shifts | First-load JS (gz) |
|---|---|---|---|---|---|
| `/` | 200 | 1960 | 0.0002 | 1 | 104.1 KB |
| `/shop` | 200 | 8064 | 0.0003 | 1 | 104.4 KB |
| `/cart` | 200 | 1748 | 0.0002 | 1 | 105.2 KB |
| `/signin` | 200 | 1608 | 0 | 0 | 101.0 KB |
| `/kitchen-design` | 200 | 1752 | 0 | 0 | 104.3 KB |
| `/p/material-lace` | 200 | 18568 | 0 | 0 | 106.3 KB |
| `/c/kitchens-cabinets` | 200 | 2596 | 0 | 0 | 104.5 KB |

| Interaction | Tap → paint |
|---|---|
| add to cart | 13 ms |
| wishlist save | 11 ms |

## What these numbers say

**CLS is already excellent** — 0.0003 at worst against a budget of 0.05. The
existing aspect-ratio reservation and metrics-matched font fallback are doing
their job. The work ahead must not spend that: every new sticky element, sheet and
collapsing header has to animate on a reserved box rather than by changing layout.

**Tap → paint already passes**, at 11–13 ms, because React's `useFormStatus` flips
the button label the moment the action starts. So the budget's letter is met today.
What is missing is not speed but *confirmation*: the only signal that an item
reached the cart is a server round trip, after which an inline sentence appears.
That is the gap Phase 1 closes with the toast and the optimistic count — and it
means this number should be read as "already fine, do not regress it", not as the
measure of whether the cart feels instant.

**Two LCP outliers, both image-bound.** `/p/material-lace` at 18.6 s and `/shop` at
8.1 s on Slow 4G. The product page downloads **1,137 KB of images across 9
requests** at 412px. The cause is not the code emitting wrong URLs — it emits
`img-width` and `img-format` correctly — it is what the gateway does with them:

| Request for one real CID | Returned | Bytes |
|---|---|---|
| bare | `image/jpeg` | 229,222 |
| `img-width=320` | `image/jpeg` | 58,739 |
| `img-width=320&img-format=auto` | `image/jpeg` | 58,739 |
| `img-width=320&img-format=webp` | `image/webp` | 68,204 |
| `img-width=828&img-format=webp` | `image/jpeg` | 229,222 |
| `img-width=320&img-format=webp&img-quality=75` | `image/webp` | 51,544 |

Three facts follow. `img-format=auto` is a **no-op** on this gateway, so the AVIF/WebP
intent buys nothing. WebP at default quality is **larger** than the source JPEG, and
only wins once `img-quality` is set. And a width at or above the source width returns
the **original**, so the upper rungs of the 320→1920 ladder all serve the full file —
which is what a 412px screen at DPR 2 asks for, and why four gallery slides come to
~900 KB.

This is image **delivery**, not the interaction layer, and it is not in the approved
phase list. It is recorded here with numbers rather than fixed, because it is the
largest single speed lever on the storefront and the decision to pull it is the
owner's. See the Gate 1 report.

## Catalogue state at baseline

52 of 54 products are `ARCHIVED` and 2 are `PUBLISHED` — the result of deliberate
curation through the admin on 2026-09-30, recorded in `audit_logs` as 52
`product.status_changed` entries. Only those 2 carry media.

This matters for the comparison, not just for the shop: Phase 2's home rails and
Phase 3's grid are specified to render **real data only**, and today that is two
products. If more are published between now and a later gate, the visual diff will
be dominated by content rather than by the work. The pre-phase-1 tag makes that
recoverable — the "before" can be rebuilt and re-shot at whatever catalogue state
the "after" is measured against.

## Budgets these numbers set

| Budget | Threshold | Baseline |
|---|---|---|
| CLS | < 0.05 every route | 0.0003 worst |
| First-load JS | +15 KB gz max per route without justification | 101.0–106.3 KB |
| Tap → visual feedback | < 100 ms | 11–13 ms |
| Slow-4G / 4×-CPU project | must not regress | passing |

# Prioritised backlog

Every defect from the six Phase 0 audits, in the order I intend to fix them.
Ordered by what it costs a customer, then by what it costs to fix — a one-line
fix that breaks sign-in for everybody outranks a week of work that improves a
page nobody can reach yet.

Priorities mean: **P0** the business cannot transact. **P1** a customer can
transact but will distrust or abandon. **P2** real defect, contained blast
radius. **P3** worth doing, nothing breaks if it waits.

Sources: `AUDIT.md`, `MEDIA.md`, `audit/data-model.md`,
`audit/payments-checkout.md`, `audit/design-a11y-content.md`,
`audit/navigation-link-integrity.md`.

---

## P0 — the business cannot transact

| # | Item | Cost | Blocked on |
|---|---|---|---|
| P0-1 | ~~`/kitchen-design` does not exist~~ | — | **Done** — live, 3 defects fixed on the way |
| P0-2 | **dLocal unconfigured.** `POST /api/webhooks/dlocal` → 503. No payment can complete, which is why all 88 orders in the database are `EXPIRED` with zero `payments` rows. | — | **Owner** — credentials. See `NEEDS-FROM-OWNER.md`. |
| P0-3 | **No product photography anywhere.** `media_assets`, `product_media`, `review_media` all zero rows; 0 of 61 categories have an `image_cid`. A shop with no pictures does not sell. (MEDIA-7) | — | **Owner** — photographs. |
| P0-4 | **Auth is unreachable through the UI.** A complete auth backend and a `/signin` page both exist, but the header, tap bar and footer all link to `/sign-in`. Next prefetches it on every page load, so the 404 is paid site-wide, not just when somebody taps it. | **~10 min** | Nothing. Pick one spelling, redirect the other. |
| P0-5 | **No order-lookup path.** `/track` and `/account/orders` both 404, so a guest who loses the confirmation email has no way back to their order. | ~half a day | Nothing. |

P0-4 is the single highest value-per-minute fix in this document: auth is
already written, tested and deployed, and one spelling disagreement is hiding
all of it.

## P1 — a customer can transact but will distrust or abandon

| # | Item | Cost | Notes |
|---|---|---|---|
| P1-2 | `/account` — header icon and bottom-nav tab both land here. | ~1 day | |
| P1-3 | `/contact` — footer link. | ~2 hours | Partly owner-blocked on real phone/address. Ship with what `brandConfig()` already knows. |
| P1-4 | **MEDIA-3** — no favicon, no manifest, no `og:image`. `/favicon.ico`, `/manifest.webmanifest` and `/site.webmanifest` all 404, and a link shared to WhatsApp gets no picture. 342 KB of brand assets are already committed and referenced by nothing. | ~2 hours | Highest trust-per-hour item here. WhatsApp is the sharing channel in this market. |
| P1-5 | No legal pages; no `robots.txt`, no `sitemap.xml`. | ~3 hours | |
| P1-6 | **MEDIA-4, remainder.** The font half landed with P1-1 — `/fonts/:path*` is now `immutable`. The rest of `public/` (342 KB of brand assets) is still `max-age=0`. | **~15 min** | Do it with MEDIA-3, which is what puts those assets on a page. Same caveat as the fonts: these filenames are not content-hashed, so an asset that changes needs a new name. |
| P1-7 | **RESIL-1** — an add-to-cart that fails because the connection dropped escalates to the root `src/app/error.tsx`. The page body is replaced by "Something went wrong" / "Try again", taking the product and its buy button with it. | ~half a day | Found by the §2.8 offline test. It does **not** claim a sale that did not happen — that invariant is asserted and holds — but a dropped request on 4G should be an inline retry beside the button, not the loss of the page. Guarded by `tests/e2e/bad-day.spec.ts`, written against the requirement so it keeps passing once this is fixed. |

## P2 — real defect, contained blast radius

| # | Item | Cost | Notes |
|---|---|---|---|
| P2-1 | **DATA-1** — `pruneExpiredCarts` has no caller while its comment claims "Called by the maintenance route". No cart is ever deleted. | ~1 hour | Nothing has been missed yet; the earliest `expires_at` falls due **2026-10-18**. Mirror one of the three existing task routes. |
| P2-2 | **DATA-2** — every rejected add-to-cart leaves an orphan cart row (99.2% of carts are empty). | **~20 min** | Move `cart.ts:272` below the three `ok: false` guards. Add a unit test. |
| P2-3 | **PAY-2** — the 404/retry comment in `handleNotification` contradicts `DLOCAL-VERIFIED.md:347`. | ~15 min | Comment only. Same class as DATA-1. |
| P2-4 | **MEDIA-9** — re-run the bundle secret scan once real credentials exist. It currently reports `PASS` with 7 of 10 variables unset, so most checks proved nothing. | ~15 min | **Gated on P0-2.** Brief §8 is not satisfied until this runs for real. |
| P2-5 | **MEDIA-6** — `private-media.ts` signs URLs for `/api/media/[id]`, which does not exist, and nothing imports it. | ~half a day | Build it with the upload path (MEDIA-5), not before. |
| P2-6 | **MEDIA-5** — no upload path exists, so §13's size/MIME/quota controls are unbuilt rather than unenforced. | ~2 days | Not a vulnerability today: there is no endpoint to attack. Needed before the owner can add photography without a developer. |
| P2-7 | No `/search` route; search works only via `/shop?q=`. | ~2 hours | |

## P3 — worth doing, nothing breaks if it waits

| # | Item | Cost |
|---|---|---|
| P3-1 | **DATA-4** — add `idx_notifications_user_id`. The other 24 unindexed FKs are all on tables under 100 rows; revisit at ~10,000. | ~15 min |
| P3-2 | **DATA-3** — checkout empties the cart but keeps the row (`orders.ts:531`). | ~15 min |
| P3-3 | **DATA-5** — `products_category_id_fkey` is the only FK relying on the implicit `NO ACTION`; make it an explicit `RESTRICT` to match the other 48. | ~15 min |
| P3-4 | Restore the fridge handling note ("let it stand upright for 4 hours before switching on") as a `specifications` Handling row. | ~15 min |
| P3-5 | **MEDIA-10** — the shipped subsets cannot set Yoruba. Full orthography needs U+1EB9, U+1ECD, U+1E63 and the combining dot below U+0323; `latin` has none of them and `latin-ext` supplies only U+1E63. Re-subset with `--unicodes=U+1E63,U+1EB9,U+1ECD,U+0323` added if the owner ever wants Yoruba copy. | ~30 min |

---

## Not defects — resolved since the Phase 0 snapshot

Recorded so they are not re-filed by the next reader:

- **P0-1 `/kitchen-design`** — built, live, three defects found and fixed by
  testing rather than by reading.
- **All three measured contrast failures** — fixed and verified (`db3cc3e`).
- **The 404 page's recovery button** — it linked to `/kitchen-design`, which
  now exists. Both its links resolve.
- **No admin area** — `/admin` now exists (another session's surface).
- **The variant select was destroyed by every successful add** (`AddToCartForm`).
  React 19 resets a form when its action resolves, and a reset restores a
  `<select>` to its *attribute* default — which was never updated. On the 9 of
  54 published products that have variants, a customer buying two tapped Add
  twice, was told "Added to your cart" twice, and got one: the second tap was
  refused by `required` validation on a control the reset had emptied, with
  nothing rendered to say so. Fixed by pinning `defaultSelected`; guarded by
  the double-tap test in `tests/e2e/bad-day.spec.ts`, which was confirmed to go
  red against the pre-fix build.
- **The same trap on checkout, one layer deeper** (`CheckoutForm`). Its
  protection derived the attribute default from the server's echo only, so a
  state chosen *before* hydration — ordinary on the connection this shop is
  built for, and the whole point of the visible "Update totals" button — was
  overwritten with the empty value, leaving "Place order" refused by native
  validation on the last screen before payment. Found by testing my own
  first-attempt mistake against a page I had not yet suspected. Fixed by
  adopting the DOM's value when React has none; guarded, and confirmed red
  against the pre-fix build (`Expected: "Abia", Received: ""`).
- **NAV-1's guard** — `tests/unit/link-integrity.test.ts` now fails on any *new*
  dead link, and equally when a ledgered one starts resolving, so the five
  remaining entries cannot rot.

- **The webfonts were committed but loaded by nothing** (P1-1, MEDIA-1 +
  MEDIA-2). Four subset woff2 files had sat in `public/fonts/` since 24 Sep with
  no `@font-face` rule anywhere in the tree, so every visitor read the system
  stack. Now wired up, with prices moved to the sans in the same commit. **The
  reason recorded here previously was wrong and is worth correcting**: it said
  ₦ (U+20A6) is in `latin-ext`, implying Figtree's `-ext` subset would supply
  it. Reading the cmaps shows ₦ is in exactly one of the four files —
  `fraunces-latin-ext` — and in *neither* Figtree subset, so shipping more
  Figtree buys nothing and ₦ falls back on any stack. A second reason nobody
  had noticed matters more: Fraunces exposes no `tnum`, so `tabular-nums` on
  `.current` would have silently stopped aligning prices the moment the display
  face loaded. See D16 for the measurements, including the layout shift the
  swap introduced (0.0553 on the not-found page) and the metrics-matched
  fallback that took it to 0.0020.

## Verification still owed on the Phase 0 gate

All three deferred runs have now been executed. What they found is in
`audit/baseline-lighthouse-axe.md`; what remains owed is narrower:

- **Lighthouse** — run on `/` only. `/shop`, `/p/[slug]` and `/checkout` are
  still unmeasured, and those are where the weight actually is.
- **Performance is unresolved, not unchanged-and-fine.** Four runs of one
  identical build scored 79/80/87/89 with TBT between 390 ms and 720 ms. A
  single run cannot detect a change smaller than ~250 ms of TBT on this box.
  Take the median of three; treat any Performance delta under ~10 points as
  unproven. `DECISIONS.md` D13 rejects a CI performance gate on these numbers.
- **axe** — 45 violations to 0, and Accessibility 96 to 100, both causal. Also
  `/` only.
- **Throttled Playwright** per §2.8 — done: 8 tests in
  `tests/e2e/bad-day.spec.ts` under CDP Slow 4G and 4× CPU, passing on desktop
  and mobile. They found two real defects (both now fixed, recorded above) and
  RESIL-1 (P1-7, open).
- **Not covered by any of it:** bfcache is disabled site-wide by `no-store` on
  every `ƒ (Dynamic)` route, and TBT 390–720 ms with Max Potential FID ~400 ms
  is a hydration cost nobody has attributed yet. Both are Phase 5 work, not
  Phase 0 gaps.
- **One a11y finding noted but not filed:** the header cart badge is
  `aria-hidden="true"` and the link's accessible name is just "Cart", so the
  count is never announced. Cheap to fix; needs a decision on the wording.

The blocker that held these up — a production build clobbering a peer session's
running dev server — is solved: `NEXT_DIST_DIR=.next-kitchen` builds into an
isolated directory and `E2E_BASE_URL` points Playwright at an already-running
server instead of starting its own. Recorded in `DECISIONS.md`.

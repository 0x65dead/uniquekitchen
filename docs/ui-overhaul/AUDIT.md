# Unique Kitchen — Phase 0 audit

**Date:** 2026-09-24 **Branch:** `ui-overhaul` **Baseline commit:** `01eda39`
**Method:** read the codebase, run the app on `localhost:3200`, probe every
route, verify every claim at file:line. No application file was modified.

Dimension detail lives in [`audit/`](audit/):
[data and commerce](audit/data-commerce.md) ·
[payments, auth, security](audit/payments-auth-security.md) ·
[media and performance](audit/media-performance.md) ·
[design, a11y, content honesty](audit/design-a11y-content.md)

---

## 1. Executive summary

**The brief describes a different application from the one in this repository.**
That is the most important finding, and everything else follows from it.

Brief v2 §3 states the stack is Supabase Postgres with Supabase Auth and Google
OAuth, and guesses Paystack or Flutterwave for payments. The repository uses raw
`pg` against `DATABASE_URL`, a hand-written cookie session layer, and **dLocal**.
Brief §4's defect list — unstyled controls, no design tokens, no dark mode,
missing security headers — describes an older deployment. None of those defects
are present.

What is actually here is a **considered, mature Next.js 15.5 / React 19
storefront** whose author left careful reasoning in comments. It already has
nonce-based CSP, a full security-header set, HSTS with preload, AVIF/WebP, a
design-token system, automatic dark mode, a skip link, deliberate
anti-enumeration on order access, and honest empty states. Several decisions I
arrived at independently were already made here, and made well.

The real problem is not quality. **It is absence.** Roughly a third of the
navigation points at routes that were never built, and the two things that make
the business work — taking a payment, and showing a customer what they are
buying — are both switched off.

### The five things that stop this shop functioning

| # | Finding | Effect |
|---|---|---|
| 1 | `/kitchen-design` does not exist | The homepage hero button, the centre mobile tab and the *only* path to buy a made-to-measure kitchen all 404 |
| 2 | dLocal has no credentials | `POST /api/webhooks/dlocal` → 503. **No payment can complete, ever** |
| 3 | No product photography exists | Not "some missing" — none. The catalogue is invisible |
| 4 | No sign-in, sign-up or account route | Nothing can ever issue a session, so nobody can ever be signed in |
| 5 | No order-lookup path | Both advertised recovery links 404; guest access expires with a 30-day cookie |

Items 2 and 3 are owner blockers ([NEEDS-FROM-OWNER.md](NEEDS-FROM-OWNER.md)
items 5 and 1). Items 1, 4 and 5 are mine to build.

**Plus three honesty defects that are live right now** (§9), all breaching brief
§2.9: the homepage claims "what Nigerian homes are buying most" on a shop where
no payment has ever completed; six products display invented strike-through
"before" prices; and — most seriously — **every product in the catalogue carries
an invented delivery window, returns period and warranty term**. All three are
being fixed.

### The shape of the work

This is not a redesign. The foundations are sound and re-pouring them would
breach brief §2.3. It is **completion, then refinement**: build the missing
routes onto the existing primitives, then raise the visual and interaction
quality to the §9 scorecard.

---

## 2. Stack of record

| Layer | Reality | Evidence |
|---|---|---|
| Framework | Next.js 15.5.25, App Router | `package.json`, dev server banner |
| UI | React 19, TypeScript strict, CSS Modules | `package.json`, `tsconfig.json` |
| Database | PostgreSQL via raw `pg ^8.13.1` | `src/lib/db.ts`; **no** `@supabase/*` dependency |
| Auth | Hand-written cookie sessions | `src/server/auth.ts`, `src/server/session.ts` |
| Payments | **dLocal**, REDIRECT flow, NGN | `src/server/dlocal/*`, `docs/ASSESSMENT.md` |
| Media | Pinata / IPFS, CIDs in Postgres | `src/lib/media.ts`, `src/server/private-media.ts` |
| Email | nodemailer + SMTP | `package.json` |
| Documents | pdfkit, qrcode | `package.json` |
| Validation | zod ^3.23.8 | `package.json` |
| Tests | Vitest ^2.1.3, Playwright ^1.48 | 15 unit/integration files, 1 e2e spec |

`Supabase*` and Google variable names exist in the environment but **no file in
`src/` reads them**. They are leftovers. See [DECISIONS.md](DECISIONS.md) D1.

---

## 3. Route map

### Routes that exist (13 files)

| Route | File | Status |
|---|---|---|
| `/` | `src/app/page.tsx` | 200 |
| `/shop` | `src/app/shop/page.tsx` | 200 — also serves search via `?q=` |
| `/c/[slug]` | `src/app/c/[slug]/page.tsx` | 200 — 19 categories verified |
| `/p/[slug]` | `src/app/p/[slug]/page.tsx` | 200 — 30+ products verified |
| `/cart` | `src/app/cart/page.tsx` | 200 |
| `/checkout` | `src/app/checkout/page.tsx` | 307 → `/cart` when empty (correct guard) |
| `/orders/[orderNumber]` | `.../page.tsx` | 404 for unknown **and** for other people's — deliberate |
| `/orders/[orderNumber]/pay` | `.../pay/page.tsx` | exists |
| `/orders/[orderNumber]/pay/return` | `.../return/page.tsx` | exists |
| `POST /api/webhooks/dlocal` | `route.ts` | **503 — not configured** |
| `POST /api/tasks/expire-orders` | `route.ts` | exists |
| root layout | `src/app/layout.tsx` | — |
| 404 | `src/app/not-found.tsx` | well written |

Error boundaries: `src/app/error.tsx` and `src/app/global-error.tsx` exist.
**No `loading.tsx` exists on any route** — so no route streams a skeleton, which
is a real cost on slow 4G. See §6.

### Routes that are linked but do not exist

Six hrefs 404 sitewide. Each was probed; each call site is cited.

| Dead route | Linked from | Severity |
|---|---|---|
| `/kitchen-design` | **9 call sites** — `TapBarNav.tsx:12`, `SiteHeader.tsx:133`, `SiteFooter.tsx:59`, `page.tsx:56` (hero), `page.tsx:132`, `p/[slug]/page.tsx:264`, `not-found.tsx:23`, `shop/page.tsx:152`, `c/[slug]/page.tsx:181` | **P0** |
| `/sign-in` | `SiteHeader.tsx:38` (signed-out branch) | **P0** |
| `/account` | `SiteHeader.tsx:38` (signed-in branch), `TapBarNav.tsx:14` | **P0** |
| `/account/orders` | `SiteFooter.tsx:65` "Your orders" | **P0** |
| `/track` | `SiteFooter.tsx:56` "Track an order" | **P0** |
| `/contact` | `SiteFooter.tsx:62` "Contact us" | P1 |

Also absent: `/about`, `/returns`, `/delivery`, `/privacy`, `/terms`, `/faq`,
`/help`, `/search`, `/styleguide`, and any `/admin` surface.

### Static files

**There was no `public/` directory at all.** That single fact explains every
one of these 404s: `/robots.txt`, `/sitemap.xml`, `/favicon.ico`, `/icon.svg`,
`/manifest.webmanifest`.

Sharper still: `src/middleware.ts:90` already excludes exactly those paths from
the middleware matcher, with a comment describing them as "served straight from
disk". Nothing serves them. The matcher is aspirational.

*(Resolved in part during Phase 0: `public/brand/` and `public/fonts/` now
exist with optimised assets, wired to nothing. See DECISIONS D4.)*

---

## 4. Component inventory

18 components in `src/components/`. Only **two** are client components, which is
a genuinely good ratio.

| Component | Type | Note |
|---|---|---|
| `AddToCartForm.tsx` | **client** | justified — form state |
| `TapBarNav.tsx` | **client** | justified — needs `usePathname` |
| `BrandMark.tsx` | server | inline SVG arch mark, `currentColor` + `--uk-brass` |
| `ProductImage.tsx` | server | raw `<img>` **by deliberate design** — see below |
| `ProductGallery.tsx`, `ProductCard.tsx`, `ProductRail.tsx` | server | catalogue display |
| `CategoryTile.tsx`, `Breadcrumbs.tsx`, `FilterPanel.tsx`, `Pagination.tsx` | server | browse |
| `Price.tsx` | server | NGN formatting |
| `EmptyState.tsx` | server | used by three distinct no-results states |
| `SiteHeader.tsx`, `SiteFooter.tsx`, `MobileTapBar.tsx` | server | chrome |
| `SetupNotice.tsx` | server | surfaces unconfigured services |
| `icons.tsx` | server | icon set |

### Two things already done well, which I will not "fix"

**`ProductImage.tsx` uses a raw `<img>` on purpose.** The eslint-disable carries
the reasoning: the IPFS gateway already resizes, so routing bytes through
`next/image` would proxy them back through our own server to repeat work the
gateway has done — adding latency and egress cost for nothing. The two things
`next/image` actually buys, a `srcSet` and reserved space, are both provided
here via `publicImageSrcSet` and a ratio-locked frame. This is correct.

**The missing-image placeholder is already honest.** When there is no CID — or
no configured gateway — it renders a tinted panel seeded from the product name,
carrying the product's initial, with `role="img"` and the real product name as
`aria-label`. Not a broken-image icon, not a grey void. This is the fallback
that carries the site until photographs arrive.

**`BrandMark.tsx`** renders the arch as inline SVG, explicitly so the brand needs
no font and no photographic asset when the media gateway is unconfigured. It is
the reason the header looks intentional today. My optimised raster marks
supplement it for OG images, favicons and app icons — they do not replace it.

---

## 5. Data, API and tests — inventory

**Migrations (6):** `0001_init`, `0002_auth`, `0003_commerce_gaps`,
`0004_reserve_untracked_stock`, `0005_payment_attempts`,
`0006_expiry_and_oversell`. Detail in [data-commerce.md](audit/data-commerce.md).

**Server modules (17):** `addresses`, `auth`, `cart`, `catalogue`, `checkout`,
`dlocal/{client,payments,signature}`, `health`, `order-access`, `order-number`,
`order-view`, `orders`, `payments`, `pricing`, `private-media`, `session`,
`storefront`.

**Lib modules (16):** `action-state`, `browse`, `checkout-state`, `config`,
`dates`, `db`, `media`, `money`, `order-grants`, `order-number`, `order-state`,
`pricing`, `stock`, `taxonomy`, `validation`, `verification`.

**Server actions (3):** `_actions/{cart,checkout,payment}.ts`.

**Tests (16 files):** 11 unit (`auth`, `dlocal-payments`, `dlocal-signature`,
`money`, `order-number`, `order-state`, `pricing`, `stock`, `tokens`,
`validation`, `verification`), 4 integration (`cart`, `order-number`, `orders`,
`payments`), 1 e2e (`checkout.spec.ts`).

`src/lib/config.ts` (408 lines) centralises **all** environment access through
`process.env[name]` helpers rather than scattering literals — which is why a
naive grep for `process.env.X` finds only six names. Good design; it also means
a single place to audit.

---

## 6. Defect register

Severity is by effect on a real shopper, not by effort.

### P0 — the business does not function

**P0-1 · `/kitchen-design` does not exist.**
Nine call sites link to it, including the homepage hero button, the centre of
five mobile tabs, and the recovery link on the 404 page itself — so a lost
visitor's way out is another dead end. Fitted kitchens deliberately carry no
shelf price: `p/[slug]/page.tsx:256-266` replaces the price with a `QuoteBox` whose single
button is "Request a design" — and it 404s. **There is no way to buy or even
enquire about the flagship product.** The homepage already describes the
intended flow precisely ("Answer eight short questions about your space, your
style and your budget", `page.tsx:129-131`), so the copy was written ahead of
the build.

**P0-2 · dLocal is unconfigured.**
`POST /api/webhooks/dlocal` → 503 "dLocal is not configured on this server".
The integration is built and tested; it has no account attached. No payment can
complete. Owner blocker.

**P0-3 · No product photography exists.**
Zero images for 30+ products. The 16 JPEGs in `/root/unique/screenshots/` are
Android screenshots of a reference checkout flow, kept as design study — not
products. *(I initially misread these as product photography and corrected it;
the correction is what turned this into a P0.)* Owner blocker.

**P0-4 · No auth route exists.**
`/sign-in`, `/sign-up`, `/login`, `/account`, `/account/orders` all 404.
`SiteHeader.tsx:38` renders `href={user ? '/account' : '/sign-in'}` — **both
branches 404**, and since nobody can ever sign in, the signed-out branch fires
100% of the time on every page. The precise shape of the gap — **the app can read a session but can never create
one:**

| Primitive | Call sites in `src/app/` |
|---|---|
| `startSession`, `endSession`, `issueSessionToken`, `verifyPassword`, `hashPassword`, `checkPasswordStrength`, `needsRehash`, `requireUser`, `revokeAllSessions` | **0** |
| `currentUser()`, `cartOwner()` | **4** — `checkout/page.tsx:33`, `_actions/checkout.ts:92`, `_actions/cart.ts:35`, `cart/page.tsx:26` |

So `checkout/page.tsx:33` is **dormant, not dead**: `currentUser()` is genuinely
called on every checkout render and returns `null` only because nothing ever
issues a session. The moment a sign-in route calls `startSession`, that branch
lights up and a returning customer gets their saved address priced on first
paint.

`requireStaff`/`requireAdmin` also have zero call sites, but that is expected
rather than defective — the admin surface is owned by a parallel workstream
(see P1-5).

*Correction:* an earlier draft of this audit said the auth backend is never
called at all. That was too strong, and a peer session working on payments
caught it. The session **readers** are wired; only the session **issuers** are
unreachable. The distinction matters, because it means sign-in is a smaller job
than it looked — the consuming code already exists and is correct.

**P0-5 · No order-lookup path.**
`/track`, `/orders`, `/account/orders` all 404, both advertised in the footer on
every page. Guest access is cookie-only: `order-access.ts:41-48` grants rights
via a signed `uk_orders` cookie with `ORDER_GRANT_TTL_SECONDS = 30 days`
(`order-grants.ts:29`). Since guest checkout is the *only* checkout, **every**
customer is a guest. Clear cookies, switch phone to laptop, or wait 31 days and
the order is unreachable — and fitted kitchens are measured, built and installed
over timelines that routinely exceed 30 days. A customer who has paid, clicking
"Track an order" and landing on a 404, is the worst trust moment in the product.

### P1 — materially damaging

**P1-1 ·** Two of five mobile tabs 404, including the centre tab. On a market
that is overwhelmingly mobile, 40% of the primary navigation is dead.
*(Fixed by P0-1 and P0-4.)*

**P1-2 ·** `/contact` 404s from every page footer. The `mailto:` and `tel:`
links beside it *do* work (`SiteFooter.tsx:75-80`), so the information exists —
the link labelled "Contact us" is simply broken.

**P1-3 ·** No returns, delivery, privacy or terms pages.
`SiteFooter.tsx:9-16` documents this as deliberate — invented policy is worse
than none — and I agree with the reasoning. But the effect stands: a customer
about to enter card details cannot find a refund policy. Payment processors
also commonly require published refund and privacy policies for live merchant
onboarding, so this may block go-live on its own. Owner input, not a writing
task.

**P1-4 ·** No `robots.txt`, `sitemap.xml` or favicon — root cause was the absent
`public/` directory. With 30+ products and 19 categories and no sitemap, organic
discovery, the cheapest acquisition channel available to a new Nigerian
storefront, is left to blind crawling.

**P1-5 ·** No admin area despite `STAFF`/`ADMIN` roles, `sessionTtlMs('STAFF')`,
and `order-access.ts:45` granting staff visibility. `src/server/orders.ts` is
~20 KB of order-management logic with no UI reaching it. Nobody at Unique
Kitchen can see an order or mark it dispatched, so from the shopper's side every
order sits at its initial state forever.

**P1-6 ·** No `loading.tsx` on any route. Every navigation on a slow connection
is a dead tap followed by a wait with no feedback.

**P1-7 ·** No self-hosted font and no `next/font` usage anywhere.
*(Assets now staged in `public/fonts/`; wiring is Phase 1.)*

### P2 — worth fixing

**P2-1 ·** The 404 page's own recovery button ("Design a kitchen",
`not-found.tsx:23`) leads to another 404. The other button and all category
links work, so nobody is trapped — but a visitor who has already hit a dead link
is offered two exits and one fails.

**P2-2 ·** No `/search` route; search works only as `/shop?q=`. The design is
defensible and works without JavaScript — results land in the full
filter/sort/paginate UI. Only a bookmarked `/search` 404s.

**P2-3 ·** No `/styleguide`, so visual drift between components is easy to
introduce and hard to notice.

**P2-4 ·** `SiteFooter.tsx:15` cites `docs/LAUNCH-CHECKLIST.md`, which does not
exist — so the deliberate decision to omit legal pages has no mechanism behind
it and quietly becomes permanent.

---

## 7. What already works well

Recorded because brief §2.3 says protect what works, and because a rewrite would
destroy it.

- 19 categories and 30+ products all resolve 200
- Search returns correct counts (`?q=kitchen` → 5 of 24; `?q=mattress` → 2)
- **Three distinct** no-results recovery states, each tailored to its context
- `/checkout` → `/cart` 307 guard when the cart is empty
- Order pages return an **identical** 404 for unknown orders and for other
  people's — deliberate anti-enumeration (`order-access.ts:11-14`)
- A genuinely well-written 404 page
- Nonce-based CSP in middleware, not a static header — because it needs a
  per-request nonce
- Full security header set: HSTS `max-age=63072000; includeSubDomains; preload`,
  `X-Frame-Options: DENY`, `X-Content-Type-Options`, Referrer-Policy,
  Permissions-Policy, `poweredByHeader: false`
- Design tokens in `src/styles/tokens.css`; automatic dark mode
- Skip link in the root layout; `lang="en-NG"`; `viewportFit: 'cover'`
- Order identity established *before* payment; order numbers via atomic daily
  sequence upsert, never `COUNT(*)`
- Payment state server-authoritative — the browser redirect is never proof
- `SetupNotice` surfaces unconfigured services instead of failing silently

---

## 8. Baseline measurements

| Measurement | Status |
|---|---|
| Route probes | **Done** — see §3 |
| Screenshots, 5 viewports | **Blocked** — Chromium OOM-crashed at 436 MB free / load 26 while audit agents ran. Script written (`scripts/shots.mjs`); rerun once the box is idle |
| Lighthouse | Pending — needs a production build |
| axe | Pending |
| E2E (`checkout.spec.ts`) | Pending |
| Production build + bundle secret scan | Pending — `next build` would clobber the running dev server's `.next` |

These are sequenced deliberately: the build-dependent measurements run together
once the dev server is stopped, so the dev and production `.next` outputs never
collide. Recorded as outstanding rather than estimated — brief §2.7 forbids
claiming a number I have not measured.

---

## 9. Content honesty

Brief §2.9 is a hard constraint: no fake urgency, stock, reviews, ratings,
testimonials or invented policies; strike-through prices must be real previous
prices. I checked this directly rather than trusting a grep for obvious words.

### The good news

There are **no** fabricated reviews, no star ratings, no testimonials, no
countdown timers, no "only 3 left", no "X people are viewing", and no invented
trust badges anywhere in the codebase. The footer explicitly declines to invent
policy (`SiteFooter.tsx:9-16`). That is a better starting position than most
storefronts.

Worth stating precisely, because the schema makes it possible: the database has
a full `reviews` table, a `review_media` table, and `rating_avg` / `rating_count`
columns on `products`. The machinery for fake social proof is built and wired.
**Verified empty:** 0 rows in `reviews`, 0 products with a non-zero `rating_avg`,
0 with a non-zero `rating_count`. Nothing is being faked -- but this is a
standing temptation for a future contributor seeding demo data, and it should be
called out in the seed the way the delivery constants now are.

The two mechanisms that *could* lie are both backed by real database columns- `Price.tsx:21` renders a strike-through **only** when
  `compareAtKobo > kobo`, and `catalogue.ts:166-168` computes the percentage
  from those two real values. The mechanism is honest.
- `is_bestseller` and `is_featured` are real columns
  (`0001_init.sql:80`) read through `catalogue.ts`.

### Three real defects

**H-1 · P1 — "What Nigerian homes are buying most" is currently false.**

`page.tsx:141-142` labels the Bestsellers rail with that line. But
`is_bestseller` is a hand-set `boolean NOT NULL DEFAULT false`
(`0001_init.sql:80`) — it is **not** computed from order data. And because
dLocal is unconfigured (P0-2), **no payment has ever completed**, so nobody has
bought anything at all. The copy asserts aggregate national purchasing evidence
that cannot exist.

**Measured against the live database**, so the claim is quantified rather than
asserted:

```
is_bestseller true                  8     <- the rail's source
is_featured true                   12
is_new_arrival true                 5
orders total                       71
orders paid_at not null             0     <- nothing has ever been paid for
payments rows                       0
```

71 orders exist and not one has been paid. The rail therefore presents 8
hand-set flags as national purchasing evidence, on a shop with zero completed
sales.

**The three flags are not equally dishonest, and the fix differs for each:**

- `is_featured` -- an *editorial* claim. A merchant may feature whatever they
  like, and "Chosen by our showroom team" says exactly that. **Honest, leave it.**
- `is_bestseller` -- a *factual* claim about what other customers bought. With
  0 sales it is false. **This is the defect.**
- `is_new_arrival` -- a *factual* claim about recency, but defensible: at launch
  all stock genuinely is new. Time-bounded and self-correcting.

The neighbouring rails get this right:*Fix (mine, no owner input needed):* change the copy to describe merchant
curation. Later, when orders exist, compute the flag from them and the original
line becomes true and can return.

**H-2 · P1 — live strike-through prices are invented seed values.**

`scripts/seed-catalogue.ts` sets `compareAtNaira` on six products —
lines 176, 198, 290, 494, 578, 743. These are demonstration numbers. The
homepage is rendering one of them to real visitors right now: Quartz Worktop at
**₦148,000, was ₦172,000, −14%**, which matches seed line 176 exactly.

The mechanism is sound; the *data* is fictional. A shop that has never sold
anything cannot have reduced a price from ₦172,000. Every one of these is a
discount claim a Nigerian consumer-protection regulator would treat as a
representation about a genuine former price.

*Fix:* **RESOLVED** together with H-3 -- see the verification block below.
All 6 `compare_at_kobo` values are now null. The column, `discountPercent()` and
the strike-through UI remain in place for when the owner runs a real promotion.

**H-3 · P0 — the entire catalogue carries invented delivery, returns and
warranty promises.**

This is the most serious honesty finding, and the one with legal weight.

`scripts/seed-catalogue.ts:55-63` defines four policy constants, applied across
the whole catalogue:

| Constant | Text | Products |
|---|---|---|
| `FLAT_PACK_DELIVERY` | "Delivered flat-packed across Nigeria. Lagos and Abuja within 2-4 working days; other states 4-8." | 31 |
| `ASSEMBLED_DELIVERY` | "Delivered assembled and placed in the room of your choice. Lagos 1-2 working days; other states 3-8." | 13 |
| `STANDARD_RETURNS` | "Unused and in original packaging: 7 days. Made-to-measure and cut-to-length items are not returnable." | 31 |
| `APPLIANCE_RETURNS` | "Faulty on arrival: replaced within 7 days. Manufacturer warranty applies thereafter." | 10 |

**Correction — the four shared constants were not the whole story.** My original
count above tracked only the named constants. A full field-level count found
inline per-product strings as well, so the real scope was worse:

| Field | Products carrying a claim | of |
|---|---|---|
| `shippingInfo` | **54** | 54 |
| `returnInfo` | **54** | 54 |
| `warranty` spec | 8 | 54 |
| `compareAtNaira` | 6 | 54 |

**Every single product** carried a delivery promise and a returns window --
not the 44 and 31 the constants suggested. 122 claim lines in total.

Every one of these is demonstration data. They render on live product pages as
binding commercial commitments — verified on screen: the 5-Burner Gas Cooker
page shows **"Warranty — 2 years"** in its specifications, above **Delivery** and
**Returns** accordions.

A delivery-time commitment, a 7-day returns window and a 10-year compressor
warranty are representations a customer can hold the business to, and that a
Nigerian consumer-protection regulator would treat as such. Nobody at Unique
Kitchen has agreed to any of them.

**The irony is worth stating plainly**, because it shows this was an oversight
rather than a choice: `SiteFooter.tsx:9-16` explicitly declines to publish
returns and delivery *pages* on the principle that invented policy is worse than
none — while every product page carries invented policy for every product. The
principle is right; it simply was not applied to the seed data.

*Fix:* **RESOLVED.** Fixed by session `unique-54` in the seed source and
re-seeded to the database; the interface fields, the `compare_at_kobo` column,
`discountPercent()` and the `Price` strike-through branch were all deliberately
kept, on the correct distinction that the *machinery* is sound code and only the
*data* was invented. A comment now stands in place of the four constants
explaining why they are empty, so the next contributor does not helpfully
reinstate a "2-4 working days" window.

**Independently verified by me against the live database**, not taken on trust:

```
products total                     54
with shipping_info                  0
with return_info                    0
with compare_at_kobo                0
specifications say warranty         0
```

The product page guards on `product.shippingInfo` / `product.returnInfo`, so the
accordions now simply do not render. Quartz Worktop shows ₦148,000 flat, with no
"was ₦172,000, -14%".

This also closes **H-2**, by the same change and the same verification.

### One to watch

`is_new_arrival` is also a hand-set flag, labelled "The most recent additions
across every department". That is mild — a merchant flagging genuinely new stock
is reasonable and self-correcting — but it would be more honest, and less work,
to sort by `published_at`, which the schema already has.

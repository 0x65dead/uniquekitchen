# Unique — native Android app: implementation plan

**Status:** Phases 0–4 implemented, Phase 5 partial · written 2026-10-13 ·
updated 2026-10-14 · see `docs/native-android/RESULTS.md` for what was actually
run and what was not.

This document is the plan as written before the code. It has deliberately
**not** been rewritten to match the result — the decisions it records are the
reason the code looks the way it does. Where the implementation departed from
it, `RESULTS.md` says so and why.

The brief is to replace the Capacitor/WebView shell with a native Kotlin +
Jetpack Compose app that reaches Temu's *perceived* quality — speed, skeletons,
sheets, gestures, deep product pages, a complete checkout — while keeping Unique
Kitchen's calm, premium brand and none of Temu's dark patterns.

This document is the map from the existing Next.js server logic to the native
modules, and the order the work happens in. It is written before the code so the
boundaries are decided once.

---

## 1. What already exists, and what that implies

The audit in `docs/ANDROID.md` chose a WebView for a defensible reason: **every
price, stock figure and total is decided by a server action posted to a page
URL**, not by an HTTP API. `src/app/_actions` holds fifteen of them. A native
client cannot post to a React server action, so the native app needs an HTTP
surface in front of the same server functions.

That surface is **not** a second implementation of the shop. The business logic
lives in `src/server/*` as plain typed async functions — `getCart`, `addToCart`,
`summariseCart`, `createOrder`, `startPayment`, `searchProducts`. The server
actions are thin wrappers that read a `FormData` and call them. The mobile API
is a second set of equally thin wrappers that read JSON and call *the same
functions*. No pricing, stock, promotion, delivery or state-machine rule is
re-expressed anywhere — in TypeScript or in Kotlin.

```
                     ┌─────────────────────────────┐
  web browser ─────► │  src/app/_actions/*.ts      │ ─┐
                     │  (FormData → server fns)    │  │
                     └─────────────────────────────┘  │   ┌──────────────────┐
                                                      ├──►│  src/server/*.ts │──► Postgres
                     ┌─────────────────────────────┐  │   │  SINGLE SOURCE   │
  native app ──────► │  src/app/api/mobile/v1/*    │ ─┘   │  OF COMMERCE     │
                     │  (JSON → server fns)        │      └──────────────────┘
                     └─────────────────────────────┘
```

**Session handling is reused verbatim.** Sessions are `HttpOnly` cookies
(`uk_session`), guest carts are a cookie (`uk_cart`), and guest order access is
a signed cookie (`uk_orders`). The native app holds those in an app-private
`CookieJar` instead of a WebView cookie store. Nothing new is invented: no
bearer tokens, no second session table, no new way to be signed in. The existing
Google PKCE handoff (`/api/auth/mobile/{google,return,claim}`) keeps working —
the app spends the handoff token with its own HTTP client and keeps the
`Set-Cookie` that comes back.

### Design spec

`src/styles/tokens.css` is the design source of truth, per the rules of
engagement. Note for the record: the brief names `#12352A` forest, `#F4EFE6`
cream and `#F26A1B` orange; the shipped tokens are forest `#16362c`, chalk
`#faf7f2`, and the warm accents are **brass `#b08240`** and **clay `#b8492b`**
rather than an orange. The tokens win, and they carry documented WCAG
measurements the brief's values do not. The one thing I am *not* carrying over
is `--uk-brass` as a text colour: the file marks it decorative-only at 3.1:1 and
supplies `--uk-brass-ink` for text. The Compose theme encodes that distinction
in the type names so a call site cannot get it wrong.

Fonts: `public/fonts/*.woff2` are variable WOFF2, which Android cannot load.
They are converted to TTF (fontTools) at `:core:designsystem/src/main/res/font/`.

---

## 2. Module map

Modules are exactly those the brief names, plus `:core:model`, `:core:data` and
`:core:testing`, which are the seams that keep the named ones from depending on
each other.

| Module | Holds | Mirrors on the server |
|---|---|---|
| `:core:common` | money (kobo arithmetic, ₦ formatting), dates, `Result`/`UkError`, dispatchers, pluralisation | `src/lib/money.ts`, `src/lib/dates.ts` |
| `:core:model` | `Product`, `ProductDetail`, `Variant`, `CartView`, `CartLine`, `Order`, `PaymentState`, `FulfilmentState`, `DeliveryZone`, `CheckoutSummary` | `src/server/catalogue.ts`, `cart.ts`, `order-view.ts`, `src/lib/order-state.ts` |
| `:core:network` | Retrofit/OkHttp client, DTOs + mappers, persistent `CookieJar`, auth/retry/backoff interceptors, `ApiResult` | `src/app/api/mobile/v1/*` contract |
| `:core:database` | Room cache for browse (products, categories, rails) — **catalogue only** | — (nothing authoritative is cached) |
| `:core:designsystem` | tokens → Compose theme (light + dark), type scale, `UkButton`, `UkPrice`, `UkCard`, skeletons, sheets, `UkTopBar`, state scaffolds, motion specs | `src/styles/tokens.css` |
| `:core:data` | repositories: catalogue, cart, checkout, orders, account, delivery; cache policy | — |
| `:feature:home` | launch, home rails, department tiles, category chips | `src/app/page.tsx` |
| `:feature:shop` | search, suggestions, PLP, filter/sort bottom sheet, restorable query state | `src/app/shop`, `src/app/c/[slug]` |
| `:feature:product` | PDP, gallery + zoom, variant sheet, delivery quote, reviews, related, notify-me | `src/app/p/[slug]` |
| `:feature:cart` | cart, quantity edit, unavailable section, totals | `src/app/cart` |
| `:feature:checkout` | address book, review, dLocal handoff (Custom Tab), awaiting-payment, payment return | `src/app/checkout`, `src/app/orders/[n]/pay` |
| `:feature:orders` | order list, order detail, timeline, receipt/QR/PDF, tracking | `src/app/account/orders`, `src/app/orders/[n]` |
| `:feature:account` | sign in/up, session, addresses, wishlist, notifications opt-in | `src/app/account`, `src/app/signin` |
| `:feature:design` | fitted-kitchen questionnaire (8 steps) | `src/app/kitchen-design` |
| `:app` | `MainActivity`, navigation graph, deep links, FCM, splash | — |

Dependency rule: `feature:*` → `core:data` → `core:network`/`core:database` →
`core:model` → `core:common`. `core:designsystem` depends only on
`core:common`. No feature depends on another feature; shared navigation targets
are declared in `:app`.

---

## 3. The mobile API contract

Base: `/api/mobile/v1`. JSON in, JSON out. Money is always **integer kobo**,
never a float and never a formatted string. Errors are
`{"error":{"code","message"}}` with a real HTTP status. Catalogue reads carry a
short `Cache-Control`; anything touching a cart, an order or a session is
`private, no-store`. Every handler validates with the **existing** zod schemas
from `src/lib/validation.ts`.

| Method | Path | Server function |
|---|---|---|
| GET | `/config` | `publicConfig`, `commerceConfig`, capability flags |
| GET | `/home` | `listCategories`, `listCurated`, `listNewestByDepartment`, `freeDeliveryThresholdKobo` |
| GET | `/categories` | `listCategories` |
| GET | `/products` | `searchProducts` + `catalogueFacets` (`searchSchema`) |
| GET | `/products/{slug}` | `getProductBySlug`, `productReviews`, `relatedProducts` |
| GET | `/products/{slug}/delivery?state=` | `resolveProductDelivery` |
| GET | `/search/suggestions?q=` | `searchSuggestions` |
| GET | `/recommendations` | `listRecommendedProducts` |
| GET | `/cart` | `getCart`, `freeDeliveryThresholdKobo` |
| POST | `/cart/items` | `addToCart` |
| PATCH | `/cart/items/{itemId}` | `updateCartItem` |
| DELETE | `/cart/items/{itemId}` | `removeCartItem` |
| GET | `/delivery/zones` | `listDeliveryZones` |
| POST | `/checkout/quote` | `checkoutContext` → `summariseCart` |
| POST | `/orders` | `createOrder` + `grantOrderAccess` |
| GET | `/orders` | `customerOrders` |
| GET | `/orders/{orderNumber}` | `findOrder` + `canViewOrder` + `trackingProgress` + `latestPayment` |
| POST | `/orders/{orderNumber}/payment` | `startPayment` + `paymentRedirectTarget` |
| GET | `/orders/{orderNumber}/payment` | `refreshPaymentStatusFromProvider` |
| POST | `/auth/sign-in` · `/auth/sign-up` · `/auth/sign-out` | `signIn`, `registerCustomer`, `endSession` |
| GET | `/me` | `currentUser` |
| GET·POST | `/addresses` | `listAddresses`, `saveAddress` |
| GET·POST·DELETE | `/wishlist` | wishlist queries |
| POST | `/reviews` | `createProductReview` |
| POST | `/kitchen/enquiry` | `createKitchenRequest` |

Three rules the contract enforces, because they are the ones a client could
otherwise break:

1. **No price, total or state is ever accepted as input.** `POST /orders` sends
   contact details, an address, a promo code and an idempotency key. Nothing
   else. `createOrder` re-derives every figure.
2. **`POST /cart/items` can refuse**, and the refusal is the server's wording.
   The badge and the toast are driven by the *response*, never by the tap. There
   is no optimistic increment.
3. **The payment return never marks an order paid.** `GET
   /orders/{n}/payment` reports what the provider and the webhook have
   confirmed; until then the app says "verifying".

---

## 4. Anti-dark-pattern rules, stated as code rules

The server supplies `isBestseller`, `isNewArrival`, `soldCount` and
`dealEndsAt`. The app's rules:

- `soldCount` is **not rendered**. It is a real number, but "2.3k sold" on a
  storefront with six products is pressure dressed as information.
- `dealEndsAt` renders as a plain date ("Offer ends 19 Oct"), never a ticking
  countdown.
- `isBestseller`/`isNewArrival` render only as a quiet label where the admin set
  the flag, with no invented ranking language.
- Real scarcity is stated plainly and only from `availableQuantity` (`"2 left"`),
  never styled as an alarm.
- `compareAtKobo` renders a strike-through only when it is genuinely higher.

---

## 5. Delivery order

| Phase | Ships | Gate |
|---|---|---|
| **0** Foundation | mobile API v1, Gradle modules, Hilt, theme from tokens, network + cookie session, edge-to-edge/safe areas, splash | unit tests green; API verified with curl against the dev database |
| **1** Browse | home, categories, PLP, search, filter sheet, skeleton system, Room browse cache | Roborazzi goldens: home/PLP light+dark at 320dp/390dp |
| **2** Product | PDP, gallery+zoom, variant sheet, sticky CTA, stock rules | sold-out tests: UI disabled **and** API refuses |
| **3** Commerce | cart, checkout, dLocal Custom Tab, awaiting-payment, return-as-verifying | cart-math tests; payment-state tests |
| **4** Account | auth, orders, timeline, receipt/QR/PDF, FCM, deep links, design service | deep-link unit tests carried over from `DeepLinksTest` |
| **5** Hardening | a11y, offline, baseline profile, R8, size/cold-start budget, retire Capacitor | full loop; `RESULTS.md` |

## 6. Verification, and what this environment cannot do

Runs here: `./gradlew testDebugUnitTest` (JVM unit), `lint`, `assembleDebug`
and `assembleRelease` with R8, and APK inspection.

**Corrected 2026-10-14.** Three things this paragraph originally claimed run
here do not, and `RESULTS.md` §4 records them as not-run:

- **`detekt`** is declared in `gradle/libs.versions.toml` and applied in no
  build script, so the task does not exist.
- **Roborazzi screenshot tests** have their test artifacts in the catalogue but
  the Gradle plugin is not applied, so there is no record task and no goldens.
- **Live API verification** needs a dev server and a seeded Postgres; neither
  was available.

`./gradlew test` is also the wrong task on this machine — it builds the release
unit-test variant too and reliably kills the daemon. See `BUILDING.md` §2.

**Cannot run here, and will be reported as not-run rather than as passing:**
`connectedDebugAndroidTest` and Maestro flows (no emulator, no device, no
`maestro` binary in the image), Accessibility Scanner (device-only), and real
cold-start timing. The Maestro flows are written and committed so they run in
CI; a11y is covered by Compose semantics assertions and contrast arithmetic
tests instead of the Scanner, and the gap is recorded in `RESULTS.md`.

Also recorded for honesty: the seeded database has **6 published products, 0
variants, 0 delivery zones, 1 review**. So the "delivery not configured" and
"no approved reviews yet" states are the *default* paths here, which is useful —
they are the states most apps get wrong — but variant and zone behaviour is
verified against unit tests and fixtures, not against seeded rows.

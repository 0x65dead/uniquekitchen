# Temu vs Unique Kitchen — competitive UX audit
**Date:** 2026-10-12  
**Branch:** ux/temu-competitive-audit-20261012  
**Repository baseline:** main at ce63aea634faf0c8576b78f12693db2643ae81f5  
**Inputs:** user-supplied Android recordings (Temu 189.9 s; Unique Kitchen 103.4 s), current GitHub source and repository docs.

## 1. Executive verdict

The recordings show a difference in shopping-flow maturity more than a simple difference in visual polish. Temu repeatedly keeps product discovery, variant selection, purchase feedback and the next action close together. Unique Kitchen has a more restrained, distinctive brand, persistent five-tab navigation, category browsing, product details, filters and account/order views. Some journeys look less continuous: product detail is a long vertical document, filters are accessed through a compact disclosure, and account/order surfaces contain many information blocks.

**The opportunity is to preserve Unique Kitchen's premium restraint while making the next action clearer and reducing effort between browse → inspect → choose → add → review cart.** Do not copy Temu's discount density or promotional pressure.

The repository is materially more mature than the video alone might suggest. It contains Next.js App Router, React, TypeScript, CSS Modules and design tokens, a PostgreSQL commerce layer, server actions, dLocal payment code, image delivery logic, reusable navigation, PWA configuration and a Capacitor Android shell. A wholesale rewrite is not justified by these recordings.

### First priorities
1. Verify the recorded build and deployed build are the same commit.
2. Make product availability and primary purchase actions unambiguous.
3. Refine mobile browse density, filter access and product-detail purchase controls with actual-device tests.
4. Add video-inspired interaction tests and fresh mobile performance/accessibility measurements.
5. Treat old audit docs as historical unless rerun against current main.

## 2. Method and evidence limits

- Both videos were inspected as full recordings using sampled frames at five-second intervals. Timestamps below are approximate positions, not frame-accurate event markers.
- Temu recording: Android app/search surface, promotional overlay, product search/results, product detail/variants, add-to-cart feedback, cart, category browsing, order history/detail, checkout payment method, processing and awaiting-payment screens.
- Unique Kitchen recording: Android launcher/splash, storefront, department/category browsing, product detail, filters, account/order history, order detail/receipt/tracking, account menu and an empty department state.
- A screen not shown is not proof the feature does not exist.
- Touch-target dimensions, latency, frame rate, bundle size, LCP/INP/CLS, API timing and payment correctness were not measured from video.
- The Unique Kitchen recording appears dark; the source supports automatic light/dark themes, so this may be the device's preferred color scheme.
- The video represents the deployed behavior at capture time, not proof the same commit is deployed now.
- The live Vercel URL could not be fetched from this execution environment. No browser runtime, local build, Lighthouse, axe, or payment test was executed in this pass.

## 3. Video evidence report

### Video A — Temu (about 3:10)

| Approx. time | What is visible | UX observation | Transferable lesson |
|---|---|---|---|
| 00:00–00:10 | Android search/keyboard, app entry and promotional/gift overlay | Promotion is attention-dominant and interrupts the original intent. | Unique Kitchen should prioritize search and shopping intent over popups. |
| 00:10–00:20 | Loading/transition into product content and product detail | Product content becomes the focal point after loading. | Reserve image space and use intentional loading states; measure actual wait separately. |
| 00:20–00:30 | Recommendations, search for “men glasses”, dense result cards and price/action badges | Dense cards support scanning but can be noisy. | Keep card hierarchy consistent; do not copy every badge. |
| 00:30–00:45 | Headphone/earbud detail, image gallery, variants and purchase controls | Gallery, variant selection, price and purchase action remain in one task context. | Keep variants adjacent to the purchase control and make selected state obvious. |
| 00:45–00:55 | Add-to-cart confirmation/modal and cart | Immediate feedback and a clear next step follow the action. | Confirm only after server success; offer View cart and Continue shopping. |
| 00:55–01:00 | Cart contents and order review | Cart is a distinct checkpoint. | Make item editing and totals easy to find. |
| 01:00–01:35 | Category/department browsing, filter/sort and long lists | Broad discovery is information-dense; some sampled states show placeholders/loading. | Keep category breadth, but provide recovery when no products exist. |
| 01:35–01:50 | Order history/detail, refunded/delivered examples | Order state and next action are task-oriented. | Separate payment state from fulfilment state. |
| 01:50–02:00 | Product discovery/checkout and payment method selection | Payment choices are a dedicated decision before submission. | Use accessible single-select rows and consistently show amount due. |
| 02:00–03:05 | Processing modal and bank-transfer/awaiting-payment instructions with change/retry options | Pending payment is distinct from success and recovery is available. | Explain next steps in plain language and never treat a redirect as proof of payment. |

### Video B — Unique Kitchen (about 1:43)

| Approx. time | What is visible | UX observation | Priority / recommendation |
|---|---|---|---|
| 00:00–00:10 | Android launcher/search, app splash, storefront header | Startup and splash are distinct; first storefront view is dark and brand-led on this device. | P2: measure first-content time on a real mid-range Android; splash duration alone is not a performance metric. |
| 00:10–00:20 | Header/search, category chips, “Shop the home. Simply.”, trust/promotional panels | Several horizontal layers compete for the first viewport. | P1: reduce competing top layers on small screens; keep search and discovery immediately available. |
| 00:20–00:25 | Department content then Wall Quranic frame product detail | Title, price, stock state and purchase control are visible. Sampled frames appear to show “Out of stock” alongside “Add to cart”; enabled/disabled state is not confirmable from the contact sheet. | P0/P1 validation: test the exact stock state; unavailable items must not be addable and the disabled state must be unmistakable. |
| 00:25–00:35 | Return to home and “Shop everything” product grid | Restrained styling; text/action density is lower than Temu. That can fit premium positioning but may slow scanning. | P1: prioritize image, title, price and truthful availability; don't add unsupported claims. |
| 00:35–00:45 | Filter/sort disclosure, category listing and return to product detail | Filters are compact but require opening a disclosure; the flow looks more document-like than overlay-driven. | P1: usability-test a filter bottom sheet against the existing disclosure; preserve URL-based filters and back-button behavior. |
| 00:45–00:55 | Product detail/gallery and return to grid | Purchase controls exist; information is arranged vertically. Sticky actions can help but may overlap the tab bar. | P1: test CTA, safe-area and keyboard behavior at 320–430 px widths. |
| 00:55–01:10 | Account dashboard, recent orders, order details/receipt/progress | Useful order information is present but dense on a phone. | P1: prioritize order number, payment state, fulfilment progress, total, delivery address and next action. |
| 01:10–01:25 | Account menu overlay and account/order content | Menu is a distinct layer; dismissal/focus/scroll-lock behavior needs runtime verification. | P2: test system back/Escape, focus return, screen-reader labels and background scroll. |
| 01:25–01:35 | Department empty state, “being stocked” and request-design action | There is a route forward, but an empty department may surprise shoppers. | P1: explain no products are currently listed and offer adjacent departments or a supported request/notify action. |
| 01:35–01:43 | Return to home/product discovery | Persistent navigation makes browsing reachable again. | P2: verify scroll restoration and preserve search/filter context on back navigation. |

## 4. UX/UI comparison matrix

Rating scale: 5 excellent in the observed flow; 4 strong; 3 adequate/mixed; 2 significant friction; 1 poor/broken in the observed flow; N/O not observable. These are qualitative video ratings, not lab scores. Gap means the observed experience, not intrinsic brand quality.

| Dimension | Temu | Unique Kitchen | Gap / impact | Priority | Recommended solution | Complexity |
|---|---:|---:|---|---|---|---|
| First impression | 4 | 3 | UK has strong brand character but stacked top layers compete | P1 | Simplify mobile top viewport | M |
| Visual hierarchy | 4 | 3 | Primary action can be clearer | P1 | One obvious primary action per screen | M |
| Navigation | 4 | 4 | UK tabs are persistent and labeled | P2 | Test context and scroll restoration | M |
| Home screen | 4 | 3 | UK top stack consumes vertical space | P1 | Compact mobile lead and promo layers | M |
| Bottom navigation | 4 | 4 | Five clear UK tabs; active contrast needs theme testing | P2 | Verify contrast, safe area and targets | S |
| Search | 4 | 3 | Temu search/results are prominent; UK suggestions not shown | P1 | Test search suggestions, recent and empty states | M |
| Category discovery | 4 | 3 | UK has departments but an empty category appears | P1 | Offer useful adjacent category recovery | M |
| Product cards | 4 | 3 | Temu surfaces more signals at a glance | P1 | Standardize image, title, price and availability | M |
| Product detail | 4 | 3 | UK uses a long vertical detail flow | P1 | Clarify availability and sticky purchase controls | M |
| Cart interactions | 4 | N/O | UK cart not clearly demonstrated | P1 | Test quantity, remove, totals and badge sync | M |
| Checkout | 4 | N/O | UK checkout not shown | P0 | E2E checkout and payment-state verification | L |
| Touch feedback | 4 | 3 | Source has interaction styling; perceived feedback needs tests | P2 | Pending state plus confirmed-result toast | M |
| Transitions | 4 | 2 | UK feels more page-based in the recording | P2 | Lightweight transitions that preserve context | M |
| Animation restraint | 3 | 4 | UK restraint fits premium positioning | P2 | Purposeful motion and reduced-motion support | S |
| Loading states | 3 | 3 | Both show placeholders/loading; duration unknown | P1 | Verify skeleton duration, retry and reserved space | M |
| Error recovery | 4 | N/O | UK failure recovery not shown | P1 | Test offline, failed add/payment and retry | M |
| Sticky controls | 4 | 3 | UK source includes sticky purchase controls; overlap untested | P1 | Verify CTA vs tab bar/safe area/keyboard | M |
| Typography | 3 | 3 | Temu is denser; UK display type is premium but space-consuming | P2 | Readable body type, display type for headings | S |
| Color system | 3 | 4 | UK brand is distinctive; dark mode changes the feel | P2 | Preserve tokens and check both themes | S |
| Spacing | 3 | 3 | UK has stacked top regions | P1 | Tune by task, not by Temu density | M |
| Product photography | 4 | 3 | UK imagery looks inconsistent in scale/crop in recording | P1 | Consistent aspect ratio, crop and resolution | M/L |
| Responsiveness | 4 | 3 | Only one Android viewport shown for each | P1 | Test 320–430 px, tablet and desktop | M |
| Accessibility | N/O | N/O | Video cannot establish semantics/contrast | P1 | Run axe/WCAG against current build and themes | M |
| Performance | 4* | N/O | Perceived response only; no timings | P1 | Lighthouse, field metrics and device profiling | L |
| Trust | 3 | 4 | UK payment/delivery/returns assurances are visible | P1 | Keep promises and state accurate | M |
| Localization | 3 | 4 | UK shows naira and Nigerian order/address context | P1 | Validate phone/state/zone/cost flows | M |
| Overall coherence | 4 | 3 | UK brand is coherent but some journeys feel page-based | P1 | Smooth browse → product → cart loop | L |

*Temu's performance rating means “appears responsive in this recording”, not measured speed. N/O is not observable.

## 5. Why Temu feels app-like

1. **Task continuity:** cards lead to details with variants and purchase actions; successful add-to-cart has feedback and a next step.
2. **Action visibility:** primary actions are prominent and close to the decision they serve.
3. **Information density:** image, price, options and action cues are compact. Density helps only when readable and truthful.
4. **Distinct states:** loading, adding, cart and payment-pending states look different; pending is not presented as success.
5. **Persistent navigation:** major sections remain reachable without returning home.
6. **Contextual layers:** overlays keep a user in the current task, though overuse can be intrusive.
7. **Perceived speed:** immediate feedback and skeletons can make waits feel shorter, but only instrumentation establishes actual latency.

These are observations, not proof of Temu's internal implementation.

### Motion specification
- Press feedback: 100–160 ms, subtle scale/color change, no layout movement.
- Toast: 160–220 ms, polite announcement, optional “View cart”.
- Bottom sheet: 180–240 ms, backdrop and focus containment; support system back/Escape.
- Route transition: optional 120–180 ms opacity/short translate; never block navigation.
- Shared product-image transition: only after navigation/state tests are reliable; not P0.
- Respect prefers-reduced-motion. Never animate price or payment state in a misleading way.

## 6. Technology-stack investigation

### Unique Kitchen — confirmed from current source

| Layer | Evidence | Conclusion |
|---|---|---|
| Language | .ts/.tsx files, TypeScript dependency and typecheck script | TypeScript is the main application language. |
| UI library | React and react-dom dependencies | React 19 range in manifest. |
| Web framework | Next dependency, src/app, next.config.ts | Next.js App Router. Current package.json specifies Next.js ^16.3.8; verify exact installed version from lockfile/build, not old docs. |
| Styling | CSS Modules, global CSS, src/styles/tokens.css | CSS Modules and custom-property design tokens; no Tailwind dependency in current package.json. |
| Database | pg, src/lib/db.ts and server catalogue/actions | PostgreSQL via Node pg. |
| Validation | zod | Schema validation. |
| Tests | Vitest and Playwright | Unit/integration and browser E2E tooling configured; this alone does not prove tests pass now. |
| Media | src/lib/media.ts and IPFS/Pinata references | Gateway-driven image delivery and responsive srcSet widths. |
| Payments | payment actions, dLocal webhook route and docs | dLocal payment/reconciliation code exists; source does not prove credentials or live success. |
| PWA | public/manifest.webmanifest and service-worker registration | PWA-related capabilities exist; install/offline behavior needs runtime verification. |
| Android | capacitor.config.ts, android project and Java sources | Capacitor WebView storefront shell with native Android Java integrations; not a fully native duplicate commerce UI. |
| Backend | Next server actions/route handlers and PostgreSQL | Server-rendered storefront with server-side commerce logic. |

**Documentation mismatch:** docs/ui-overhaul/AUDIT.md is dated 2026-09-24 and describes missing sign-in/order routes, absent media and unavailable dLocal credentials. The current tree contains sign-in/account/order routes, media logic and dLocal flows, and the current README documents them. Treat that audit as historical. The 2026-10-09 production audit itself says CI findings must be rerun against the exact current commit.

README identifies pnpm-lock.yaml as authoritative; an older audit noted a package-lock.json also exists with a different dependency range. Confirm lockfile consistency before release; do not mix package managers.

### Temu — what public evidence can reasonably establish

- The recording alone cannot identify the source language.
- A 2026 reverse-engineering teardown of Temu Android 4.39.0 and iOS 4.71.0 describes a split Android APK with Java-layer code and Temu-authored native libraries, and a native iOS Mach-O binary. This is version-specific independent analysis, not an official source disclosure: https://canitrustthat.com/teardowns/reverse-engineering-temu-app/
- An independent NTC analysis describes Temu loading .lego UI/component files containing JavaScript or JavaScript-like source, processed through an Android class referencing React. This is evidence of a JS/React-based component runtime in the analyzed app, not proof the entire app is React Native: https://en.ntc.swiss/hubfs/temu-security-analysis-ntc-en.pdf
- Reasonable conclusion: Temu uses a multi-layer architecture involving native platform code, native libraries and dynamic UI/component technology. Exact current language proportions and all internal frameworks are **not publicly confirmed** by the video.
- Temu backend language, database, service topology and rendering split are **not established** here. Website technology detectors do not establish the mobile app stack.

Terminology: a language is TypeScript/Java/Swift; a framework is Next.js/React/Capacitor; a styling system is CSS Modules/tokens; a runtime is browser/WebView/native runtime; architecture describes how client, server, navigation, state and data interact.

## 7. Source-level audit

### Confirmed from current source
- Home page composes category chips, marketplace banner, trust strip, deals, department grid and product sections (src/app/page.tsx).
- Shared shell includes promo bar, site header, route progress, scroll-aware header, toast provider and mobile tab bar (src/app/layout.tsx).
- Five mobile tabs are Home, Shop, Design, Cart and Account; current route is exposed via aria-current; tapping the current tab scrolls to top (src/components/TapBarNav.tsx).
- Product page includes gallery, price, availability, add-to-cart, wishlist, assurances, WhatsApp contact, descriptions/specifications and related products (src/app/p/[slug]/page.tsx).
- Add-to-cart uses a server action and pending “Adding…” state; toast follows action result. Code intentionally avoids optimistic cart-count updates due to earlier tests reportedly showing false confirmations/lost adds on poor networks (src/components/AddToCartForm.tsx).
- Product images use responsive srcSet widths, aspect-ratio wrappers and an honest placeholder if media is unavailable (src/components/ProductImage.tsx).
- Mobile product detail uses a fixed purchase row above the tab bar and reserves page-bottom space (src/app/p/[slug]/page.module.css). Overlap and keyboard behavior need device tests.
- Search/filter is URL-based; mobile filter is a native details/summary disclosure (src/app/shop/page.tsx).
- Design tokens include light/dark palettes, typography, spacing, radii, shadows and z-index layers (src/styles/tokens.css).
- Capacitor config loads a hosted storefront origin in Android WebView; docs/ANDROID.md explains the native shell and payment/OAuth handoff.

### Visual risks from video, not yet confirmed as code defects
- The top mobile viewport has multiple stacked layers before product content.
- Filter interaction is less contextual than a bottom sheet.
- Account/order views contain many blocks and may require substantial scrolling.
- A sampled product frame appears to pair “Out of stock” with “Add to cart”. The source form disables submit when inStock is false; test the exact deployed state and button contrast instead of assuming the source is broken.

### Not tested in this pass
Live Vercel availability/deployed commit; console/hydration errors; current lint/typecheck/test/build results; current CI status; environment variables or Vercel logs; image timing/LCP/INP/CLS/bundle/FPS; real dLocal round-trip; screen-reader/focus/keyboard behavior; malicious-code or secret scanning. No clean bill of health is asserted.

## 8. Target experience specification

### Mobile home
- Compact header with brand mark, search and cart; avoid repeated competing search affordances.
- One concise trust/delivery message at a time.
- Horizontally scrollable categories or compact department grid with readable labels and practical 44×44 px targets.
- At most one editorial hero in the first viewport, followed by curated collections and products.
- Keep search, images and labels usable on 320–360 px screens.
- Never invent best-seller, trending, savings or review claims.

### Product cards and details
- Consistent image ratio/crop and no layout shift.
- Card: title (up to two lines), current price, relevant availability, verified review summary only if real.
- Quick add only if in stock and no required variant is unresolved; otherwise open detail.
- Product detail order: gallery, title, price/stock, variants, quantity/purchase, delivery/returns, specifications and related items.
- Sticky mobile CTA above the tab bar/safe area; adequate bottom padding.
- Explain disabled CTA reason; keep stock/pricing server-authoritative.
- Delivery quote/state info accurate before payment commitment.

### Cart, checkout and account
- Inline quantity edit/remove; subtotal, discounts, delivery and total are separate and server-consistent.
- Delivery fee reflects selected Nigerian state/zone.
- Preserve 24-hour pending-payment stock hold where applicable and explain expiry/next action.
- Return pages say checking/awaiting confirmation until server verification; redirect alone never proves payment.
- Order cards prioritize reference, date, total, payment state, fulfilment state and next action. Keep payment and fulfilment separate.
- Empty states explain the situation and offer a supported next action.

### Design tokens
Keep the existing token architecture; don't introduce a second component system. Requested brand colors are forest green #12352A, warm cream #F4EFE6 and orange #F26A1B with the arch/house mark. Current tokens differ slightly (forest #16362c, chalk #faf7f2, brass/clay accents). Any palette alignment must preserve measured contrast in both themes; orange is unsuitable for small text on cream without contrast checks. Test dark foreground on orange CTA before use.

Token families: brand/semantic/theme colors; existing 4px-based spacing; existing Figtree body and Fraunces display; motion 100–160 ms press and 160–240 ms sheet/toast; shared Header, SearchSheet, TapBarNav, ProductCard, ProductGallery, Price, Availability, AddToCartForm, Sheet, Toast, EmptyState and Skeleton. Test mobile 320–430 px, tablet 768–1024 px and desktop 1024 px+, including keyboard, safe area, zoom, focus and reduced motion.

## 9. Prioritized backlog

| ID | Priority | Task | Acceptance criteria | Complexity | Verification |
|---|---|---|---|---|---|
| UX-01 | P0 | Verify stock/CTA and quick-add | Sold-out items cannot be added through UI or server action; required variants block add; state is unmistakable | S–M | Unit + Playwright, including server action |
| UX-02 | P0 | Verify deployed revision and payment return | Record deployed commit; return never marks paid without webhook/reconciliation; order/amount/currency match | M–L | Deployment metadata + dLocal sandbox E2E |
| UX-03 | P1 | Simplify first mobile viewport | Search and primary discovery action visible at 320/360/390 px | M | Playwright screenshots and human review |
| UX-04 | P1 | Card hierarchy/availability | Consistent image, title, price and truthful stock; no unsupported claims | M | Component tests + visual snapshots |
| UX-05 | P1 | Evaluate mobile filter sheet | Filter count/state, apply/reset, focus handling, URL reflects filters, back works | M–L | Playwright + keyboard/axe |
| UX-06 | P1 | Harden sticky product CTA | No overlap with nav, safe area, keyboard or content | M | Real device + viewport tests |
| UX-07 | P1 | Order/payment status hierarchy | Payment and fulfilment separate; reference, total and next action clear | M | Pending/failed/confirmed/refunded/delivered E2E |
| UX-08 | P1 | Fresh baseline | Exact commit, environment, LCP/INP/CLS, bundle and axe results recorded | M | Production build, Lighthouse/axe, RUM if enough traffic |
| UX-09 | P2 | Preserve browse context | Back navigation restores search/filter/scroll when safe | M–L | Playwright route/scroll tests |
| UX-10 | P2 | Motion/feedback consistency | Reduced motion respected; toast reports server-confirmed result only | S–M | Unit/E2E and reduced-motion tests |
| UX-11 | P2 | Refine order/account scanning | Order summary and next action visually prioritized | M | Task-based usability test |
| UX-12 | P3 | Add native-only features only when justified | Push/share/deep links are useful; commerce logic remains server-authoritative | L | Android tests and release build |

Complexity: S small localized change; M several components/tests; L cross-flow, data, deployment or native work. Benefits are expected, not experimentally proven; no conversion uplift is promised.

## 10. Web-first or native?

**Recommendation: improve the existing Next.js storefront first and retain the Capacitor Android shell.** The architecture notes say pricing, stock reservation, promotions, delivery zones and sessions are server-authoritative. React Native would require a deliberate API/client architecture and duplicate UI work before it could improve the current experience.

- Mobile-first web: immediate and benefits browser plus Android shell.
- PWA: installability and selected static/offline-shell behavior; dynamic commerce cannot work fully offline.
- Capacitor: already present and supports deep links/share/push/native handoffs while retaining web commerce.
- React Native: reconsider only if measured WebView limitations materially harm core tasks and the team is ready to maintain a proper API client.
- Fully native Android/iOS: highest maintenance and not justified by the current evidence.

## 11. Verification plan

Run against a production build and record exact commit:
1. pnpm typecheck
2. pnpm lint
3. pnpm test
4. pnpm test:integration with disposable PostgreSQL/test credentials
5. pnpm build
6. pnpm test:e2e or the documented E2E command
7. Playwright screenshots at 320×720, 360×800, 390×844, 430×932, 768×1024 and 1280×800, in light and dark themes
8. axe/WCAG scan on home, shop, category, product, cart, checkout, account and payment-return states
9. Lighthouse against production build; record LCP/INP/CLS, bundle, network and image behavior. Lab is not field data.
10. Real-device tests on mid-range Android, slow network, keyboard open, reduced motion and system back.
11. dLocal sandbox: payment start, redirect/return, pending state, webhook/reconciliation, amount/currency/order match, failure and retry. Never use redirect as proof of payment.

Core Web Vitals reference targets: LCP ≤ 2.5 s, INP ≤ 200 ms and CLS ≤ 0.1 at the 75th percentile for field data. Do not report these as achieved without measurements.

## 12. Final competitive assessment

Unique Kitchen can realistically outperform Temu for its target customers in calm premium presentation, Nigerian delivery/payment clarity, fitted-kitchen discovery, trustworthy product details and human support. Temu has advantages in marketplace scale, catalogue breadth, recommendation data and experimentation infrastructure. Unique Kitchen should compete through confidence and clarity, not urgency-heavy imitation.

Measure search → product → add → cart → checkout completion/time, add-to-cart success, checkout error/retry rate, payment-confirmation correctness, accessibility and field performance. Compare before/after on the same device/network and use controlled experiments when traffic allows.

**Status:** videos inspected; current repository architecture and relevant source inspected; this audit is documented. The PR removes the redundant homepage department-chip rail because the shared header already exposes department links and the homepage retains its department grid. It also changes the disabled product purchase button label to “Out of stock”, so the control itself communicates unavailability instead of still reading “Add to cart”. These are focused UX fixes, not a full redesign. No local build, live-browser test, payment test or deployment verification was performed.

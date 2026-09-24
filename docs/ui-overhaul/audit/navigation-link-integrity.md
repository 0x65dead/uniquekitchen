# Audit — navigation and link integrity (runtime re-verification of P0-1 / P0-4)

Run on 2026-09-24 against a dev server on an isolated `distDir`, crawling every
internal `href` reachable from the homepage, `/shop`, `/cart`, a category page
and a product page. 58 internal links discovered, 52 resolve, **6 return 404**.

**This is not a new finding.** Phase 0 already caught it by reading the routes:
`AUDIT.md` §3 "Routes that are linked but do not exist" lists the same six, and
the defect register carries them as **P0-1** (`/kitchen-design`) and **P0-4**
(no auth route). I wrote the first draft of this file claiming the dimension was
missing from my audit; that was wrong, and the audit was in fact more complete
than the crawl — it cites 8 call sites for `/kitchen-design` where my crawl
found 4, because the crawl seeded only five pages and never reached
`page.tsx:132`, `p/[slug]/page.tsx:264`, `not-found.tsx:23` or
`shop/page.tsx:152`.

What this pass adds is worth keeping, so the file stays:

1. **Runtime confirmation.** Phase 0 inferred the 404s from the absence of route
   directories. These were served and probed over HTTP — the failure is real at
   runtime, not just structurally implied.
2. **A ninth call site**, which neither the audit nor the crawl had (below).
3. **A missing guard**, since nothing in 316 passing tests catches a dead tab.

## Correction to `AUDIT.md`: nine call sites, not eight

A full-tree grep for the string (not just `href="…"` forms) finds one more than
the audit's table:

```
app/c/[slug]/page.tsx:181:   actionHref="/kitchen-design"
```

It is the `EmptyState` action on an empty category page — so a shopper who
filters a category down to nothing is offered the dead route as their way out.
`shop/page.tsx:152` is the same pattern and *is* in the audit's table; this one
was missed because it is indented differently and carries no `href=` prefix.
The corrected total is **9**.

## NAV-1 · P0 — six dead links, including the hero CTA and 2 of 5 nav tabs

| Dead URL | Linked from | What the customer was doing |
|---|---|---|
| `/kitchen-design` | `app/page.tsx:56` | **tapping the brass hero CTA "Design your kitchen"** |
| | `app/page.tsx:132` | tapping the second homepage CTA |
| | `components/TapBarNav.tsx:12` | tapping "Design" in the bottom bar |
| | `components/SiteHeader.tsx:133` | tapping the header strip accent |
| | `components/SiteFooter.tsx:59` | "Design your kitchen" in the footer |
| | `app/p/[slug]/page.tsx:264` | the "Request a design" button on a fitted kitchen |
| | `app/shop/page.tsx:152` | the empty-shop escape hatch |
| | `app/c/[slug]/page.tsx:181` | the empty-category escape hatch |
| | `app/not-found.tsx:23` | **the recovery link on the 404 page itself** |
| `/account` | `components/TapBarNav.tsx:14` | tapping "Account" in the bottom bar |
| | `components/SiteHeader.tsx:38` | tapping the header person icon, signed in |
| `/sign-in` | `components/SiteHeader.tsx:38` | tapping the header person icon, signed out |
| `/account/orders` | `components/SiteFooter.tsx:65` | "Your orders" |
| `/track` | `components/SiteFooter.tsx:56` | "Track an order" |
| `/contact` | `components/SiteFooter.tsx:62` | "Contact us" |

Routes that do exist: `/`, `/shop`, `/c/[slug]`, `/p/[slug]`, `/cart`,
`/checkout`, `/orders/[orderNumber]`, `/orders/[orderNumber]/pay`,
`/orders/[orderNumber]/pay/return`, `/verify/[orderNumber]`.

### Why this is P0 and not a tidy-up

The brief's mission is that a first-time visitor can *"discover, trust and buy —
or design a made-to-measure kitchen and request a quote"*. Right now the
made-to-measure half of that sentence is a 404 reached from nine different
places, one of which is the largest button above the fold on the homepage.

Four compounding details:

1. **The header account icon 404s on both branches.** `SiteHeader.tsx:38` is
   `href={user ? '/account' : '/sign-in'}` and neither target exists, so the
   affordance is dead whether or not the visitor has an account.
2. **Two of five bottom-nav tabs are dead** — 40% of the primary mobile
   navigation. The tab even renders its active state correctly on the way to
   the 404, which makes it read as a broken site rather than a missing feature.
3. **The 404 page links to a 404.** `not-found.tsx:23` offers
   `/kitchen-design` as recovery, so a lost visitor's way out is another dead
   end. This is the one call site that turns a single mistake into a loop.
4. **It is silent.** Next.js serves its own 404; nothing is logged, no test
   covers it, and the links look ordinary in review. This is the same class of
   invisibility as the contrast bugs: real, user-facing, and passing every gate.

### What it is not

Not a regression from my work — these links predate this branch, and `git log`
shows no commit of mine touching any of the four affected component files
(my branch changed only their `.module.css`). Not a data problem either: the
route directories simply do not exist under `src/app`.

### Fix direction, in priority order

`/kitchen-design` is Phase 4 in the brief's plan, and building the full Design
Studio now would be out of order. But a P0 404 on the flagship CTA should not
wait for Phase 4. The scoped Phase 1 fix is an honest interim page per operating
rule 6: explain the made-to-measure service truthfully, show what is measured
and installed, and capture a quote request — with no invented prices, lead times
or testimonials. Phase 4 then upgrades that page into the Studio rather than
replacing a 404.

1. `/kitchen-design` — interim service page plus quote capture. **P0.**
2. `/sign-in` and `/account` — the session layer already exists
   (`SESSION_SECRET`, cookie auth, order grants), so these are pages over
   working machinery, not new machinery.
3. `/track` — should be straightforward over the existing order-lookup and
   receipt-token work.
4. `/contact` — **partly owner-blocked.** Needs the real WhatsApp number and
   any phone/email the owner wants published; see `NEEDS-FROM-OWNER.md`. An
   interim page must not invent contact details.
5. `/account/orders` — folds into item 2.

Until each page lands, the honest alternative to a 404 is to not render the link.

### Guard to add with the fix

A link-integrity test belongs in the suite: enumerate every internal `href` in
the rendered tree and assert each resolves to a route that exists. Nothing in
316 passing tests catches a dead nav tab today, which is how nine call sites to
one missing page shipped — and why a static route-reading audit undercounted
them by one. A test that walks the source is the thing that would have found
`c/[slug]/page.tsx:181`.

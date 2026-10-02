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

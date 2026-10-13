# Test report — mobile layout bleed

**Branch:** `fix/mobile-responsive-overflow` · **Date:** 2026-10-13
Root causes and reasoning: [`FINDINGS.md`](./FINDINGS.md)

Everything below was run against a **production build** (`next build` into
`.next-responsive`, served by `next start -p 3200`) unless a line says
otherwise. Dev-mode layout is not what customers get, and the whole point of
this change is what they see.

---

## What was checked, and how

| Check | Scope | Command |
|---|---|---|
| Horizontal overflow | 22 routes × 7 widths × 2 themes = 308 combinations | `node scripts/responsive/audit.mjs --base http://localhost:3200 --label after --shots` |
| Overflow, as a CI gate | the same 22 routes × 7 widths × 2 themes | `npx playwright test --project=responsive` |
| Touch targets, axe, 200% text | 5 flows × 2 phone widths | `node scripts/responsive/a11y.mjs --base http://localhost:3200 --widths 320,390` |
| Cause attribution | per route, per width, optionally at 200% text | `node scripts/responsive/locate.mjs --path /p/… --width 320 --fontScale 200` |
| Types | whole project | `npx tsc --noEmit` |
| Lint | `src`, `tests`, `scripts` | `npx eslint src tests scripts` |
| Unit tests | whole project | `npx vitest run` |
| Production build | whole project | `NEXT_DIST_DIR=.next-responsive npx next build` |

Widths: **320, 360, 390, 430** (measured under mobile emulation — viewport meta
applied, overlay scrollbars) and **768, 1024, 1280** (measured as a desktop
browser, classic scrollbars). Both colour schemes at every width.

The three measurement corrections that had to be made before any of these
numbers could be trusted are recorded in `FINDINGS.md` and in the scripts
themselves. The short version: `window.innerWidth` is not the layout viewport,
phone widths must use mobile emulation, and a box outside a scrolling rail is
not an overflow. Each produced a confident wrong answer first.

---

## Results

### Horizontal overflow — PASS

RESULTS_OVERFLOW

### CI gate — PASS

RESULTS_PLAYWRIGHT

### Accessibility — PASS

RESULTS_A11Y

axe-core 4.13 at `wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa`.

### Project checks

| Check | Result |
|---|---|
| `tsc --noEmit` | **PASS** (0 errors) |
| `eslint src tests scripts` | **3 errors — all pre-existing**, see below |
| `vitest run` | **760 passed, 1 failed — the failure is pre-existing**, see below |
| `next build` | **PASS** |

---

## Pre-existing failures, untouched

Both are in the same file, neither is related to layout, and both were
confirmed by stashing this branch's changes and re-running:

- `tests/unit/payment-return-page.test.ts` — "rejects malformed and duplicated
  capabilities before reading payment state". Fails identically on a clean
  checkout.
- `src/app/orders/[orderNumber]/pay/return/page.tsx` — 3 ESLint errors,
  `react-hooks/error-boundaries` ("Avoid constructing JSX within try/catch") at
  lines 182, 194 and 197.

They are payment-return logic, outside this brief, and no test was weakened or
deleted to make this branch green.

The repository-wide `npx eslint .` reports thousands of problems because it
walks `.claude/worktrees/native-android/`, an untracked local git worktree
holding a second copy of the repository. Scoped to the project's own source the
count is the 3 above.

---

## Before and after

Per-cause measurements are in `FINDINGS.md`. The headline figures:

| Route | Width | Before | After |
|---|---|---|---|
| `/` (home) | 390 | document 430px in a 390px viewport (**+40**) | 390px (**0**) |
| `/` (home) | 320 | **+33** (measured on the live deployment) | 0 |
| `/p/material-lace-beautiful-colour` | 320 | document 752px in a 320px viewport (**+432**) | 0 |
| `/shop`, `/c/*` | 768 | **+70 to +85** | 0 |
| `/p/*` sold-out action bar | 320–430 | fixed bar 352px wide in a 320px viewport (**+32**) | within the viewport |
| `/` at 200% browser text | 390 | **+102** | 0 |
| `/` at 200% browser text | 320 | **+15** | 0 |
| Touch targets under 44px, home | 390 | **41** | **0** |

### Evidence files

| Path | What it is |
|---|---|
EVIDENCE_TABLE

`--shots` writes a full-page PNG per route/width/theme. The full set is 273
files and about 50MB, so it is not committed; `docs/responsive/screens/` holds
the curated subset below and the command above regenerates the rest.

SCREENS_TABLE

---

## What was NOT verified

Stated plainly, because an unverified claim of "fixed" is worse than a gap.

- **No real handset was used.** Everything here is Chromium with mobile
  emulation at a device scale factor of 1. Emulation applies the viewport meta
  tag and overlay scrollbars, which is what the measurements depend on, but it
  is not iOS Safari and it is not a physical device. Safari's `100dvh`
  behaviour, its address-bar transitions and its safe-area insets are
  unverified.
- **The live deployment could not be audited.** Vercel's Security Checkpoint
  answers some requests with HTTP 403 and its own page; readings that looked
  clean at 360/390/412px were measuring that page, not the application. Only a
  320px run got through, and it reproduced the product-page overflow at
  +432px — identical to the local figure. Everything else said about the live
  site rests on that one render and the fetched HTML.
- **These fixes are not deployed.** They are in the repository. The reported
  phone will keep showing the bleed until the branch is merged and deployed.
- **Checkout past the first step is not covered.** Every seeded product is out
  of stock, so no cart could be filled: `/cart` and `/checkout` were measured
  empty, and the cart-with-items and payment-return layouts are unmeasured.
- **`prefers-reduced-motion` and keyboard focus order were not re-checked.**
  axe covers focus visibility statically; no focus ring was clipped in the
  screenshots, but focus was not walked through every flow by hand.

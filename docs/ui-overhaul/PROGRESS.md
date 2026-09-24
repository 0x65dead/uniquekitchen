# Progress

Living log so the work survives a context reset. Updated at every milestone.
**Last updated:** 2026-09-24

**Branch:** `ui-overhaul` — **Baseline commit:** `01eda39`
**Dev server:** `npx next dev -p 3200` (started as a harness background task)

---

## Where things stand

| Phase | Status |
|---|---|
| 0 — Audit | **In progress** — safety net done, docs being written, 4 audits running |
| 1 — Trust and foundations | Not started |
| 2 — Discovery | Not started |
| 3 — Buying | Not started |
| 4 — Design Studio v1 | Not started |
| 5 — Speed and resilience | Not started |
| 6 — Battle test | Not started |

Nothing in `src/` has been modified yet. Phase 0 is read-only by design
(brief §2.1) and that rule has been held to.

---

## Done and verified

### Version control safety net
- Wrote `.gitignore` — the repo had **none**, so any `git add -A` would have
  committed `.env` and `.env.local`.
- Verified `.env`, `.env.local` and `..env.swp` are all IGNORED via
  `git check-ignore`.
- Verified `.env.example` contains only placeholders before allowing it to be
  tracked.
- `git init` → baseline commit `01eda39`, 171 files, none from `node_modules/`
  or `.next/` → branched to `ui-overhaul`.

### Ground truth established
The brief's §4 defect list and §3 "confirmed stack" both describe a different
system from the one in this repo — see [DECISIONS.md](DECISIONS.md) D1. The app
is a mature Next.js 15.5 / React 19 storefront that already has nonce-based CSP,
security headers, AVIF/WebP, design tokens, dark mode, a skip link,
anti-enumeration order access and considered empty states.

Counted and confirmed: 13 route files, 18 components, 16 `src/lib` modules,
17 `src/server` modules, 6 SQL migrations, 15 unit/integration test files,
1 Playwright e2e spec.

### Design foundations prepared (files staged, not yet installed)
- **Palette** — derived from the real logo, all 14 pairs WCAG 2.2 AA verified.
  D2.
- **Typography** — Fraunces + Figtree, subset, ≈64 KB total, with the naira
  (₦ = U+20A6, latin-ext) rule that prices always render in the sans. D3.
- **Logo** — 1.87 MB → **1.9 KB** header WebP, plus a full transparent icon,
  maskable and OG set, each visually checked. D4.

Staged in `/tmp/uk-fonts/files/` and `/tmp/uk-logo/` — **to be installed into
the repo in Phase 1.** (Risk: `/tmp` does not survive a reboot. If these are
gone, they are reproducible from `logo.png` and the font sources.)

---

## Running right now

Four read-only audit agents, each writing to `docs/ui-overhaul/audit/`:

| Agent | Output file |
|---|---|
| Data model and commerce | `audit/data-commerce.md` |
| Payments, auth and security | `audit/payments-auth-security.md` |
| Media and performance | `audit/media-performance.md` |
| Design system, a11y, content honesty | `audit/design-a11y-content.md` |

These write to disk specifically so a context reset cannot lose them again.

---

## Measured baseline — Phase 0 gate

Run 2026-09-24. These are the numbers Phase 1 onwards must not regress.

| Check | Command | Result |
|---|---|---|
| Types | `npx tsc --noEmit` | **exit 0**, clean |
| Lint | `npx eslint .` | **exit 0**, clean |
| Unit tests | `npx vitest run` | **244 / 244 pass**, 7.33 s |
| Integration tests | `npm run test:integration` | **67 / 67 pass**, 12.37 s |
| Production build | `npx next build` | **exit 0** |
| Bundle secret scan | `scripts/scan-bundles-for-secrets.mjs` | **PASS**, 0 problems |
| Screenshots | `scripts/shots.mjs` | 35 PNGs, 7 routes x 5 viewports |

**Bundle weight** (the figure that decides whether a mid-range Android on 4G
can use this site):

| | |
|---|---|
| First Load JS shared by all | **102 kB** |
| Heaviest route (`/checkout`) | 109 kB |
| Lightest route (`/_not-found`) | 102 kB |
| Middleware | 34.6 kB |

102 kB shared is a good starting point and is **not** where the performance
problem lives. Every route is within 7 kB of the shared baseline, so no single
page is carrying a heavy client dependency. The real weight will arrive with
product photography, which is exactly the thing that does not exist yet -- so
the image pipeline is where Phase 5 effort belongs, not JS.

**Two contrast failures** measured with `scripts/contrast-check.py`: A11Y-1
(`--uk-ink-subtle`, fails AA in both themes, 12+ call sites) and A11Y-2
(`--uk-forest` as a foreground, 2.75:1 in dark mode, including the active
tab-bar item). See [audit/design-a11y-content.md](audit/design-a11y-content.md).

### Deferred, not skipped

Three measurements the brief asks for are **not yet taken**, for one reason:
the box is out of memory. 54 MB free of 7.9 GB at worst, no swap, load 19 on 4
CPUs, and a kernel OOM kill at 13:09:52 took out a 2.3 GB `next-server`. Both
Phase 0 sub-agents were killed the same way after 50 minutes having written
nothing. The memory belongs to other projects sharing this machine, so waiting
is the only remedy.

- **Lighthouse** -- needs a running server plus headless Chrome.
- **axe** -- same.
- **Playwright E2E** under Slow 4G / 4x CPU throttling (brief §2.8) -- the
  screenshot pass alone was OOM-killed twice before it completed.

The production build above was run into an isolated `NEXT_DIST_DIR` and its
113 MB output deleted afterwards, because several sessions share this checkout
and a stray `.next` rewrite silently breaks another session's running server.

## Confirmed defects so far

**P0 — the three that stop the business working**
1. `/kitchen-design` does not exist. It is the homepage hero CTA, the centre
   mobile tab, and the *only* made-to-measure purchase path. All 404.
2. No sign-in, sign-up or account route exists. A complete auth backend sits in
   `src/server/auth.ts` and `session.ts` that **no page or handler ever calls**.
3. No order-lookup path. Both advertised recovery links 404, so a guest who
   loses their email cannot reach their order.
4. dLocal is unconfigured — `POST /api/webhooks/dlocal` → 503. **No payment can
   complete.**
5. No product photography exists anywhere. (Owner blocker — item 1.)

**P1**
6. Two of five bottom-tab targets 404; `/contact` 404s.
7. No legal pages; no `robots.txt`, `sitemap.xml`, or favicon (all confirmed 404).
8. No admin area despite STAFF/ADMIN roles in the schema.
9. No font is self-hosted and `next/font` is used nowhere.
10. `logo.png` is referenced by no application code at all.

**P2**
11. The 404 page's own recovery button leads to another 404.
12. No `/search` route (search does work via `/shop?q=`).

**Six hrefs 404 sitewide:** `/kitchen-design`, `/account`, `/sign-in`,
`/account/orders`, `/track`, `/contact`.

**What already works well:** 19 categories and 30+ products all 200; search via
`/shop?q=`; three distinct no-results recovery states; the `/checkout` →
`/cart` 307 guard; identical 404s for unknown and other people's orders
(deliberate anti-enumeration); a genuinely well-written 404 page.

---

## Still to do in Phase 0

- [ ] Collect the four audit fragments and review every claim against the code
- [ ] Write `AUDIT.md` (routes, components, data model, API map, defects)
- [ ] Baseline Lighthouse, axe and E2E numbers
- [ ] Baseline screenshots at 360×800, 390×844, 768×1024, 1280×800, 1440×900
- [ ] Prioritised backlog
- [ ] Commit the Phase 0 gate

**Deferred and why:** `next build` would clobber the running dev server's
`.next` directory, so the production build, bundle scan and Lighthouse run
happen together once the dev server is stopped.

---

## Known risks

| Risk | Mitigation |
|---|---|
| Context resets have already destroyed background work twice | Everything is written to disk as it is produced, not held in the transcript |
| 4-CPU box caps sub-agent concurrency at 2 | Keep fan-outs small; prefer direct work |
| Staged assets live in `/tmp` | Install them into the repo early in Phase 1 |
| Two owner blockers (photos, dLocal keys) gate real proof | Build designed fallbacks so neither blocks shipping |

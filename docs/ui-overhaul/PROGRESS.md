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

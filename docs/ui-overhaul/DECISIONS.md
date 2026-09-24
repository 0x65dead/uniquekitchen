# Decisions

Every choice made without asking the owner, with the reason and the rejected
alternative. Newest decisions are appended at the bottom.

Rule followed throughout (brief §2.6): decide, record the assumption, continue.
Only genuinely owner-only items go to [NEEDS-FROM-OWNER.md](NEEDS-FROM-OWNER.md).

---

## D1 — The stack of record is the code, not the brief

**Decision.** Treat the running codebase as ground truth wherever it contradicts
the brief's "confirmed stack", and build on what is actually there.

**The discrepancy.** Brief v2 states the stack is Supabase Postgres, Supabase
Auth with Google OAuth, and guesses Paystack or Flutterwave for payments. None
of that is what this repo runs:

| Brief v2 says | Repo actually uses | Evidence |
|---|---|---|
| Supabase Postgres | Raw `pg` (node-postgres) against `DATABASE_URL` | `package.json` deps: `pg ^8.13.1`, no `@supabase/*`; `src/lib/db.ts` |
| Supabase Auth + Google OAuth | Custom cookie session auth | `src/server/auth.ts`, `src/server/session.ts`; no OAuth library in `package.json` |
| Paystack or Flutterwave | **dLocal**, REDIRECT flow | `src/server/dlocal/{client,payments,signature}.ts`; `docs/ASSESSMENT.md` |

Supabase and Google variable names do appear in the environment but nothing in
`src/` reads them — they are leftovers.

**Why.** Migrating to Supabase would breach brief §2.3 ("preserve business logic,
data and API contracts") and §2.5 ("don't introduce a second database or auth
provider") to satisfy a premise that is simply factually wrong. The existing
dLocal integration is also demonstrably more considered than a greenfield
rewrite would be: signature verification, `payment_attempts`, and
server-authoritative status are already in place.

**Consequence for the owner.** Nothing to do. This is a correction to the brief,
not a change to the product.

**Rejected.** Migrating to Supabase — high risk, no user-visible benefit, and it
would throw away working payment code.

---

## D2 — Brand palette derived from the actual logo, then corrected for contrast

**Decision.** Adopt this palette. Every colour is sampled from or tuned against
`logo.png`; every pairing below is computed, not eyeballed.

```
forest     #0F3A22   forestDeep #072417   forestSoft #1C5235
brass      #8A5A1E   brassLight #B8924E   brassGlow  #D9B978
cream      #F7EFE1   creamCard  #FFFBF3   stone      #E4D8C2
ink        #1A1510   inkMuted   #5A4F42   inkSubtle  #6B6053
```

All 14 text/background pairs in use meet WCAG 2.2 AA (≥4.5:1 body, ≥3:1 large
text and UI components).

**The one real constraint.** Every brass tone *literally present in the logo*
fails as body text on cream — measured between 1.65:1 and 3.78:1, against a
4.5:1 requirement. `#8A5A1E` is the logo's brass darkened until it passes, at
5.16:1. This is a necessity, not a preference: the logo's own gold cannot be
used for text at body size and stay readable. It remains available for large
display type, rules and icons, where the 3:1 bar applies.

**Why.** Brief §2.9 and §8 demand real accessibility, and Nigerian daylight on a
mid-range phone screen is an unforgiving test. A palette that is merely
"on-brand" but unreadable outdoors fails the actual user.

**Rejected.** Using the logo's brass verbatim for text — fails AA, would have to
be walked back the first time anyone ran axe.

---

## D3 — Typography: Fraunces for display, Figtree for text — and prices always in the sans

**Decision.** Self-host two variable fonts, subset by unicode-range:

| File | Subset | Size |
|---|---|---|
| `fraunces-latin.woff2` | latin | 35 KB |
| `figtree-latin.woff2` | latin | 19 KB |
| `figtree-latin-ext.woff2` | latin-ext | 10 KB |
| **Total shipped** | | **≈64 KB** |

`fraunces-latin-ext.woff2` (32 KB) is built but **deliberately not shipped**.

**The naira constraint, which drives the whole decision.** ₦ is U+20A6. That
codepoint sits in the **latin-ext** subset, not latin. So any font used to
render a price must ship its latin-ext subset, or every price on the site falls
back to a system font mid-sentence — a visible, ugly, trust-damaging glitch on
the single most important string in a shop.

The resolution is a rule rather than a bigger download: **prices render in
Figtree (the sans), never in Fraunces (the serif).** Figtree therefore ships
latin-ext; Fraunces ships latin only and saves 32 KB. Numerals in a sans are
also easier to scan on a small screen, so this costs nothing in design terms.

**Why these two.** Fraunces is a variable serif with genuine warmth and an
optical-size axis — it carries a home/kitchen brand without looking like a bank.
Figtree is a clean, wide-aperture variable sans that stays legible at 14px on a
low-density Android panel. Both are open-licensed.

**Rejected.** Playfair Display (elegant but brittle at small sizes, and its
numerals are too fussy for prices); Inter (excellent but ubiquitous — it would
make the shop look like every SaaS dashboard); Google Fonts CDN delivery
(third-party connection on a slow 4G link, plus a privacy and CSP cost, for no
benefit over self-hosting).

**Correction recorded honestly.** My first pass reported that ₦ was absent from
every unicode-range. That was wrong — I had grepped for the literal string
`U+20A6` rather than checking the ranges it falls within. ₦ is covered by
`U+20A0-20AB` in latin-ext. The decision above reflects the corrected finding.

---

## D4 — Optimise the logo, never redraw it

**Decision.** Keep the arch mark exactly as drawn (brief §1 puts redrawing it out
of scope) and fix only its delivery.

Source `logo.png` is 1.87 MB, 1536×1024, RGB with **no alpha channel** — a flat
background baked in, which would show as a rectangle against any non-white
surface.

Produced: a flood-filled transparent master, trimmed to the mark, then
`mark-h40/h80/h120` in PNG and WebP, `icon-192`, `icon-512`,
`icon-maskable-512`, `apple-touch-icon`, `favicon-32`, `favicon-48`, a
forest-background variant for dark contexts, and `og-default.jpg`.

**Result:** the header now costs **1.9 KB** (WebP) instead of 1.87 MB — roughly a
1000× reduction on the one asset that appears on every single page. Each output
was opened and visually checked; the mark is intact, with no fringing from the
flood fill.

**Why.** On a 4G connection at 400 kbps, 1.87 MB is ~37 seconds before the logo
appears. That alone would sink the LCP target in the §9 scorecard.

**Rejected.** Shipping the PNG as-is behind `next/image` — the optimiser would
still have to fetch and process the full 1.87 MB on first request, and the
missing alpha channel would remain broken.

---

## D5 — Version control before anything else

**Decision.** Write `.gitignore` first, then `git init`, then commit the
untouched codebase as a baseline, then branch to `ui-overhaul`.

**Why this was urgent.** The repo had **no `.gitignore` at all**. A naive
`git init && git add -A` would have committed `.env` and `.env.local` — real
credentials — into history on the first commit, which is exactly the outcome
brief §2.4 and §8 exist to prevent.

Verified after writing it: `.env`, `.env.local` and a stray `..env.swp` are all
reported IGNORED by `git check-ignore`; 171 files staged, none from
`node_modules/` or `.next/`. `.env.example` is deliberately **un**-ignored and
was checked line by line — its only long values are the placeholders
`postgresql://uniquekitchen:password@localhost:5432/uniquekitchen` and
`Unique Kitchen <no-reply@uniquekitchen.ng>`. No credential is in the tree.

**Rejected.** Starting design work before version control — every later change
would have been unreviewable and unrevertible.

---

## D6 — Dependency policy

**Decision.** The existing stack is the default. A new dependency ships only
with its gzipped size and the rejected alternative recorded here, per brief §2.5.

No new runtime dependency has been added yet. Nothing in the plan so far
requires one: the fonts are self-hosted files, the palette is CSS, and the image
work was done by a build-time tool that does not ship to the browser.

Standing prohibitions from the brief: no second database, no second auth
provider, no second media store.

---

## D7 — Dark mode stays automatic, with no toggle

**Decision.** Keep dark mode driven entirely by `prefers-color-scheme`, as
`src/app/layout.tsx` already documents, and extend the token set to cover it
properly rather than adding a theme switcher.

**Why.** A toggle needs persisted state and a blocking inline script to avoid a
flash of the wrong theme on load — a render-blocking script on the critical path
of every page, which directly opposes the speed goal. The OS-level preference is
already the user's stated choice; honouring it silently is both faster and less
to get wrong.

**Rejected.** A three-way auto/light/dark toggle — real cost to the critical
path, and it solves a problem nobody reported.

---

## D8 — Sub-agents are used for audit breadth, and their output is verified

**Decision.** Use read-only sub-agents to audit independent dimensions in
parallel (brief §2.11), have each write its findings directly to
`docs/ui-overhaul/audit/`, and review every claim before it is promoted into
`AUDIT.md`.

**Why write to disk.** This session has already lost background work twice to
context resets. Findings on disk survive; findings in a chat transcript do not.

**Verification stance.** Sub-agent claims are treated as leads, not facts. Two
of my own earlier errors in this project — the ₦ unicode-range mistake in D3 and
misreading the reference screenshots as product photography — are the reason
this is written down: anything that reaches `AUDIT.md` carries file:line
evidence I have checked.

---

## D9 — Merchandising copy may not assert sales or ratings the data cannot support

**Decision.** Where a UI claim depends on data the database does not have, the
claim changes to what is actually true and the control that ranks by missing
data is withdrawn until the data exists.

**What the data says.** Measured read-only against the live database on
2026-09-24:

| Claim on the storefront | What the data holds |
|---|---|
| "Bestsellers — What Nigerian homes are buying most" | 71 orders, **0 paid**, **0 payment rows** — nothing has ever been bought |
| "Bestseller" badge on 8 products | `is_bestseller` is a flag the showroom sets by hand; no sales history behind it |
| "Top rated" sort option | 54 published products, **0 with any rating**; `reviews` is empty (0 rows, 0 approved, 0 verified) |

**What changed.**

- The homepage rail is now **"Showroom picks — The pieces our showroom team
  keeps coming back to."** That is an editorial claim the owner can stand
  behind, and it matches the neighbouring rail's existing "Chosen by our
  showroom team." The rail's link moves from `?sort=rating` to
  `?sort=relevance`, which really does surface flagged products
  (`is_featured DESC, is_bestseller DESC, published_at DESC`).
- The card badge reads **"Showroom pick"** rather than "Bestseller".
- **"Top rated" is not offered** while `ratedProducts === 0`. It returns on its
  own the moment one product has a review — nothing to remember later.

**Why withdraw the sort rather than relabel it.** With every `rating_avg` at
0.0, `ORDER BY rating_avg DESC, rating_count DESC, name ASC` is decided entirely
by the tie-break, so "Top rated" returned the catalogue in alphabetical order —
kettle, soundbar, battery, inverter. There is no honest label for a control that
ranks nothing, and a dead control costs a tap to discover. This follows the
precedent already in `sortOptionsFor`, which relabels `relevance` to "Featured"
on a plain listing because *"calling that 'Best match' would be a lie about what
the button does."*

**Cost.** One extra aggregate on a query `catalogueFacets` already runs —
`count(*) FILTER (WHERE p.rating_count > 0)` on the existing price scan, so no
additional round trip. The DB-failure fallback sets `ratedProducts: 0`, so an
outage withholds the control rather than resurrecting it.

**Rejected.** (a) Deleting the rail — it does real merchandising work and the
flag is legitimate owner curation; only the wording was false. (b) Deriving
bestsellers from paid orders now — correct long-term, but it would render an
empty rail today, and the machinery should arrive with the sales. (c) Leaving
"Top rated" in place as harmless — it is not harmful, but it is a control that
lies about what it does, which is the same defect D9 exists to stop.

**Guarded by** `tests/unit/content-honesty.test.ts`: the sort is asserted absent
at zero ratings and present at one, `sortOptionsFor` defaults to withholding it
when a caller passes no count, and a copy tripwire fails on the removed phrases.
Proven able to go red by restoring each of the three claims in turn.

**Owner action.** Real bestsellers and real ratings are both owner-unblockable
once trading starts; see `NEEDS-FROM-OWNER.md` items 10 and 11.

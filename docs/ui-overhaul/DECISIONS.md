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
was checked line by line — its only long value is the placeholder
`postgresql://uniquekitchen:password@localhost:5432/uniquekitchen`. No
credential is in the tree. (The `EMAIL_FROM` placeholder noted here originally
was later removed outright: see "Unconfigured contact details are omitted".)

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

---

## D10 — The kitchen enquiry answers four questions the table has no columns for, so they are written into the notes

**Decision.** `timeline`, `appliances`, `state` and `city` are collected from
the customer and stored in `kitchen_requests.notes` under a labelled preamble,
above whatever the customer typed themselves. No migration was added.

**The gap.** `kitchenEnquirySchema` in `src/lib/validation.ts` already accepted
all four. `kitchen_requests` (`db/migrations/0001_init.sql:502`) has columns
for none of them:

| Answer the form collects | Column |
|---|---|
| layout, style, material, dimensions, budget, contact, notes | yes |
| **timeline** ("How soon?") | none |
| **appliances** (8 checkboxes) | none |
| **state** / **city** | none |

**Why notes rather than a migration.** Three reasons, in order of weight.
Phase 4 replaces this data model wholesale when the Design Studio lands, so a
`0009` written now is a migration written twice. A concurrent session has
uncommitted `0007` and `0008` in the tree, and a third migration number chosen
blind is a collision. And the brief's rule 3 asks for a migration to carry a
rollback path and tests — real work to spend on columns due to be replaced.

**Why not simply drop them.** A customer who is asked how soon they need the
kitchen, and answers, has been told their answer matters. Discarding it is a
silent lie, and it fails in the worst way: nobody discovers the dishwasher was
never mentioned until the design is drawn. The preamble is what a showroom
person reads first:

```
Timeline: In the next one to three months
Appliances to allow for: Oven, Dishwasher, Microwave
Where: Yaba, Lagos

<the customer's own words, untouched, after a blank line>
```

**Cost.** The four answers are not queryable as columns until Phase 4. That is
acceptable while the volume is a showroom's worth of enquiries and the reader
is a person, not a report.

**Rejected.** (a) Dropping the four fields from the form — the schema already
asks for them and they are the questions that shape a quote. (b) Adding
migration `0009` — see above. (c) A JSONB `extras` column — same migration
cost, and a second place to look for the same information.

**Guarded by** `tests/unit/kitchen-enquiry.test.ts`: `composeNotes` is asserted
against exact expected output, including that it returns `null` rather than an
empty string when there is nothing to say, and that the customer's own words
pass through untouched.

---

## D11 — The enquiry ships without photo upload in v1

**Decision.** Step 7 of the wizard asks what appliances to allow for. It does
not ask for photos of the room, although `kitchenEnquirySchema` accepts
`mediaIds` and `kitchen_request_media` exists.

**Why.** Customer kitchen photos are private media. Brief §13 requires them
behind signed, authenticated access with size limits, MIME validation, quotas
and safe naming — all of which needs Pinata credentials this environment does
not have. The options were a disabled control, an upload that fails at the end
of an eight-question form, or no control. A dead control costs a tap to
discover and teaches the customer the form is broken.

**What the page says instead.** Nothing. There is no "photo upload coming
soon" — an absent feature needs no apology. The confirmation page tells the
customer the design team will call, which is when photos can be asked for over
a channel that already exists.

**Rejected.** (a) Public Pinata uploads to avoid the credential block —
directly against §13; a stranger's kitchen is not public media. (b) Storing
photos in Postgres as bytea — a second media store, against rule 5. (c) Email
attachments — no SMTP credentials either, and it moves private media into an
unsigned channel.

**Unblocks with** `NEEDS-FROM-OWNER.md` item 6 (Pinata credentials).

---

## D12 — Option lists live in the domain module; `validation.ts` imports them, never the reverse

**Decision.** `KITCHEN_LAYOUTS`, `KITCHEN_STYLES`, `KITCHEN_MATERIALS` and
`KITCHEN_TIMELINES` are defined in `src/lib/kitchen.ts`, and `validation.ts`
imports them — the same direction it already uses for `NIGERIAN_STATES` from
`taxonomy.ts`.

**What this cost before it was fixed.** The enquiry form is a client
component. It imports its labels from `kitchen.ts`, which imported the four
arrays from `validation.ts` — and `validation.ts` builds every schema in the
application at module scope, so the import was not tree-shakeable. Measured on
the production build:

| | Route JS | First Load JS | zod in the browser |
|---|---|---|---|
| Before | 18.7 kB | 121 kB | yes — 13 kB gzipped |
| After | **4.37 kB** | **106 kB** | no |

`/kitchen-design` was the only route in the entire application that shipped
zod, on the page the brief cares most about, to a customer on 4G. 106 kB is
the shared baseline every route pays, so the flagship page now costs nothing
beyond the framework.

**Why the arrays belong here anyway.** They are domain vocabulary, not
validation rules. The labels that must cover them exhaustively live in the same
file, which is what makes `Record<(typeof KITCHEN_X)[number], …>` fail `tsc`
when a value is added without copy for it.

**Rejected.** (a) Re-exporting the arrays from `validation.ts` for
compatibility — it leaves the tempting import path in place, and the next
client module to use it pays the 13 kB again. (b) A third `kitchen-options.ts`
module — more sprawl than the problem needs, and it puts the values one file
away from the labels that must stay exhaustive over them. (c) Accepting the
weight — 13 kB gzipped is roughly a second of the first-load budget on the
connection the brief names.

**Guarded by** `tests/unit/kitchen-enquiry.test.ts` → `client bundle weight`:
the client-reachable modules are asserted free of any `zod` or `validation`
import, and the arrays are asserted still to be exported from `kitchen.ts`.
Proven able to go red by restoring the import — which also reproduces the
`validation ↔ kitchen` cycle the new direction avoids.

---

## D13 — Lighthouse and axe run through `npx`, not as devDependencies

**Decision.** The measurement harness in `scripts/axe-scan.mjs` imports
`axe-core`, which is already present as a transitive dependency. Lighthouse is
invoked as `npx lighthouse@13.5.0`. Neither is added to `package.json`.

**Why.** Two reasons, and the second is the stronger one.

1. **They are not build inputs.** Nothing in `next build`, `tsc`, the test
   suites or CI depends on either tool. A devDependency that only a human runs
   by hand costs every future `pnpm install` — Lighthouse pulls in Chrome
   plumbing and is tens of megabytes — and buys nothing the `npx` form doesn't.
2. **This checkout is a shared working tree.** Several sessions have it open at
   once, and `package.json` plus `pnpm-lock.yaml` are the two files where a
   concurrent edit is most likely to produce a conflict or a surprise reinstall
   for somebody else mid-task. Adding a heavyweight dev tool to satisfy a
   one-off measurement is not worth spending that.

**Pinned, not floating.** `lighthouse@13.5.0`, exactly, because the scores in
`audit/baseline-lighthouse-axe.md` are only comparable against later runs if the
scoring curves match — Lighthouse changes its weightings between majors, and an
unpinned `npx lighthouse` would silently invalidate the baseline.

**`axe-core` is resolved by glob, deliberately.** pnpm's strict layout does not
hoist transitive dependencies, so `require.resolve('axe-core/axe.min.js')`
fails; the script globs `node_modules/.pnpm/axe-core@*/…` instead, which keeps
working when the version bumps. The reason is a comment in the script so it
isn't "tidied" back into a plain resolve.

**Rejected.** (a) `pnpm add -D lighthouse axe-core` — the cost above, for a tool
run by hand a few times a phase. (b) Vendoring the Chrome binary — Playwright's
is already on the box and `CHROME_PATH` points at it. (c) A CI performance
budget gate, which the brief's §8 bundle scan partly covers: **worth doing, but
not on these numbers.** TBT varies ±260 ms run-to-run on this machine, so a
threshold tight enough to catch a regression would fail constantly. Revisit when
there is a quieter runner; until then the byte-count assertions in the unit
tests are the regression guard, because bytes are deterministic and TBT is not.

---

## D14 — Contact details that are not configured are omitted, never defaulted

**Decision.** `SUPPORT_EMAIL` and `EMAIL_FROM` lose their fallback values. Unset,
the support address is `null` and every surface drops its contact line; a relay
configured without a `From` address counts as **not configured**, so the
notification queue holds instead of draining.

**What the code said.** `src/lib/config.ts` carried two invented addresses:

| Fallback | Where it reached |
|---|---|
| `support@uniquekitchen.ng` | site header, site footer, `/verify/[orderNumber]`, every transactional email (HTML and text), and the **PDF receipt** |
| `Unique Kitchen <no-reply@uniquekitchen.ng>` | the `From` header of every message the drain sent |

Both were documented as placeholders in `ENVIRONMENT.md` and
`LAUNCH-CHECKLIST.md`. Documentation does not stop a deploy: with `SMTP_HOST`
set and `EMAIL_FROM` left alone, `emailConfig().configured` was `true`, the
drain ran, and each row was marked `SENT` — for mail sent under a domain the
business does not own, which SPF and DKIM cause the receiving relay to reject
or file as spam. The queue reported delivery it had not achieved, which is the
one thing the whole queue-then-drain design exists to avoid.

The support address was the worse of the two. It went onto the receipt PDF — the
document a customer keeps and comes back to months later, and the only one here
that cannot be corrected after the fact. A customer who could not verify a
receipt was told to write to an inbox that does not exist.

**What changed.**

- `brandConfig().supportEmail` and `appConfig().supportEmail` are `string | null`.
- New `contactLine(brand, transform?)` in `src/lib/email.ts` joins the channels
  that are actually set and returns `null` when there are none, so the
  "Questions about this order?" sentence disappears rather than trailing off.
  Both email footers and the PDF receipt use it; the three JSX surfaces guard
  individually.
- `emailConfig()` gains `fromMissing`. `configured` now requires host **and**
  from, which makes `transporter()` return `null` — reusing the existing,
  already-tested not-configured path rather than adding a second one.
- `inspectConfig()` reports `EMAIL_FROM` as an **error** and a missing
  `SUPPORT_EMAIL` as a **warning**, so both show in the admin health panel.
- `.env.example` ships both keys blank, with a comment explaining why.

**Why `null` and not a thrown error.** The site must render without a support
address — this is presentation, not correctness, and the reasoning already
recorded for splitting `brandConfig()` from `appConfig()` applies unchanged: a
missing phone number has no business stopping a footer from rendering. Email is
different, because there the alternative to refusing is a false delivery
record.

**Tests.** Six behavioural cases plus two file-wide scans in
`tests/unit/content-honesty.test.ts`. The scans close the gap that let this
ship: the existing guard reads **copy positions in `.tsx`**, and an invented
address in a `.ts` config fallback is neither. They now walk every `.ts` and
`.tsx` file for email literals and unfinished-work markers, with a non-vacuity
case asserting `lib/config.ts` is in scope.

`placeholder` is deliberately **not** a marker — it is an HTML attribute on
every search and number field, and `ProductImage` renders an honest placeholder
for a product with no photograph, which is a real empty state.

**Rejected.** (a) Keeping the defaults and relying on the launch checklist —
that is what was already in place, and it is what shipped an unreachable
address onto a receipt. (b) Throwing when `SUPPORT_EMAIL` is unset — turns a
cosmetic omission into an outage on every route. (c) Defaulting `EMAIL_FROM` to
`no-reply@` at `APP_URL`'s host — still unverified for sending, so it fails the
same way while looking deliberate.

---

## D15 — Three techniques across four forms guard the same React 19 select trap, on purpose

**Decision.** `AddToCartForm`, `CheckoutForm`, `FulfilmentForm` and `PayForm`
each defend against React 19's post-action form reset differently, and they are
deliberately **not** harmonised into one shared hook or one shared pattern.

**The trap.** `<form action={fn}>` calls `form.reset()` when the action
resolves. A reset restores every control to its *attribute* default, not to
whatever React last rendered. For an `<input>` that is invisible: React rewrites
the `value` attribute from `defaultValue` on every render, so the reset puts the
same text back. For a `<select>` it is not: the matching option is marked
`defaultSelected` when the select first mounts and **never again**. So the
control silently snaps back to its placeholder, and because these selects are
`required`, the next submit is refused by native validation — which renders
nothing into the page. The visible symptom is a dead button.

**What does not work, and must not be "simplified" back in.** Making the select
controlled with `value={x}` does not fix it. The reset mutates the DOM directly;
React's state is unchanged, so nothing re-renders and the controlled value is
never re-applied. I tried exactly this first and the throttled E2E disproved it
(`toHaveValue` expected the variant id, received `""`). The *attribute* has to
be corrected — there is no way around that.

**Why four different answers, then.**

| File | Technique | Why not the others |
|---|---|---|
| `AddToCartForm` | ref + effect re-asserting `option.defaultSelected`, adopting the DOM's value when React has none | Must work before hydration: a variant chosen on a slow phone is the progressive-enhancement path the component promises. |
| `CheckoutForm` | same, plus `chosenState \|\| select.value` | The server echoes the chosen state back, so the effect has two possible sources of truth and has to prefer whichever is populated. |
| `FulfilmentForm` | controlled, no placeholder, not `required` | It *does* have a server action and therefore a reset, but its options are the allowed transitions with no empty first option, so a reset lands on a valid value rather than an empty one — the dead-button failure cannot occur. See the caveat below. |
| `PayForm` | radios, not a select | Chosen specifically to sidestep the trap. Three options, each with a line of explanation, so they were worth showing at once anyway and radios cost nothing. |

**Caveat on `FulfilmentForm`, stated rather than glossed.** A controlled select
still desynchronises from its DOM after a reset — React's state is untouched, so
the control can display the first option while `target` says otherwise. It is
recorded here as *safe*, not as *unaffected*: the outcome is a wrong label on an
admin screen, not a refused purchase, and the page re-renders from the server
after a successful transition. It has not been tested under throttling the way
the two storefront forms have. If it is ever given a placeholder option or
`required`, it inherits the full defect and must move to the ref pattern.

**The subtlety that cost a regression.** The repair line
`if (select.value !== x) select.value = x` looks like a harmless belt-and-braces
addition. It is not: a value already in the DOM that React knows nothing about
was put there *by the customer*, before hydration finished. On a 4×-slower phone
that is ordinary. Writing the empty state over it destroyed the first add
entirely, and the same line on `CheckoutForm` wiped a delivery state within
500 ms of hydration under a 6× throttle. Both now adopt the DOM value instead of
overwriting it.

**Rejected.** A shared `useResetSafeSelect` hook. It would have to take the
pre-hydration policy, the server-echo policy and the "is there even an action"
question as options, at which point the hook is longer than the four call sites
and hides the one thing a reader needs to see. The four sites carry comments
recording the measured symptom instead, and
`tests/e2e/bad-day.spec.ts` guards two of them — both guards confirmed to go red
against their pre-fix builds.

**Cost if someone unifies them anyway.** A silent, unreported failure to add to
cart or to place an order, on the slowest connections only, which no unit test
sees.

## D16 — The webfonts ship `latin` only, prices are set in the sans, and the fallback is metrics-matched

**Status:** accepted, 2026-09-26. Implements P1-1 (MEDIA-1 + MEDIA-2) and the
font half of MEDIA-4.

D3 chose Fraunces for display and Figtree for interface and had the four subset
files built and committed on 24 Sep. Nothing ever referenced them: there was no
`@font-face` rule anywhere in the tree, so every visitor since has been reading
the system stack. This decision is what loads them, and what measuring the
actual files changed about the plan.

### The documented plan was right, for the wrong reason

`MEDIA.md` and `BACKLOG.md` P1-1 both say: *Fraunces ships latin only; ₦ is in
latin-ext; therefore move prices to the sans.* The conclusion is correct. The
reason is not, and the difference matters to whoever maintains this next.

Reading the cmaps of all four committed woff2 files:

| Character | figtree-latin | figtree-latin-ext | fraunces-latin | fraunces-latin-ext |
| --- | --- | --- | --- | --- |
| ₦ U+20A6 | no | **no** | no | **yes** |

₦ is in **exactly one** of the four files, and it is a *Fraunces* file. Neither
Figtree subset contains it at all. So "ship Figtree's latin-ext as well" — the
obvious next move if you believe the documented reason — buys nothing. And
because `formatNaira` (`src/lib/money.ts:205`) always emits a literal ₦, moving
prices to the sans *relocates* the mid-string fallback rather than removing it.

Proof that this is upstream Figtree and not a subsetting mistake: the build's
range request for that block is `U+20A0-20AB`, the subsetter emitted U+20B9
(from the adjacent requested range) and emitted **nothing at all** from
`20A0-20AB`. The glyphs are not in the source font.

### The second reason, which was not documented at all

Fraunces' GSUB feature list is `liga rvrn`. There is **no `tnum`**. `.current`
has carried `font-variant-numeric: tabular-nums` since it was written, and that
declaration was doing nothing visible only because the rule resolved to a system
serif. The moment Fraunces actually loaded, prices would have stopped aligning
in a column — silently, with no error and nothing in the diff to point at.
Figtree carries `tnum` properly. Measured after the change: every digit in
`₦34,000` renders at exactly 8.72 px advance, the comma at 3.70.

So `.current` is set in `--uk-font-sans` for two independent reasons, and the
comment in `Price.module.css` records both.

### Where ₦ actually comes from now

The `unicode-range` on the Figtree face excludes U+20A6, so the browser does not
even attempt Figtree for it — it falls to the next family in the stack, which is
now a metrics-matched fallback face (below). Four characters the app renders take
this path: ₦ in prices, the tick on the verify page, the star on a rating badge,
and the back arrow on the pay page. Each was checked against both Figtree
subsets: **every character the declared range excludes is absent from both
files**, so the range hides nothing Figtree could have drawn.

Buying ₦ back would mean shipping `fraunces-latin-ext` (33.6 KB) to obtain one
glyph, in the face we deliberately do not set prices in. Not worth it.

**Known cosmetic caveat, stated rather than glossed.** Prices render at
`--uk-weight-semibold`. The fallback families have no semibold, so the browser
takes Bold or synthesises one, and the ₦ reads very slightly heavier than the
digits beside it. Visible at 4× zoom
(`screenshots/media-fonts/price-naira-join-390.png`), not at reading size.

### Only the `latin` subsets are referenced

The two `-ext` files stay on disk, referenced by nothing:

- Nothing rendered needs them. Seeded content and migrations use eight non-ASCII
  characters — `° ³ × é ê – —` and ₦ — and the first seven are all in `latin`.
- They do not solve the case they appear to. Full Yoruba orthography needs
  U+1EB9, U+1ECD, U+1E63 and the combining dot below U+0323. `latin-ext` covers
  Eastern European and Vietnamese ranges and supplies only U+1E63 of the four.
  No Yoruba text is in the product today; filed as MEDIA-10 with the range to
  re-subset, as a future option and not a live defect.

### The fallback is metrics-matched, because the swap moved the page

`font-display: swap` is chosen over `optional`: on a slow connection text must be
readable at first paint, and a swap is better than a first visit that silently
never gets the brand face. The price of that choice is layout shift, so it was
measured rather than assumed — Pixel 5 viewport, 150 ms latency, 1.6 Mbps, 4×
CPU throttle, fonts blocked (reproducing the old system-font rendering) against
fonts allowed, on one build:

| Page | before | after, no fallback face | after, metrics-matched |
| --- | --- | --- | --- |
| `/` | 0.0000 | 0.0000 | 0.0000 |
| `/shop` | 0.0000 | 0.0000 | 0.0000 |
| `/p/[slug]` | 0.0000 | 0.0001 | 0.0000 |
| `/cart` | 0.0000 | — | 0.0003 |
| `/p/*` not-found | 0.0000 | **0.0553** (4 of 5 runs) | **0.0020** |

The not-found page moved a category list by a full 32 px line. Cause: Figtree's
average lowercase advance is 0.4988 em, and the container's system sans resolves
to DejaVu Sans at 0.5633 em — **13% wider**. A long category name wraps to two
lines in the fallback and unwraps the instant Figtree arrives.

The fix is two `@font-face` rules that are not fonts: the same *local* families
re-declared with `size-adjust` set to the measured ratio and the line box
overridden to Figtree's own hhea metrics (95% / 25% / 0%), so a line occupies
identical space before and after the swap. `local()` only matches something
already installed, so neither costs a byte. Two faces rather than one because
`size-adjust` is a single number and the two families need opposite corrections
— Liberation/Roboto/Arial are ~2% *narrow* (101.9%), DejaVu is 13% *wide*
(88.5%).

**Honest reading of that table.** The 0.0553 is partly an artefact of this
container. A real mid-range Android falls back to Roboto, which is within ~2% of
Figtree, so an untreated device would have shifted far less than the measurement
suggests. The fallback faces are kept anyway: they cost nothing, and they are
what makes the number true on a device that *does* land on a wide font.

### Loading

One preload, `figtree-latin.woff2`, with `crossOrigin` — required even
same-origin, or the preload and the CSS-triggered fetch use different modes and
the file downloads twice. Fraunces is display-only and left to be discovered;
preloading both would put 57 KB in front of first paint. Both faces confirmed
loaded in the browser at their full variable ranges (`Figtree 300 900`,
`Fraunces 100 900`).

Declaring those ranges is not optional. A variable font declared without one is
treated as a single weight and the rest are synthesised — faux-bold headings,
and for Fraunces every heading at 900, because 900 is its default instance.

### Caching

`/fonts/:path*` gets `public, max-age=31536000, immutable`; `public/` was
otherwise served `max-age=0` and the subsets were revalidated on every visit.
This is safe **only because the filename is a promise**: these names are not
content-hashed, so a changed font must be given a new filename, never edited in
place. The comment in `next.config.ts` says so at the point of risk.

### Rejected

- **Shipping the `-ext` subsets.** 43.9 KB for characters nothing renders, and
  it does not fix ₦ or Yoruba. See above.
- **`next/font`.** It would fetch and self-host automatically with metric
  fallbacks generated for free, which is genuinely attractive. Rejected because
  the four subsets are already built, committed and correct, and adopting it
  would move font loading into the build for a result we can already measure at
  0.0020 CLS. Worth revisiting if the type stack changes.
- **`font-display: optional`.** Removes the shift outright, at the cost of a
  first visit on a slow connection that never sees the brand face at all. The
  measured shift did not justify that trade.
- **A third fallback face for Fraunces.** The residual 0.0020 is the display
  face swapping on a heading. It is 2% of the 0.1 "good" threshold and one more
  pair of faces to maintain. Revisit if a headline-heavy page measures worse.

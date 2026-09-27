# Media and performance audit

Phase 0, dimension 5 of 5. Required by brief §13.

Everything here was measured on 25 September 2026 against a production build
(`.next-kitchen`) served by `next start` on port 3210, and against the live
database. Nothing in this document is an estimate unless it says so. No `.env`
value was read, printed or copied; credentials appear by variable name only.

---

## The short version

The media *architecture* is good and mostly already right. The media *content*
is entirely absent, and the typography decision recorded in D3 was designed,
subset, committed to `public/` — and then never wired up.

Two things need saying plainly:

1. **There are no images anywhere in this shop.** Not one. 54 published
   products and 61 categories, and every single one renders a placeholder.
   This is owner-blocked, not engineering-blocked.
2. **Fixing the fonts naively will break every price on the site.** The trap is
   armed and explained in MEDIA-2. Read it before touching `tokens.css`.

---

## Measured baseline

First visit, empty cache, production build, gzip on the wire.

| Route | HTML (wire / raw) | JS (wire / raw) | CSS (wire) | Total wire |
|---|---|---|---|---|
| `/` | 24.6K / 96.4K | 145.2K / 467.6K (10 files) | 7.2K | **177.1K** |
| `/shop` | 36.6K / 144.7K | 145.2K / 467.6K (10) | 6.7K | **188.5K** |
| `/kitchen-design` | 14.9K / 61.9K | 149.5K / 479.7K (11) | 7.2K | **171.6K** |

The JS figure above includes `polyfills-*.js`, which carries `noModule` — a
modern Android Chrome parses the attribute and **does not download it**. The
honest headline figure for the target device is therefore lower:

| Homepage, modern Android | Wire |
|---|---|
| HTML | 24.7K |
| JS + CSS, 13 files | 113.8K |
| polyfills (skipped via `noModule`) | *38.7K not downloaded* |
| **Total** | **138.5K** |

At 1.6 Mbit (Chrome's Slow 4G preset) that is **0.7s of pure transfer**; at
400 kbit, **2.8s**. Both exclude DNS, TLS, RTT and CPU — the parts that
actually dominate on a mid-range phone. This is a transfer-weight number, not a
Lighthouse score, and it is not presented as one.

Every route sits on a shared **~343K raw JS floor** (`framework`, `main-app`,
`webpack`, the two vendor chunks). Per-route code is small by comparison — the
largest is `/checkout` at 362.5K raw total, the kitchen enquiry at 354.5K.
Route-level work will not move this; the floor is the lever, and it is a Phase 5
concern, not a Phase 0 one.

### What is already correct, and must not regress

- **No layout shift from images.** `ProductImage.module.css` reserves space with
  `aspect-ratio` per `data-ratio`, and `CategoryTile.module.css` does the same on
  `.tile`. Pictures land into a reserved box instead of shoving the page down.
- **A real responsive ladder.** `publicImageSrcSet` emits seven widths
  (320→1920) with a matching `sizes`. A 360px phone is not sent a 1920px hero.
- **Gateway-resized, not proxied.** `ProductImage` deliberately bypasses
  `next/image` so bytes come straight from the Pinata gateway. §13 requires
  exactly this ("served direct from the Pinata gateway, not proxied"), and the
  `eslint-disable` at the top of the file explains why rather than just silencing
  the rule.
- **CIDs are validated before a URL is built.** `isLikelyCid` checks CIDv0
  base58 and CIDv1 base32 shapes, so a corrupted or hostile stored value cannot
  smuggle a path segment, query or scheme into an `<img src>`.
- **An unconfigured gateway fails honestly.** `remotePatterns` stays empty,
  `publicMediaUrl` returns `null`, and the UI shows a tinted panel with the
  product's initial — not a broken-image icon, and not a fake photograph.
- **`_next/static` is cached correctly**: `public, max-age=31536000, immutable`.
- **Bundle secret scan passes.** See MEDIA-9 for the important caveat.

---

## MEDIA-1 — D3's typography was decided, subset, committed, and never wired up (P1)

`DECISIONS.md` D3 records a careful, well-argued decision: self-host Fraunces
for display and Figtree for text, subset by unicode-range. The files are on disk
and committed:

| File | Bytes |
|---|---|
| `public/fonts/fraunces-latin.woff2` | 36,620 |
| `public/fonts/fraunces-latin-ext.woff2` | 33,584 |
| `public/fonts/figtree-latin.woff2` | 20,156 |
| `public/fonts/figtree-latin-ext.woff2` | 10,280 |

The subset range files are in `docs/ui-overhaul/fonts/`. The work was done.

**But there is no `@font-face` rule anywhere in the codebase** — `grep -rn
"@font-face" src/` returns nothing — and `src/styles/tokens.css:100-104` still
declares pure system stacks. No `<link rel="preload">` for a font is emitted.
`next/font` is used nowhere. The rendered homepage references **zero** files
under `/fonts/`.

So D3 is inert. The audit already caught this once —
`PROGRESS.md:164` item 9 says "No font is self-hosted and `next/font` is used
nowhere" — and it is still true.

**Why this matters on the target device specifically.** The display stack is:

```
'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, 'Times New Roman', serif
```

Iowan Old Style and Palatino are macOS faces; Palatino Linotype is a Windows
face. Georgia and Times New Roman are Microsoft core fonts that AOSP does not
ship. A mid-range Android phone — the brief's stated target — matches **none**
of the first five and falls through to generic `serif`, which resolves to Noto
Serif. The brand's display typography, on the primary audience's hardware, is
whatever Android's default serif happens to be.

The `--uk-font-sans` stack degrades gracefully by comparison (`system-ui` →
Roboto), so body text is fine. It is the display face — headings, prices, the
brand voice — that does not survive the trip.

---

## MEDIA-2 — Wiring up the fonts naively will break every price (P1, latent)

This is the finding to read before editing `tokens.css`.

D3's central constraint, verified here against the range files on disk rather
than taken on trust:

```
naira ₦  U+20A6:  in latin subset = False   in latin-ext subset = True
euro  €  U+20AC:  in latin subset = True    in latin-ext subset = False
```

D3 is correct, and its resolution is sound: **Fraunces ships latin only**
(`fraunces-latin-ext.woff2` is built but deliberately not shipped, saving 32 KB),
and the rule that pays for that saving is *"prices render in Figtree (the sans),
never in Fraunces (the serif)."*

**The code does the opposite.** `src/components/Price.module.css:9-10`:

```css
.current {
  font-family: var(--uk-font-display);   /* the Fraunces slot */
```

`.current` is the main price — `formatNaira(kobo)` at `Price.tsx:25`, which
`money.ts:211` normalises to a literal `₦` character. So the single most
important string in the shop is rendered in the one font that will not ship the
glyph it starts with.

Today this is harmless, because `--uk-font-display` still resolves to system
serifs. **The moment MEDIA-1 is fixed, every price on the site falls back
mid-string for its ₦** — precisely the "visible, ugly, trust-damaging glitch"
D3 was written to prevent.

The fix is one line: `.current` uses `--uk-font-sans`. Checked the neighbours so
this is not a wider change than it looks:

- `Price.module.css .was` (the struck-through previous price, also carrying ₦)
  inherits the body sans already. Correct as-is.
- The four other `--uk-font-display` uses on money-adjacent pages —
  `p/[slug]`, `checkout`, `cart`, `verify/[orderNumber]` — are all `.title` or
  `.quoteTitle` page headings, not money. They are fine.

MEDIA-1 and MEDIA-2 must land in the same change.

### Correction, 2026-09-26 — measured at implementation time

Both statements above survived: prices had to move off the display face, and the
two landed in one commit (D16). The *mechanism* stated here was wrong, and the
error is instructive enough to leave visible rather than quietly edit out.

The table above was read from the **range files** — the `--unicodes` arguments
the subsetter was asked for — and not from the cmaps of the woff2 files that
were actually built. Those disagree. Reading the four shipped binaries:

| | figtree-latin | figtree-latin-ext | fraunces-latin | fraunces-latin-ext |
| --- | --- | --- | --- | --- |
| ₦ U+20A6 | no | **no** | no | **yes** |

₦ is in exactly one of the four, and it is a Fraunces file. **Figtree cannot
draw ₦ in any subset**, because upstream Figtree does not contain the glyph:
the build requested `U+20A0-20AB`, the subsetter emitted U+20B9 from the
adjacent requested range, and nothing at all from `20A0-20AB`.

Two consequences for anyone acting on this document:

1. "Prices render in Figtree" does not mean the ₦ renders in Figtree. It never
   can. The naira sign falls through to the next family in the stack on every
   platform, and `fonts.css` now makes that fall-through land on a
   metrics-matched face instead of an arbitrary system sans.
2. Shipping `figtree-latin-ext.woff2` — the obvious remedy if you believe the
   table above — would add 10 KB and change nothing.

A second reason to move prices off the display face, which this finding missed
entirely: Fraunces' GSUB exposes `liga rvrn` and **no `tnum`**. `.current` has
always declared `font-variant-numeric: tabular-nums`, and that would have
silently stopped working the moment Fraunces loaded — prices no longer aligning
in a column, with nothing in the diff to blame. Figtree carries `tnum`; measured
after the change, every digit in `₦34,000` occupies exactly 8.72 px.

**Method note.** A range file records what was *asked for*. A cmap records what
was *delivered*. Where a claim about glyph coverage matters, read the binary.

---

## MEDIA-3 — 342 KB of brand assets ship and are referenced by nothing (P2)

`public/brand/` holds 14 files and `public/fonts/` 4, totalling **342,161
bytes** committed to the repository. The rendered homepage references none of
them:

- No `<link rel="icon">`, `rel="apple-touch-icon">` or `rel="manifest">` is
  emitted at all.
- No `og:image` meta tag. `layout.tsx` declares an `openGraph` block with
  `type`, `siteName` and `locale`, but **no `images`** — so a link shared to
  WhatsApp, which is how this shop will actually be shared, gets no picture.
- `metadata` declares no `icons` key, and there are no `app/icon.*` or
  `app/apple-icon.*` convention files.
- `BrandMark` is an inline SVG and uses no raster asset, by design.

Confirmed by request:

| Path | Status |
|---|---|
| `/favicon.ico` | **404** |
| `/manifest.webmanifest` | **404** |
| `/site.webmanifest` | **404** |
| `/brand/icon-192.png` | 200 (served, referenced by nothing) |

Browsers request `/favicon.ico` unprompted, so today every visitor pays a 404 for
a file that exists two directories away under a different name.

This is cheap to fix and entirely in our hands: add `icons` and
`openGraph.images` to the `layout.tsx` metadata, pointing at assets already
committed. It is listed as P2 only because nothing is broken for a shopper —
but the WhatsApp preview is worth more than its priority suggests in this market.

---

## MEDIA-4 — `public/` is served with `max-age=0` (P2)

| Asset | `Cache-Control` |
|---|---|
| `/_next/static/chunks/*.js` | `public, max-age=31536000, immutable` |
| `/brand/mark-h80.webp` | `public, max-age=0` |
| `/brand/favicon-32.png` | `public, max-age=0` |
| `/brand/og-default.jpg` | `public, max-age=0` |
| `/fonts/figtree-latin.woff2` | `public, max-age=0` |

`next.config.ts` `headers()` sets only `securityHeaders` on `/:path*`; there is
no cache rule for `/fonts` or `/brand`. `max-age=0` is the Next.js default for
`public/`, and it means a revalidation round-trip per asset per visit — the
expensive part on a high-latency mobile link.

Costless today because nothing references these files. It becomes a real
regression the moment MEDIA-1 and MEDIA-3 are fixed, which is why it is recorded
now: the font and icon work should land its cache headers in the same change.

Fonts are immutable by content and should be `max-age=31536000, immutable`.

---

## MEDIA-5 — There is no upload path at all, so §13's controls are unimplemented (P1)

§13 requires that uploads never be allowed "without auth, size limits,
MIME/extension validation, quotas, safe naming, abuse protection."

None of those are implemented, because **there is nothing to implement them
in**. `src/app/api/` contains only `tasks/` and `webhooks/`. There is no Pinata
client: no `pinFileToIPFS`, no multipart handler, no upload route anywhere in
`src/`.

`config.ts` is ready and waiting — `pinataConfig()` reads `PINATA_JWT` and
`MEDIA_MAX_UPLOAD_BYTES` (defaulting to 25 MB) and `inspectConfig()` reports a
warning when the JWT is unset. But `MEDIA_MAX_UPLOAD_BYTES` is **read by config
and enforced by nothing**, because no code path accepts a file.

To be precise about the risk: **this is not a vulnerability today.** There is no
endpoint to attack. It is an unbuilt requirement, and it is the gating
dependency for the kitchen-enquiry photo upload the brief asks for in Phase 4.
When it is built, the §13 control list is the acceptance criteria, and it needs
the rate-limit table that already exists — `0002_auth.sql:42` anticipates a
`'media-upload'` bucket.

Architecturally the right split is already documented and should be kept:
Pinata stores binaries, Postgres stores CID + metadata, and the browser never
sees the JWT.

---

## MEDIA-6 — `private-media.ts` signs URLs for a route that does not exist (P2)

`privateMediaUrl()` builds `/api/media/{id}?expires={ts}&sig={hmac}`. That route
does not exist, so every URL it produces would 404.

Nothing imports the module today — `grep` finds only its own self-reference in a
comment — so this is dead code rather than a live bug, and no customer can hit
it.

The design is right and worth keeping verbatim when the route is built. Its own
header states the important part: the signature "is not the authorisation" — it
stops URL guessing and bounds the lifetime of a leaked link, while the route
still re-checks server-side that the caller owns the enquiry or is staff. That
two-layer rule is exactly what §13 wants for customer kitchen media, and it
matches the pattern `kitchen-access.ts` already uses for enquiry references.

`mediaSigningSecret()` falls back to `sessionSecret()` when
`MEDIA_SIGNING_SECRET` is unset. Deliberate and documented, so a small
deployment has one fewer knob.

---

## MEDIA-7 — The media layer is completely empty (P1, owner-blocked)

Queried directly against the live database:

| Table | Rows |
|---|---|
| `media_assets` | **0** |
| `product_media` | **0** |
| `review_media` | **0** |
| `kitchen_request_media` | **0** |
| `categories` with `image_cid` | **0** of 61 |
| `products` | 54 (all `PUBLISHED`) |

Every product card, every product page, every category tile in this shop
currently renders a placeholder. The storefront has no photography at all.

One schema note, because it is easy to get wrong: **`products` has no
`image_cid` column.** Product imagery resolves through the `product_media` →
`media_assets` join (`catalogue.ts:150-158`, and again at 775). Only
`categories` carries a direct `image_cid`. A query written against
`products.image_cid` fails with `column does not exist`.

This is the largest single visual gap in the project and it cannot be closed by
engineering — it needs photographs from the owner. The placeholder is a good
placeholder, and the honest thing is to keep it until real pictures exist rather
than filling the gap with stock imagery of someone else's kitchens. Recorded for
the owner in `NEEDS-FROM-OWNER.md`.

---

## MEDIA-8 — Observations that are fine, recorded so they are not "fixed"

- **The 112 KB polyfill bundle is not a problem.** It carries `noModule`, so
  only browsers without ES-module support download it. Removing or splitting it
  would save a modern phone nothing, because a modern phone never fetches it.
- **`CategoryTile` renders `<img alt="">`.** Correct — the tile's visible text
  name sits beside it, so alt text would be a duplicate announcement.
- **`removeConsole` keeps `warn` and `error`.** Deliberate defence-in-depth.
- **Images are `loading="lazy"` except when `priority` is set.** Once real
  photography exists, the homepage hero and the first row of product cards need
  `priority` so the LCP candidate is not lazy-loaded. Not actionable while
  every image is a placeholder; flagged for the phase that adds photography.

---

## MEDIA-9 — The bundle secret scan passes, but proves less than it looks (P2)

`scripts/scan-bundles-for-secrets.mjs` against `.next-kitchen`, 53 client assets:

```
PASS — 0 problem(s); 7 server-only var(s) not configured.
```

The scan works by comparing actual secret **values** against built client
chunks, printing only variable names and verdicts. Three variables were set and
came back `clean`: `DATABASE_URL`, `SESSION_SECRET`, `RECEIPT_TOKEN_SECRET`.

**The other seven were `not set`, which means the scan proved nothing about
them** — including `PINATA_JWT`, the one §13 cares about most, plus
`MEDIA_SIGNING_SECRET`, `SMTP_PASSWORD`, `SMTP_USER` and the three dLocal keys.
A scan cannot find a value that does not exist.

`NEXT_PUBLIC_APP_URL` and `NEXT_PUBLIC_MEDIA_GATEWAY` were both `absent` from
the bundles, which is allowed either way.

So the correct reading is "no leak detected, and 7 of 10 checks were vacuous."
**This scan must be re-run once the owner supplies credentials**, and that is the
moment the §8 requirement is actually satisfied — not now.

---

## Recommended order of work

| # | Finding | Priority | Blocked on |
|---|---|---|---|
| 1 | MEDIA-2 — move `.current` to the sans | P1 | nothing; one line |
| 2 | MEDIA-1 — `@font-face`, preload, tokens | P1 | must land with #1 |
| 3 | MEDIA-4 — immutable cache for `/fonts`, `/brand` | P2 | land with #2 |
| 4 | MEDIA-3 — icons, manifest, `og:image` | P2 | nothing |
| 5 | MEDIA-5 — upload route + §13 controls | P1 | `PINATA_JWT` from owner |
| 6 | MEDIA-6 — `/api/media/[id]` route | P2 | #5 |
| 7 | MEDIA-7 — real photography | P1 | **owner** |
| 8 | MEDIA-9 — re-run bundle scan | P2 | **owner** credentials |

Items 1–4 are entirely in our hands, cost roughly 37 KB of font on the wire
(latin subsets, `font-display: swap`), and together they are what makes the shop
look like itself on an Android phone.

---

## Not done here, and not claimed

This is a static and network-level audit. It does **not** include:

- **Lighthouse.** No performance, accessibility, SEO or best-practices score was
  measured. The transfer weights above are byte counts, not Core Web Vitals.
- **axe.** No automated accessibility scan was run in this pass.
- **Throttled Playwright** (§2.8 Slow 4G + 4× CPU). No LCP, CLS or TBT figure
  was measured on a simulated device; the CLS claims above are made from the CSS
  (`aspect-ratio` is present) rather than from a measured layout-shift score.

All three remain owed, are recorded as owed in `PROGRESS.md`, and are the right
work for Phase 5. Nothing in this document should be read as a substitute.

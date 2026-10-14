# Unique Kitchen — film two: "Adjectives are cheap"

30 seconds, 1920×1080 @ 60fps. A deliberate opposite to the brand intro film.

## Why it looks nothing like film one

| | film one | film two |
|---|---|---|
| ground | lit forest-green room | flat colour fields, amber `#FB9600` / ink / chalk |
| type | Fraunces, serif, optical | Figtree, 900 weight, uppercase, tracked −0.035em |
| motion | one continuous camera push | hard cuts; nothing dissolves |
| reveal | eased masked rises | 7-frame clip-path wipes |
| texture | film grain + vignette | none at all; the 12-column grid is left visible |
| structure | hidden | admitted — grid lines and a 9-segment beat ticker |
| voice | only words already in the product | mine (see below) |

They share exactly two things: the brand's woff2 files, and the four easing
curves from `tokens.css`. Nothing else is reused.

## The idea

A film that opens by saying adjectives are cheap, and then contains no
adjectives — only nouns and numbers. Every claim is a count or a name that can
be checked against the database.

## Beats

| s | beat | field | on screen |
|---|---|---|---|
| 0–2.2 | `claim` | ink | ADJECTIVES ARE CHEAP. |
| 2.2–4.0 | `pivot` | amber | SO: NUMBERS. |
| 4.0–9.5 | `range` | ink | 200 → 135,000 ticking, NAIRA |
| 9.5–14.5 | `breadth` | amber | 61 CATEGORIES + all 61 names |
| 14.5–18.5 | `span` | ink | FROM 200-NAIRA BABY WEAR / TO A FITTED KITCHEN. |
| 18.5–21.5 | `eight` | amber | EIGHT QUESTIONS. THEN A KITCHEN. |
| 21.5–25.0 | `where` | ink | PRICED IN NAIRA. DELIVERED ACROSS NIGERIA. |
| 25.0–28.0 | `argument` | chalk | A kitchen is a room you use every day. / That's the whole argument. |
| 28.0–30.0 | `lockup` | amber | mark on its own chalk tile + wordmark |

## The amber

`#FB9600` was specified for this film. It is **not** a product design token, so
it lives in `src/film2/palette.ts` rather than being smuggled into
`src/brand/tokens.ts` as though the design system had grown a colour.

Contrast, computed rather than eyeballed:

| pair | ratio | |
|---|---|---|
| ink on amber | 8.32:1 | pass |
| amber on ink | 8.32:1 | pass |
| chalk on ink | 17.28:1 | pass |
| amber on chalk | 2.08:1 | **never** |
| chalk on amber | 2.08:1 | **never** |

That is a constraint, not a note: every amber field in this film carries
near-black type, and amber only ever sets type on ink. It is also why the mark
sits on its own chalk tile on the end card — its forest and brass were drawn
for cream, and dropped straight onto amber the brass disappears into the field.

No strobing: the shortest field is 1.8s, so nothing flashes at a rate that
could trouble a photosensitive viewer.

## The closing frame

`public/brand/closing-icon.png` is `public/brand/file_000000006e248210b94200e92c8f0f01.png`
from `main`, edited. It arrived 1254x1254, `rgb24`, **no alpha channel at all**,
with the rounded app-icon tile sitting on an opaque near-white ground.

It could not be used as-is: those white corners would have shown as four
notches on the amber. It also could not be fixed with a colour key, because the
artwork's own bag and wordmark are white — keying on white would have punched
holes straight through them.

So the edit is geometric. Measured first: the tile is effectively full-bleed
with a ~2px antialiased fringe at top/left/right and ~7px at the bottom, corner
radius ~290px. The alpha is a rounded rectangle inset 9px with a 281px radius,
supersampled 4x and downsampled so the arcs are smooth — 4.8% of the pixels
become transparent, and the fringe is cut away rather than left as a halo
(which a first pass at the full 290px radius did leave).

It then sits on the field rather than on a panel, because the tile's own orange
measures rgb(253,152,3) against the end card's rgb(251,150,0). The tile's
bevel runs from rgb(253,190,20) at the top to rgb(215,79,5) at the bottom, so
it reads as an embossed object rather than disappearing.

The closing card is the one centred frame in a film of eight left-aligned ones.

## Voice and provenance

Film one was built on a rule that it could only say words already on screen in
the product. That rule was explicitly lifted for this film, so the register
here is mine. The facts are still not invented — `src/film2/copy.ts` marks
every line:

- **MINE** — "Adjectives are cheap.", "So: numbers.", "A kitchen is a room you
  use every day. That's the whole argument.", and the framing of the span line.
- **DATA** — `200` and `135,000` are the min and max `price_kobo` of PUBLISHED
  products. `61` is the row count of the `categories` table, and the wall shows
  all 61 real names, generated into `src/film2/categories.generated.ts`.
  "Baby wear" is the actual name of the 200-naira product; "Fitted Kitchens" is
  a real category.
- **THEIRS** — "Priced in naira, delivered across Nigeria." is the marketplace
  subhead. "Eight questions" is the app's own prompt; I could not find a step
  count in `src/server/kitchen.ts` to verify the number independently, so it is
  attributed to them rather than asserted by me.

`PUBLISHED PRICE RANGE · OCT 2026` is dated on screen on purpose. Prices change,
and an undated number in a film becomes a lie later.

## What it does not claim

It says 61 categories exist, which is true, and does not imply 61 categories are
stocked — only five currently hold a published product. No customer numbers, no
awards, no testimonials, no scarcity, no delivery-time promise, and no product
photography.

## Rendering

```bash
pnpm exec remotion render Punch16x9 out/punch-16x9-1080p60.mp4 --concurrency=2 --crf=18
```

`nice -n 10` and concurrency 2, because this box also serves production.

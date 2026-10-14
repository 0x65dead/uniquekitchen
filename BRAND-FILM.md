# Unique Kitchen — brand intro film

A 50-second brand film, built in Remotion from the product's own design tokens,
typefaces, logo and copy.

**This project is deliberately outside the web app.** The app's `tsconfig.json`
includes `**/*.tsx` and excludes only `node_modules`, so a Remotion project
inside that repo would be pulled into the app's typecheck and break its build on
`import … from 'remotion'`. Video tooling — esbuild, a headless Chromium — never
enters the web app's dependency graph.

## The idea

The logo already contains the film. It is a brass **"u"** inside a green house,
with a kitchen built inside the letter's counter. So the camera starts on the
mark, pushes *through* that counter, the miniature kitchen becomes a room, the
room opens out into the breadth of the marketplace, and we retreat back to the
wordmark. One continuous move, no montage, no stock footage.

## Beats

Timing lives in `film.json` and nowhere else: `src/brand/beats.ts` imports it,
and the captions, the ducking envelope and the ffmpeg cutdowns are all derived
from it, so subtitles cannot desync from picture.

| s | beat | on screen |
|---|---|---|
| 0–4 | `rule` | A brass hairline draws itself on chalk |
| 4–9 | `mark` | The mark fades up and settles |
| 9–14 | `push` | Camera pushes into the letter's counter |
| 14–20 | `room` | Inside: arch, pendant, marble, green cabinetry |
| 20–27 | `headline` | "A kitchen built for your room, / not for a catalogue." |
| 27–36 | `breadth` | Six real category names, set as type |
| 36–41 | `naira` | "Priced in naira, delivered across Nigeria." |
| 41–46 | `fitted` | "Need a fitted kitchen? / Start with eight short questions." |
| 46–50 | `lockup` | Mark + wordmark |

## Provenance — every word on screen

Nothing in this film was written for it. `src/brand/copy.ts` carries each line
with its source, and `scripts/_copy-corpus.mjs` enforces it: the voiceover
script and the caption builder both refuse to run if asked to say anything that
is not already on screen.

| on screen | source | edit |
|---|---|---|
| A kitchen built for your room, | `src/app/kitchen` — fitted-kitchen heading | verbatim, first clause |
| not for a catalogue. | same heading | verbatim, second clause |
| Priced in naira, delivered across Nigeria. | `src/app/page.tsx` — marketplace subhead | source reads "…everyday pieces — priced in naira and delivered across Nigeria."; trailing clause lifted, capitalised, "and" → comma. No new claim. |
| Need a fitted kitchen? | `src/app/page.tsx` — fitted-kitchen prompt | verbatim |
| Start with eight short questions. | same prompt | verbatim |
| Dining · Bakeware · Cookware · Home & Living · Women's Fashion · Ready-to-wear | `categories` table, live database | verbatim |
| Unique Kitchen | logo + site title | verbatim |

**Why these six names and not the homepage's line.** The homepage says
"Kitchen, bedroom, décor, fashion, electronics and everyday pieces."

Correcting an earlier version of this note, which claimed the catalogue carries
no bedroom and no electronics: it does. The `categories` table holds **61**
categories including `Beds & Bedroom`, `Home Electronics`, `Televisions`,
`Wardrobes` and `Fitted Kitchens`, so the homepage line is an accurate
description of the taxonomy. What is true is narrower: only **5** of those 61
categories currently hold a published product, and the six names this film
shows are the ones with products attached.

So the homepage wording describes the shop that has been built, and the film's
list describes the shelves that are currently stocked. Either is defensible.
Swapping to the homepage wording is one line of `src/brand/copy.ts`.

**End card.** Wordmark only. No URL was supplied, and ending a brand film on a
`*.vercel.app` preview host would be worse than closing on the name.

**Hausa.** Out. There is genuine Hausa product copy in the catalogue and a line
of it would be distinctive, but it should be written or approved by a native
speaker, not generated here.

## Voiceover — AWAITING APPROVAL, nothing generated

Three lines, all of them words already on screen. No new sentence, no tagline,
no call to action beyond the question the site already asks.

| # | file | at | line |
|---|---|---|---|
| 1 | `audio/vo-1-headline.mp3` | 20.6s | "A kitchen built for your room, not for a catalogue." |
| 2 | `audio/vo-2-naira.mp3` | 36.8s | "Priced in naira, delivered across Nigeria." |
| 3 | `audio/vo-3-fitted.mp3` | 41.8s | "Need a fitted kitchen? Start with eight short questions." |

Direction: Nigerian-accented English — filter the ElevenLabs library by accent
rather than taking a default American voice. Warm, unhurried, mid-low register.
Read as statements, not as a sell. No smile in the voice on line 3; it is an
invitation.

Commercial use requires a **paid** ElevenLabs plan; output generated on a free
account is not licensed for this. Put the key in `.env` (git-ignored, see
`.env.example`) — never in `film.json` or any committed file.

```bash
node scripts/generate-voice.mjs            # dry run: prints the three lines, generates nothing
node scripts/generate-voice.mjs --confirm  # only after sign-off
```

After generating, re-measure and correct `estimatedSeconds` in `film.json`,
because those values currently size the ducking envelope by estimate:

```bash
for f in public/audio/vo-*.mp3; do ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 "$f"; done
```

## Music and mix

Supply the bed at `public/audio/music.mp3` (git-ignored — licensed material is
not ours to redistribute). Spec: warm acoustic, 90–100 bpm, no vocal, ~50s,
resolved final chord.

- Bed sits at **0.9**, ducked to **0.22** under each voice line with 250 ms
  ramps either side (`src/audio/Track.tsx`, levels from `film.json`).
- Head fade 1.2s, tail fade 1.5s.
- Master to **−14 LUFS**, true peak **−1.5 dBTP**, two-pass EBU R128:

```bash
pnpm exec remotion render Master16x9 out/intro-master-16x9-1080p60.mp4 \
  --concurrency=2 --props='{"audio":true}'
node scripts/master-audio.mjs
```

One pass cannot hit a LUFS target — the first measures, the second corrects.

## Rendering

This box also runs the production backend, so every render is `nice -n 10` with
`--concurrency=2`, and `remotion.config.ts` sets the same as a floor.

```bash
pnpm render            # 1920x1080 @ 60fps master, 3000 frames
pnpm render:vertical   # 1080x1920
pnpm render:square     # 1080x1080
pnpm stills            # three poster frames
pnpm captions          # out/intro.srt + out/intro.vtt
node scripts/build-cutdowns.mjs   # 30s / 15s / 6s, cut from the master
node scripts/contact-sheet.mjs    # eight key frames tiled, for review
```

The cutdowns are cut from the finished master with ffmpeg rather than rendered
again: a cutdown can then never disagree with the master, and the box renders
3000 frames once instead of five times. The 9:16 and 1:1 versions *are* separate
renders, because their layouts genuinely differ.

## Craft notes

- **The palette is the product's palette**, read out of `src/styles/tokens.css`
  by `scripts/sync-tokens.mjs` — 118 tokens, committed as
  `src/brand/tokens.generated.ts` so the film still builds without the app
  checked out.
- **The film decelerates like the website.** All four easing curves are the
  product's own cubic-beziers, parsed from the tokens rather than eyeballed.
- `--uk-ease-spring` is spent exactly once, on the pendant. tokens.css says it
  is "never used on anything carrying text, where the overshoot reads as a
  wobble", so every type entrance uses `--uk-ease-emphasised` instead.
- **Contrast rules are obeyed, not admired.** Brass `#b08240` paints rules and
  marks only (3.1:1 on chalk); brass *text* uses `brassInk` `#855f26`; anything
  on a forest ground takes its foreground from the `onDark` trio.
- No faux italics: the shipped Fraunces subset is roman only, so the headline's
  second line separates by weight and `onDarkAccent` instead of a synthesised
  slant.
- Film grain is a 180px noise tile generated once and slid around on coprime
  strides, not per-pixel noise every frame.

## Found while building this

**Both brand font subsets are missing the naira sign.** `src/styles/fonts.css`
subsets Fraunces and Figtree with a `unicode-range` that includes `U+20AC` (the
euro) but not **`U+20A6`** (the naira). `src/lib/money.ts:209` deliberately
normalises prices to `₦`. So on the live site every price renders its currency
symbol in a fallback system font next to brand-face digits. Adding `U+20A6` to
both ranges and re-subsetting fixes it. Unrelated to this film, but it is why
the film says "naira" in words instead of setting a large ₦.

## What this film does not do

No invented customer numbers, awards, testimonials or reviews. No countdowns or
manufactured scarcity. No delivery-time promises. No prices on screen — they
change, and a film should not date itself. No implied showroom, and no product
photography: the 23 product images on Pinata are real and studio-grade, but none
of them are linked to a product that still exists, so pairing one with a product
name would be asserting something unverifiable. The film is built so that layer
drops in later without re-animating anything.

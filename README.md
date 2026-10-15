# Unique Kitchen — film projects

Remotion (React + TypeScript) projects for Unique Kitchen's films. Three
separate pieces live here, sharing only the brand fonts and the product's four
easing curves.

| composition | what it is |
|---|---|
| `Master16x9` / `Vertical9x16` / `Square1x1` | **Brand intro film**, 50s. Cinematic, serif, forest-and-brass, one continuous camera move through the logo. See `BRAND-FILM.md`. |
| `Punch16x9` | **Film two**, 30s. Flat amber fields, hard cuts, Figtree 900. See `PUNCH-FILM.md`. |
| `CampaignVertical` / `CampaignLandscape` | **"A Home That Feels Like You"**, 60s marketing film, vertical-first. See `CAMPAIGN.md`. |
| `CampaignShort` | Reusable 15s category spot, parameterised by `category`. |

## Why this is not inside the web app

The app's `tsconfig.json` includes `**/*.tsx` and excludes only `node_modules`,
and `uniquekitchen-merged` has a `pnpm-workspace.yaml`. A nested Remotion
package would be dragged into the app's typecheck *and* its install. Dependency
churn of exactly that kind has broken the running production build twice this
week, so video tooling — esbuild, a headless Chromium — stays out of the web
app's dependency graph. Render output is isolated under `out/`.

## Install

```bash
pnpm install --ignore-workspace
```

## Preview

```bash
pnpm studio          # Remotion Studio, all compositions
```

## Render

Every render is `nice -n 10 --concurrency=2`, and `remotion.config.ts` sets the
same as a floor — this box also serves the Unique Kitchen production backend.

```bash
pnpm render                     # brand intro, 1920x1080 @60fps
pnpm campaign:render            # campaign master, 1080x1920 @30fps
pnpm campaign:render:landscape  # campaign, 1920x1080
pnpm campaign:thumb             # cover image
pnpm campaign:captions          # SRT + VTT + timed voice-over script
pnpm campaign:short             # 15s category spot (override --props)
pnpm exec remotion render CampaignShort out/campaign/short-dining.mp4 \
  --props='{"category":"Dining"}' --concurrency=2
```

Review a film without watching every frame:

```bash
node scripts/contact-sheet.mjs CampaignVertical 90,300,500,1020,1280,1700
```

## Refreshing product data

`src/campaign/products.generated.ts` and `src/film2/categories.generated.ts`
are generated from the live database, committed, and read from disk at render
time. **No film ever queries the database, and no connection string exists in
this project or its bundle.** Each generated file documents the read-only query
that produces it. Product images are downloaded from the public Pinata gateway
into `public/campaign/products/`.

Design tokens come from the web app the same way:

```bash
pnpm sync-tokens     # reads ../uniquekitchen-merged/src/styles/tokens.css
```

## Audio

No film here ships audio. There is no licensed voice and no licensed music in
the project, and none is faked. Scripts are on screen as captions instead, and
`scripts/generate-voice.mjs` is gated behind `--confirm` plus a key in `.env`
(git-ignored). `scripts/master-audio.mjs` masters to −14 LUFS by a two-pass
loudnorm once audio exists.

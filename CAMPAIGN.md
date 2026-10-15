# A Home That Feels Like You — campaign film

60 seconds, vertical-first (1080×1920, 30fps), built in Remotion from the real
Unique Kitchen catalogue and a real capture of the live storefront.

Campaign line: **"Unique Kitchen. Make yourself at home."**

## Where it lives, and why not inside the app

`/root/unique/uniquekitchen-intro`, alongthe two earlier films. Not inside
`uniquekitchen-merged`, and that is a deliberate decision rather than
convenience: the app's `tsconfig.json` includes `**/*.tsx` while excluding only
`node_modules`, and the repo has a `pnpm-workspace.yaml`. A nested Remotion
package would be pulled into the app's typecheck *and* its install. That exact
class of dependency churn has already broken the running production build twice
this week. Render outputs are isolated under `out/campaign/`.

## The honest constraint, stated up front

The brief asks for a believable Nigerian home with a person in it, a family
member noticing the change, natural body language and ambient room sound.

**There is no footage, no actors and no licensed film library here.** Generating
people would produce precisely the AI faces, distorted hands and uncanny motion
the brief forbids, and dressing a generated interior up as a real customer's
home would be a fabricated claim about the brand.

So the film takes the brief's own Scene 2 device — cream pencil lines resolving
into an interior — and makes it the visual language of the whole first half.
Scenes 1, 2 and 4 are one continuous **illustration**, drawn in the campaign
palette, that never pretends to be a photograph. Scene 3 is real product
photography from the catalogue. Scene 5 is a real browser capture of the live
site. Nothing in the film is a staged photograph of a home, because nothing
could be without faking it.

## Scenes

| s | scene | what is on screen |
|---|---|---|
| 0–7 | `feeling` | An empty room drawn in cream line, barely lit. Caption 1. |
| 7–15 | `sketch` | Furniture traces itself in sequence — sofa, table, shelving, framed piece, lamp, rug. |
| 15–28 | `products` | Six real catalogue products, ~2.2s each, with real prices and categories. |
| 28–40 | `payoff` | The same room, filled and warm, light through the window. |
| 40–52 | `store` | A real full-page capture of the live storefront, panning hero → trust row → departments. |
| 52–60 | `endcard` | Forest end card: the approved app icon, the campaign line, the verified URL, one CTA. |

## Products featured — all real, all verified

Generated into `src/campaign/products.generated.ts` from the live database by
joining `products → product_media → media_assets`, so each image is the one
actually attached to that product rather than one chosen for looks.

| product | price | category | image |
|---|---|---|---|
| Big Dinner cooler | ₦135,000 | Dining | `bafkreif64ry7…` — cropped to the product, away from the supplier's "Galaxy / Dinner" packaging text and QR code |
| 9L Electric Oven | ₦27,000 | Bakeware | `bafkreifmb2lf…` |
| Wall Quranic frame | ₦8,000 | Home & Living | `bafkreihgpxk4…` |
| Stainless Necklace | ₦6,000 | Women's Fashion | `bafkreicccv2v…` |
| Material lace Beautiful colour | ₦2,100 | Ready-to-wear | `bafkreienu4ao…` |
| Babys Wear | ₦200 | Ready-to-wear | `bafkreic3mytf…` |

Prices are the live `price_kobo` values, formatted in naira. Every image was
viewed before use and checked against its product name.

## The storefront capture

`public/campaign/shots/home-full.png` — a full-page capture of
`https://uniquekitchen-six.vercel.app/` at a 390×844 phone viewport, 2× device
scale, taken with Playwright. 780×9742px. Nothing is logged in, no cookies, no
credentials; the page is public.

**The shop grid is deliberately not shown.** Every published product currently
carries a "Sold out" badge, because every one has `inventory.quantity = 0`.
Parading that in an advert would be no use to the business, and faking stock
would be worse — so the film shows the real home page instead, where the
accurate content is the hero, the trust row (secure payments, pay on delivery,
easy returns, delivery guarantee) and the 11 departments. The shop capture is
kept at `public/campaign/shots/shop.png` for when the catalogue is restocked.

## Palette

The brief's own three colours, in `src/campaign/palette.ts` and deliberately
NOT merged into the product design tokens:

| | |
|---|---|
| orange | `#FB9600` |
| forest | `#12352A` |
| cream | `#F4EFE6` |

Contrast, computed rather than eyeballed: cream on forest **11.69:1**, orange on
forest **6.03:1**, forest on orange **6.03:1**, and orange on cream **1.94:1** —
which is why no text in this film is ever orange on cream. Prices are set in
cream on forest; orange is a rule, an accent object and the CTA pill.

## Sound — not delivered, and why

**No voice-over and no music.** There is no licensed voice and no ElevenLabs
key in this project, and no licensed music track was supplied. I will not claim
a recording exists when it does not, and I will not ship unlicensed audio.

The consequence is designed for rather than hidden: **the script is burned in as
captions** and the film is built to play silently, which is how most of its
audience will see it in a feed anyway. All six voice-over lines are quoted
verbatim from the brief — see `out/campaign/VOICEOVER.md` for the timed script
and `out/campaign/campaign.srt` / `.vtt` for the subtitle files, all generated
from `campaign.json` so they cannot drift from the picture.

To add audio later: supply a licensed bed at `public/campaign/audio/music.mp3`,
generate the voice with `scripts/generate-voice.mjs` (gated behind `--confirm`
and a key in `.env`), then master with `scripts/master-audio.mjs` to −14 LUFS.
Document the voice source and the music licence when you do.

## The commercial finding that matters most

**Every published product has zero sellable stock** (`quantity 0, reserved 0`
for all six). A campaign that drives traffic today sends people to a shop where
nothing can be bought. That is why the CTA is "Explore the collection" and not
"Shop now", and why nothing in the film implies availability — but the real fix
is restocking before spending attention on this.

For the record, the "55 sold" style counters on the live product cards are
**real**: `order_items` confirms 61 units of the necklace, 56 of the lace, 55 of
the baby wear. They are left out of the film only because advertising volume
sold while stock is zero invites disappointment.

## Rendering

```bash
pnpm exec remotion studio                      # preview everything
pnpm campaign:render                           # 1080x1920 master
pnpm campaign:render:landscape                 # 1920x1080 adaptation
pnpm campaign:thumb                            # cover image
pnpm campaign:captions                         # SRT + VTT + timed VO script
pnpm exec remotion render CampaignShort out/campaign/short-dining.mp4 \
  --props='{"category":"Dining"}' --concurrency=2
```

Every render is `nice -n 10 --concurrency=2`: this box also serves production.

## Refreshing the product data without putting credentials anywhere

`src/campaign/products.generated.ts` is generated, committed, and read at render
time from disk — the film never queries the database and contains no connection
string. To refresh, run the read-only query documented at the top of that file
on the server, download each `cid` from the Pinata gateway into
`public/campaign/products/`, and re-run the generator. No `DATABASE_URL` ever
enters this project or its bundle.

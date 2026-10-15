# Home. Living. Fashion. More. — positioning film

**3 minutes** (180s), 1920×1080 @ 30fps, 5,400 frames. Orange `#FB9600`
throughout, as specified.

Built from the Unique Kitchen positioning document. Not an advert: no call to
action, no urgency, no discount. It says what the business is for.

## Why three minutes is more material, not slower pacing

The first cut of this film was 45 seconds. Holding those same beats for 180
seconds would have been dead air, so the extra time is spent on the parts of
the document the short version left out: the five problems with the responses
the document states for each, the four audiences, the range, the real
catalogue, and the "bigger vision" section.

| s | beat | on screen |
|---|---|---|
| 0–5 | `open` | UNIQUE KITCHEN / **Home. Living. Fashion. More.** |
| 5–13 | `ambition` | "The ambition is bigger than selling kitchen equipment." |
| 13–24 | `problem1` | Shopping is fragmented → one organised storefront |
| 24–35 | `problem2` | Unsure whom to trust → "Trust must be earned through the actual buying experience, not just branding." |
| 35–46 | `problem3` | The real cost → prices in naira, delivery explained honestly, **and the line about the fee never being advertised as free** |
| 46–57 | `problem4` | Delivery is unpredictable → confirm the arrangement and fee before dispatch |
| 57–68 | `problem5` | It can feel overwhelming → concepts, measurements, made-to-fit, *where the service is available* |
| 68–90 | `audiences` | The four groups the document names, built as a list |
| 90–97 | `rangeline` | "From kitchen essentials and fitted cabinets to bedroom furniture, home décor, electronics, fabrics and fashion." |
| 97–109 | `categories` | **61** categories, with all 61 real names as a wall |
| 109–127 | `products` | The six real published products, 3s each, with their real prices |
| 127–149 | `pairs` | The comparison table — six frustrations struck through and answered |
| 149–162 | `vision` | The five thoughts the document wants customers to have |
| 162–169 | `caveat` | "These are promises to build and deliver. Not claims that everything is already perfect." |
| 169–175 | `promise` | "Make it easier to create a home that feels like you." |
| 175–180 | `lockup` | The mark on a cream tile, the wordmark, "Make yourself at home." |

## Three things the film refuses to soften

**The caveat is a beat.** The document says of its own comparison table: *"These
are the promises Unique Kitchen should build and consistently deliver, not
claims that every operational capability is already perfect."* A film that
showed the six promises and dropped that line would be doing precisely what the
document warns against, so it gets seven seconds, set smaller than everything
around it.

**The delivery fee is on screen.** The document is emphatic that the fee is
confirmed separately after the order and "must never be falsely advertised as
free". That sentence is in problem 3 rather than quietly omitted.

**"Where the service is available"** stays attached to the made-to-fit kitchen
promise, because the document attaches it.

Separately, the `61 categories` figure is a database fact (the `categories`
table has 61 rows), not a claim that all 61 are stocked — only five currently
hold a published product. The six products shown are the real published
catalogue with their real prices.

## What was filtered out of the source

The pasted document carried artifacts from wherever it was copied, and none of
it is brand copy or appears in the film: page titles ("Massachusetts – Building
Permits: Costs, Risks & Steps 2026", "Luxury Lagos Apartment with 3 Bedrooms",
"Interior Decoration In Lagos…"), image alt-text ("Supply Master, Accra,
Ghana", "Customized Kitchen Wooden Furniture | LovelyHome", "Siiqo |
All-in-One Commerce Trust Platform Nigeria"), citation stubs ("Nairametrics
+2", "DHL +1") and a stray "10". Recorded in `src/manifesto/copy.ts` so the
omission is a decision on the record rather than an accident.

## One ink, one ground

Orange is the ground for all three minutes, which settles the type colour by
arithmetic rather than taste: forest `#12352A` reads **6.03:1** on it and cream
`#F4EFE6` reads **1.94:1**. Cream could not set a single word, so the entire
film is one ink on one ground, and hierarchy comes from size, weight and timing
instead of colour — which is why it reads like a printed manifesto.

Product photographs and the mark both sit on cream tiles: the images were shot
on light backgrounds and would read as cut-outs against orange, and the mark's
own tile is orange and would dissolve into the field.

Motion is calm and editorial — masked rises and drawn rules — deliberately
unlike the hard cuts of the amber film, so the two are not mistaken for each
other.

## Rendering

```bash
pnpm manifesto:render     # 1920x1080, 5400 frames
node scripts/contact-sheet.mjs Manifesto16x9 120,660,2640,3210,3360,5370
```

`ManifestoVertical` (1080×1920) is registered but **not laid out for vertical**:
the composition is a left-aligned 16:9 grid, so in a portrait frame the type
sits small against a lot of empty ground. It needs its own layout pass before
it is worth rendering.

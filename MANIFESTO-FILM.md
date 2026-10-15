# Home. Living. Fashion. More. — positioning film

45 seconds, 1920×1080 @ 30fps. Orange `#FB9600` throughout, as specified.

Built from the Unique Kitchen positioning document. Not an advert: it has no
price, no product and no call to action. It says what the business is for.

## The structure is the document's own

| s | beat | on screen |
|---|---|---|
| 0–4.5 | `open` | UNIQUE KITCHEN / **Home. Living. Fashion. More.** |
| 4.5–9 | `problem` | "A bed from one seller. Curtains from another. Utensils from the market. **Electronics somewhere else.**" |
| 9–33 | `pairs` | The comparison table, six frustrations struck through and answered, 4s each |
| 33–38 | `caveat` | "These are promises to build and deliver. Not claims that everything is already perfect." |
| 38–41.5 | `promise` | "Make it easier to create a home that feels like you." |
| 41.5–45 | `lockup` | The mark on a cream tile, the wordmark, "Make yourself at home." |

The six pairs are quoted verbatim from the document's table — frustration on the
left, the stated intended response on the right.

## The caveat is a beat, not a footnote I dropped

The source document says, of its own comparison table: *"These are the promises
Unique Kitchen should build and consistently deliver, not claims that every
operational capability is already perfect."*

A positioning film that showed the six promises and quietly omitted that line
would be doing precisely what the document warns against, so it has five
seconds of its own, set smaller than everything around it. Understated is the
point — a brand that admits what it has not finished yet is making a stronger
claim than one that does not.

The document is also explicit that the delivery fee is confirmed separately
after the order and "must never be falsely advertised as free". Nothing in this
film says or implies free delivery; the response line is the document's own
"Clear naira prices and honest delivery terms".

## What was filtered out of the source

The pasted document carried artifacts from wherever it was copied, and none of
it is brand copy or appears in the film: page titles ("Massachusetts – Building
Permits: Costs, Risks & Steps 2026", "Luxury Lagos Apartment with 3 Bedrooms",
"Interior Decoration In Lagos…"), image alt-text ("Supply Master, Accra,
Ghana", "Customized Kitchen Wooden Furniture | LovelyHome", "Siiqo | All-in-One
Commerce Trust Platform Nigeria"), citation stubs ("Nairametrics +2", "DHL +1")
and a stray "10". Recorded in `src/manifesto/copy.ts` so the omission is a
decision on the record rather than an accident.

## One ink, one ground

Orange is the ground for all 45 seconds, which settles the type colour by
arithmetic rather than taste: forest `#12352A` reads **6.03:1** on it and cream
`#F4EFE6` reads **1.94:1**. So cream could not set a single word, and the entire
film is one ink on one ground. Hierarchy comes from size, weight and timing
instead of colour — which is why it looks like a printed manifesto.

The mark keeps a cream tile on the end card: its own tile is orange, so dropped
straight onto this ground it would dissolve into the field.

Motion is calm and editorial — masked rises and drawn rules — deliberately
unlike the hard cuts of the amber film, so the two are not mistaken for each
other.

## Rendering

```bash
pnpm manifesto:render     # 1920x1080 master
node scripts/contact-sheet.mjs Manifesto16x9 120,255,380,500,620,1130
```

`ManifestoVertical` (1080×1920) is registered but **not yet laid out for
vertical**: the composition is left-aligned on a 16:9 grid, so in a portrait
frame the type sits small against a lot of empty ground. It needs its own
layout pass before it is worth rendering.

# Unique Kitchen — Cinematic Launch Trailer

A standalone Remotion project for a 30-second brand trailer in two compositions:

- **Landscape:** 1920×1080, 30 fps, 900 frames.
- **Vertical:** 1080×1920, 30 fps, 900 frames.

Brand direction: premium editorial, warm cream and ink, signature orange `#FB9600`, bold kinetic typography, product-category cards, and a stylized shopping-app moment. The artwork is generated from React/CSS/SVG-like primitives; it does not pretend to show live storefront screenshots or real product photography.

## Render locally

Requires Node.js 20.9+ and npm access.

```bash
cd remotion/unique-kitchen-launch
npm install
npm run studio
npm run render:all
```

MP4 outputs are written to `out/unique-kitchen-launch-landscape.mp4` and `out/unique-kitchen-launch-vertical.mp4`. Rendering is not considered complete until both files exist and play successfully.

## Hausa voice-over

The project includes the spoken script below, but no recorded or synthesized voice file is committed. This keeps the video honest: a Hausa voice-over must be generated/recorded and reviewed by a fluent speaker before the final campaign render.

**Hausa draft (Latin script):**

> Ka gano abin da ya dace da rayuwarka. Daga kayan gida zuwa salo da abubuwan yau da kullum, Unique Kitchen ta haɗa maka zaɓi iri-iri a wuri guda. Ka bincika, ka zaɓa, ka more. Unique Kitchen — duk abin da kake so, a wuri guda.

**English sense:**

> Discover what fits your life. From home essentials to style and everyday finds, Unique Kitchen brings a variety of choices together in one place. Explore, choose, and enjoy. Unique Kitchen — the things you love, all in one place.

The Hausa wording is a creative draft, not a certified translation. Have a native Hausa voice artist review pronunciation, regional phrasing, and timing. Record a 30-second mono WAV (48 kHz recommended) as `public/audio/hausa-voiceover.wav`, then wire it into the final composition with Remotion's `Audio` component before the voice-over render. Do not ship a silent or placeholder file as narrated audio.

## Current verification

This commit adds project source files only. It has **not** been installed, typechecked, previewed, rendered, or audio-reviewed in this environment. Run the commands above on the VPS and verify both MP4s before treating the trailer as delivered.
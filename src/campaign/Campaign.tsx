import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {CREAM, FOREST, FOREST_DEEP} from './palette';
import {CAPTIONS, FPS, captionAt, scene, sceneProgress, sec} from './beats';
import {PRODUCTS} from './products.generated';
import {Caption} from './components/Caption';
import {Room} from './components/Room';
import {ProductCard} from './components/ProductCard';
import {PhoneFrame} from './components/PhoneFrame';
import {EndCard} from './components/EndCard';
import {ease} from '../brand/easing';
import {Landscape} from './Landscape';

export type CampaignFormat = 'vertical' | 'landscape';

/*
 * "A Home That Feels Like You" — 60s.
 *
 * Vertical is the master, because this is made for Reels, TikTok, Shorts and
 * WhatsApp Status. The landscape version re-composes rather than stretches.
 *
 * Safe areas matter more than symmetry here: platform chrome eats the top and
 * bottom of a 9:16 frame, so captions sit above the lower band and nothing
 * important goes near the edges.
 */
const LAYOUT = {
  vertical: {scale: 1, pad: 110, captionBottom: 330, iconSize: 420, phoneW: 560, productTop: 0.08},
  landscape: {scale: 0.78, pad: 120, captionBottom: 120, iconSize: 300, phoneW: 420, productTop: 0},
} as const;

export const Campaign: React.FC<{format: CampaignFormat}> = ({format}) => {
  // Landscape is a separate edit, not a re-flow of the vertical one.
  if (format === 'landscape') return <Landscape />;
  const frame = useCurrentFrame();
  const {width, height} = useVideoConfig();
  const L = LAYOUT[format];
  const s = L.scale;

  const feeling = sceneProgress(frame, 'feeling');
  const sketch = sceneProgress(frame, 'sketch');
  const payoff = sceneProgress(frame, 'payoff');
  const store = sceneProgress(frame, 'store');
  const endcard = sceneProgress(frame, 'endcard');

  const t = frame / FPS;
  const inScene = (id: string) => {
    const sc = scene(id);
    return t >= sc.from && t < sc.to;
  };

  // The room carries scenes 1, 2 and 4. One continuous illustration rather
  // than three separate looks.
  const roomVisible = inScene('feeling') || inScene('sketch') || inScene('payoff');
  const shell = inScene('feeling') ? interpolate(feeling, [0, 0.55], [0, 1], {easing: ease.out, extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}) : 1;
  const draw = inScene('sketch') ? sketch : inScene('payoff') ? 1 : 0;
  const fill = inScene('payoff')
    ? interpolate(payoff, [0, 0.3], [0.35, 1], {easing: ease.out, extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})
    : inScene('sketch')
      ? interpolate(sketch, [0.6, 1], [0, 0.35], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})
      : 0;
  const light = inScene('payoff')
    ? interpolate(payoff, [0, 0.45], [0.25, 1], {easing: ease.out, extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})
    : inScene('sketch')
      ? interpolate(sketch, [0.3, 1], [0, 0.25], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})
      : 0.06;
  const roomPush = inScene('payoff') ? interpolate(payoff, [0, 1], [1, 1.07], {easing: ease.inOut}) : 1.0;

  // Scene 3: six real products, one at a time, on a rhythm.
  const products = scene('products');
  const perProduct = products.durationInFrames / PRODUCTS.length;
  const productIndex = Math.min(PRODUCTS.length - 1, Math.floor((frame - products.fromFrame) / perProduct));
  const productP = ((frame - products.fromFrame) % perProduct) / perProduct;

  const caption = captionAt(frame);
  const captionLocal = caption ? frame - sec(caption.from) : 0;
  const captionLen = caption ? sec(caption.to) - sec(caption.from) : 1;
  const captionOnDark = !inScene('products') || true;

  return (
    <AbsoluteFill style={{backgroundColor: FOREST}}>
      {roomVisible ? (
        <AbsoluteFill style={{transform: `scale(${roomPush})`}}>
          <Room shell={shell} draw={draw} fill={fill} light={light} />
        </AbsoluteFill>
      ) : null}

      {inScene('products') ? (
        <AbsoluteFill style={{backgroundColor: FOREST_DEEP}}>
          <AbsoluteFill
            style={{
              justifyContent: 'center',
              alignItems: format === 'vertical' ? 'center' : 'center',
              paddingLeft: L.pad,
              paddingRight: L.pad,
              paddingBottom: L.captionBottom + 120 * s,
            }}
          >
            <ProductCard product={PRODUCTS[productIndex]!} p={productP} scale={s} />
          </AbsoluteFill>
        </AbsoluteFill>
      ) : null}

      {inScene('store') ? (
        <AbsoluteFill style={{backgroundColor: FOREST_DEEP}}>
          <AbsoluteFill style={{justifyContent: 'center', alignItems: 'center', paddingBottom: L.captionBottom + 170 * s}}>
            {/*
              * First the home page, then the shop page. Both are real captures;
              * the pan stays above the product grid, which is entirely badged
              * "Sold out" at the moment.
              */}
            {/*
              * The home page only, panned from the hero through the trust row
              * to the departments. The shop grid is deliberately not shown:
              * every product on it is badged "Sold out" right now, and an
              * advert that parades that is no use to anyone — while faking
              * stock would be worse. The pan is capped at 1350px for the same
              * reason: past roughly 2100px the "Customer picks" rail comes
              * into frame, and every card in it is sold out too. Raise the cap
              * once the catalogue is restocked.
              */}
            <PhoneFrame
              shot="home-full"
              offsetY={interpolate(store, [0.04, 0.96], [0, 1350], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})}
              width={L.phoneW}
              height={L.phoneW * 2.16}
            />
          </AbsoluteFill>
        </AbsoluteFill>
      ) : null}

      {inScene('endcard') ? (
        <AbsoluteFill style={{backgroundColor: FOREST}}>
          <AbsoluteFill style={{justifyContent: 'center', alignItems: 'center', padding: L.pad}}>
            <EndCard p={endcard} scale={s} iconSize={L.iconSize} />
          </AbsoluteFill>
        </AbsoluteFill>
      ) : null}

      {/* Captions last, so they sit over every scene. */}
      {caption && !inScene('endcard') ? (
        <AbsoluteFill style={{justifyContent: 'flex-end', alignItems: 'center', paddingBottom: L.captionBottom, paddingLeft: L.pad, paddingRight: L.pad}}>
          <Caption text={caption.text} localFrame={captionLocal} outFrames={captionLen} scale={s} onDark={captionOnDark} />
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  );
};

export const CAPTION_COUNT = CAPTIONS.length;
export const CAMPAIGN_CREAM = CREAM;

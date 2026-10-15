import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {FOREST, FOREST_DEEP} from './palette';
import {FPS, captionAt, scene, sceneProgress, sec} from './beats';
import {PRODUCTS} from './products.generated';
import {Caption} from './components/Caption';
import {Room} from './components/Room';
import {ProductCard} from './components/ProductCard';
import {PhoneFrame} from './components/PhoneFrame';
import {EndCard} from './components/EndCard';
import {ease} from '../brand/easing';

/*
 * The 16:9 adaptation, re-composed rather than stretched.
 *
 * A straight layout swap does not work: the room is drawn on a 1080x1920
 * viewBox, so in a landscape frame `slice` crops it to a narrow vertical strip
 * and the caption lands across the furniture. So landscape is a genuine
 * two-column edit — text left, picture right — and the room keeps its own
 * portrait aspect inside the right column instead of being cropped.
 */
export const Landscape: React.FC = () => {
  const frame = useCurrentFrame();
  const {width, height} = useVideoConfig();
  const s = 0.72;

  const t = frame / FPS;
  const inScene = (id: string) => {
    const sc = scene(id);
    return t >= sc.from && t < sc.to;
  };

  const feeling = sceneProgress(frame, 'feeling');
  const sketch = sceneProgress(frame, 'sketch');
  const payoff = sceneProgress(frame, 'payoff');
  const store = sceneProgress(frame, 'store');
  const endcard = sceneProgress(frame, 'endcard');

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

  const products = scene('products');
  const perProduct = products.durationInFrames / PRODUCTS.length;
  const productIndex = Math.min(PRODUCTS.length - 1, Math.floor((frame - products.fromFrame) / perProduct));
  const productP = ((frame - products.fromFrame) % perProduct) / perProduct;

  const caption = captionAt(frame);
  const captionLocal = caption ? frame - sec(caption.from) : 0;
  const captionLen = caption ? sec(caption.to) - sec(caption.from) : 1;

  // The room keeps its portrait aspect inside the right column.
  const roomW = height * (1080 / 1920);

  if (inScene('endcard')) {
    return (
      <AbsoluteFill style={{backgroundColor: FOREST, justifyContent: 'center', alignItems: 'center', padding: 90}}>
        <EndCard p={endcard} scale={s} iconSize={300} />
      </AbsoluteFill>
    );
  }

  const visual = () => {
    if (roomVisible) {
      return (
        <div style={{width: roomW, height, position: 'relative', overflow: 'hidden'}}>
          <Room shell={shell} draw={draw} fill={fill} light={light} />
        </div>
      );
    }
    if (inScene('products')) {
      return <ProductCard product={PRODUCTS[productIndex]!} p={productP} scale={s * 0.78} />;
    }
    if (inScene('store')) {
      return (
        <PhoneFrame
          shot="home-full"
          offsetY={interpolate(store, [0.04, 0.96], [0, 1350], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})}
          width={330}
          height={330 * 2.16}
        />
      );
    }
    return null;
  };

  return (
    <AbsoluteFill style={{backgroundColor: inScene('products') || inScene('store') ? FOREST_DEEP : FOREST}}>
      <AbsoluteFill style={{flexDirection: 'row', alignItems: 'center'}}>
        <div style={{flex: '0 0 46%', paddingLeft: 110, paddingRight: 60, display: 'flex', justifyContent: 'flex-start'}}>
          {caption ? (
            <div style={{textAlign: 'left'}}>
              <Caption text={caption.text} localFrame={captionLocal} outFrames={captionLen} scale={s} onDark />
            </div>
          ) : null}
        </div>
        <div style={{flex: '1 1 auto', display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%'}}>
          {visual()}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

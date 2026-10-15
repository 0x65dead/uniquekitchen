import React from 'react';
import {AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig} from 'remotion';
import {CREAM, FOREST, FOREST_DEEP} from './palette';
import {FPS} from './beats';
import {PRODUCTS} from './products.generated';
import {ProductCard} from './components/ProductCard';
import {EndCard} from './components/EndCard';
import {SANS} from '../brand/type';
import {ease} from '../brand/easing';

/*
 * The reusable short-ad template: a 15s category spot generated from the same
 * approved product data as the master film.
 *
 * Render a category version by overriding the prop, no code change:
 *   pnpm exec remotion render CampaignShort out/campaign/short-dining.mp4 \
 *     --props='{"category":"Dining"}' --concurrency=2
 *
 * If a category has no published products it falls back to the whole
 * catalogue rather than rendering an empty ad.
 */
export const SHORT_SECONDS = 15;

export const Short: React.FC<{category: string}> = ({category}) => {
  const frame = useCurrentFrame();
  const {width} = useVideoConfig();
  const s = width / 1080;

  const picked = PRODUCTS.filter((p) => p.category === category);
  const items = picked.length > 0 ? picked : PRODUCTS;

  const titleEnd = Math.round(2 * FPS);
  const endStart = Math.round(11 * FPS);
  const perItem = (endStart - titleEnd) / items.length;
  const index = Math.min(items.length - 1, Math.floor((frame - titleEnd) / perItem));
  const itemP = ((frame - titleEnd) % perItem) / perItem;

  if (frame < titleEnd) {
    const p = interpolate(frame, [0, titleEnd * 0.6], [0, 1], {easing: ease.out, extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
    return (
      <AbsoluteFill style={{backgroundColor: FOREST, justifyContent: 'center', alignItems: 'center', padding: 110 * s}}>
        <div style={{opacity: p, textAlign: 'center', fontFamily: SANS, fontWeight: 800, fontSize: 92 * s, color: CREAM, letterSpacing: '-0.03em'}}>
          {picked.length > 0 ? category : 'Shop the home'}
        </div>
      </AbsoluteFill>
    );
  }
  if (frame < endStart) {
    return (
      <AbsoluteFill style={{backgroundColor: FOREST_DEEP, justifyContent: 'center', alignItems: 'center', padding: 110 * s}}>
        <ProductCard product={items[index]!} p={itemP} scale={s} />
      </AbsoluteFill>
    );
  }
  const p = interpolate(frame, [endStart, endStart + 2 * FPS], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  return (
    <AbsoluteFill style={{backgroundColor: FOREST, justifyContent: 'center', alignItems: 'center', padding: 110 * s}}>
      <EndCard p={p} scale={s} iconSize={360 * s} />
    </AbsoluteFill>
  );
};

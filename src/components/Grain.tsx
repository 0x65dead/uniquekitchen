import React from 'react';
import {useCurrentFrame} from 'remotion';
import {noise2D} from '@remotion/noise';

/*
 * A 180px noise tile, generated once per render page and then slid around.
 * Per-pixel noise every frame at 1080p would cost more than the whole rest of
 * the film; a moving tile is indistinguishable at 5% opacity.
 */
const TILE = 180;
let cached: string | null = null;

const tile = () => {
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = TILE;
  canvas.height = TILE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No 2d context for the grain tile');
  const image = ctx.createImageData(TILE, TILE);
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const level = 128 + noise2D('uk-grain', x / 5.5, y / 5.5) * 44;
      const i = (y * TILE + x) * 4;
      image.data[i] = level;
      image.data[i + 1] = level;
      image.data[i + 2] = level;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  cached = canvas.toDataURL('image/png');
  return cached;
};

export const Grain: React.FC<{opacity?: number}> = ({opacity = 0.055}) => {
  const frame = useCurrentFrame();
  // Coprime strides so the tile never visibly repeats its path.
  const x = (frame * 37) % TILE;
  const y = (frame * 23) % TILE;
  return (
    <div
      style={{
        position: 'absolute',
        inset: -TILE,
        backgroundImage: `url(${tile()})`,
        backgroundRepeat: 'repeat',
        backgroundPosition: `${x}px ${y}px`,
        mixBlendMode: 'overlay',
        opacity,
        pointerEvents: 'none',
      }}
    />
  );
};

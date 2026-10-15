import React from 'react';
import {Img, interpolate, staticFile} from 'remotion';
import {CREAM_WARM, FOREST, ORANGE} from '../palette';
import {SANS} from '../../brand/type';
import {ease} from '../../brand/easing';
import type {CampaignProduct} from '../products.generated';

const naira = (n: number) => `₦${n.toLocaleString('en-US')}`;

/*
 * A real catalogue product: the image actually linked to it in product_media,
 * its real price and its real category. The price is set in FOREST, never
 * orange — orange on cream measures 1.94:1 and is unreadable.
 */
export const ProductCard: React.FC<{
  product: CampaignProduct;
  p: number;
  scale: number;
}> = ({product, p, scale}) => {
  const rise = interpolate(p, [0, 0.22], [34, 0], {easing: ease.emphasised, extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const fade = interpolate(p, [0, 0.16, 0.9, 1], [0, 1, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const zoom = interpolate(p, [0, 1], [1.04, 1.1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const rule = interpolate(p, [0.2, 0.6], [0, 1], {easing: ease.out, extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});

  return (
    <div style={{opacity: fade, transform: `translateY(${rise}px)`, display: 'grid', gap: 34 * scale, justifyItems: 'start'}}>
      <div
        style={{
          width: 840 * scale,
          // Landscape products get a card the shape of the photograph rather
          // than a square with cream bands above and below it.
          height: (product.fit === 'contain' ? Math.min(840, 840 / product.aspect) : 840) * scale,
          borderRadius: 26 * scale,
          overflow: 'hidden',
          background: CREAM_WARM,
          boxShadow: '0 40px 90px rgba(5,18,13,0.42)',
        }}
      >
        <Img
          src={staticFile(product.image)}
          style={{width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${product.aspect > 1.2 ? 1 : zoom})`}}
        />
      </div>
      <div style={{display: 'grid', gap: 10 * scale}}>
        <div style={{fontFamily: SANS, fontSize: 26 * scale, fontWeight: 650, letterSpacing: '0.18em', textTransform: 'uppercase', color: CREAM_WARM, opacity: 0.72}}>
          {product.category}
        </div>
        <div style={{fontFamily: SANS, fontSize: 58 * scale, fontWeight: 700, color: CREAM_WARM, letterSpacing: '-0.02em'}}>
          {product.name}
        </div>
        <div style={{width: 120 * scale * rule, height: 4 * scale, background: ORANGE, borderRadius: 2}} />
        <div style={{fontFamily: SANS, fontSize: 72 * scale, fontWeight: 800, color: CREAM_WARM, letterSpacing: '-0.03em'}}>
          {naira(product.naira)}
        </div>
      </div>
    </div>
  );
};

export const FOREST_BG = FOREST;

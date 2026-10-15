import React from 'react';
import {Img, interpolate, staticFile} from 'remotion';
import {CREAM, FOREST} from '../../campaign/palette';
import {SANS} from '../../brand/type';
import {ease} from '../../brand/easing';
import type {CampaignProduct} from '../../campaign/products.generated';

const naira = (n: number) => `₦${n.toLocaleString('en-US')}`;

/*
 * A real catalogue product on the orange ground. The photograph sits on a cream
 * tile because the images were shot on light backgrounds and read as cut-outs
 * against orange otherwise; the type stays forest, the only ink that passes on
 * this ground.
 */
export const Shelf: React.FC<{product: CampaignProduct; p: number; scale: number}> = ({product, p, scale}) => {
  const rise = interpolate(p, [0, 0.26], [30, 0], {easing: ease.emphasised, extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const fade = interpolate(p, [0, 0.2, 0.88, 1], [0, 1, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const h = product.aspect > 1.2 ? Math.min(560, 560 / product.aspect) : 560;

  return (
    <div style={{opacity: fade, transform: `translateY(${rise}px)`, display: 'flex', alignItems: 'center', gap: 64 * scale}}>
      <div style={{background: CREAM, padding: 20 * scale, borderRadius: 22 * scale, boxShadow: '0 26px 60px rgba(18,53,42,0.26)'}}>
        <Img
          src={staticFile(product.image)}
          style={{width: 560 * scale, height: h * scale, objectFit: 'cover', borderRadius: 12 * scale, display: 'block'}}
        />
      </div>
      <div style={{display: 'grid', gap: 12 * scale}}>
        <div style={{fontFamily: SANS, fontSize: 24 * scale, fontWeight: 700, letterSpacing: '0.2em', textTransform: 'uppercase', color: FOREST, opacity: 0.72}}>
          {product.category}
        </div>
        <div style={{fontFamily: SANS, fontSize: 62 * scale, fontWeight: 800, color: FOREST, letterSpacing: '-0.03em', maxWidth: 620 * scale, lineHeight: 1.04}}>
          {product.name}
        </div>
        <div style={{fontFamily: SANS, fontSize: 52 * scale, fontWeight: 700, color: FOREST, opacity: 0.9}}>
          {naira(product.naira)}
        </div>
      </div>
    </div>
  );
};

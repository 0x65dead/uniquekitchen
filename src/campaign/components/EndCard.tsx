import React from 'react';
import {Img, interpolate, staticFile} from 'remotion';
import {CREAM, FOREST, ORANGE} from '../palette';
import {DISPLAY, SANS} from '../../brand/type';
import {ease} from '../../brand/easing';
import {CAMPAIGN} from '../copy';

/*
 * Forest end card. The mark is the approved app icon from public/brand on
 * main, with its white corners already masked off.
 *
 * The call to action is "Explore the collection" rather than "Shop now",
 * because at build time every published product had zero sellable stock and
 * sending people to buy something they cannot buy is not a campaign, it is a
 * complaint.
 */
export const EndCard: React.FC<{p: number; scale: number; iconSize: number}> = ({p, scale, iconSize}) => {
  const land = interpolate(p, [0, 0.18], [0, 1], {easing: ease.out, extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const name = interpolate(p, [0.12, 0.34], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const line = interpolate(p, [0.24, 0.46], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const cta = interpolate(p, [0.4, 0.62], [0, 1], {easing: ease.emphasised, extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});

  return (
    <div style={{display: 'grid', justifyItems: 'center', gap: 36 * scale}}>
      <Img
        src={staticFile('brand/closing-icon.png')}
        style={{width: iconSize, opacity: land, transform: `scale(${0.94 + 0.06 * land})`}}
      />
      <div style={{opacity: name, fontFamily: SANS, fontSize: 72 * scale, fontWeight: 800, color: CREAM, letterSpacing: '-0.03em'}}>
        {CAMPAIGN.brand}
      </div>
      <div style={{fontFamily: DISPLAY, fontSize: 52 * scale, fontWeight: 400, color: CREAM, opacity: line * 0.92}}>
        {CAMPAIGN.line}
      </div>
      <div
        style={{
          opacity: cta,
          transform: `translateY(${(1 - cta) * 16 * scale}px)`,
          background: ORANGE,
          color: FOREST,
          fontFamily: SANS,
          fontWeight: 800,
          fontSize: 40 * scale,
          letterSpacing: '0.01em',
          padding: `${24 * scale}px ${54 * scale}px`,
          borderRadius: 999,
          marginTop: 10 * scale,
        }}
      >
        {CAMPAIGN.cta}
      </div>
      <div style={{opacity: cta * 0.78, fontFamily: SANS, fontSize: 32 * scale, fontWeight: 600, color: CREAM, letterSpacing: '0.04em'}}>
        {CAMPAIGN.url}
      </div>
    </div>
  );
};

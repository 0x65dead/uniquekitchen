import React from 'react';
import {interpolate} from 'remotion';
import {color} from '../brand/tokens';
import {COPY} from '../brand/copy';
import {Display} from '../brand/type';
import {ease} from '../brand/easing';
import {MaskedRise} from '../components/MaskedRise';

/*
 * On chalk, in words only.
 *
 * An oversized ₦ was the obvious move and it is not available: both brand
 * woff2 subsets stop at U+20AC (euro) and omit U+20A6, so the glyph fell back
 * to a system serif sitting next to Fraunces. The line already says "naira".
 */
export const Naira: React.FC<{progress: number; scale: number}> = ({progress, scale}) => {
  const rise = interpolate(progress, [0.06, 0.44], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const rule = interpolate(progress, [0.3, 0.76], [0, 1], {
    easing: ease.out,
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const out = interpolate(progress, [0.9, 1], [1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});

  return (
    <div style={{opacity: out, display: 'grid', justifyItems: 'center', gap: 34 * scale}}>
      <div style={{width: 300 * scale * rule, height: 2, background: color.brass}} />
      <MaskedRise progress={rise}>
        <Display color={color.ink} size="display2" scale={scale * 1.18} weight={420} style={{textAlign: 'center'}}>
          {COPY.naira.text}
        </Display>
      </MaskedRise>
    </div>
  );
};

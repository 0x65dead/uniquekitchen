import React from 'react';
import {Img, interpolate, staticFile} from 'remotion';
import {color} from '../brand/tokens';
import {COPY} from '../brand/copy';
import {Display} from '../brand/type';
import {ease} from '../brand/easing';

/*
 * Wordmark only. No URL was supplied for the end card, and inventing one — or
 * ending a brand film on a *.vercel.app preview host — would be worse than
 * closing on the name.
 */
export const Lockup: React.FC<{progress: number; scale: number}> = ({progress, scale}) => {
  const markIn = interpolate(progress, [0, 0.42], [0, 1], {
    easing: ease.emphasised,
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const settle = interpolate(markIn, [0, 1], [0.94, 1]);
  const word = interpolate(progress, [0.26, 0.66], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const rule = interpolate(progress, [0.4, 0.86], [0, 1], {easing: ease.out, extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});

  return (
    <div style={{display: 'grid', justifyItems: 'center', gap: 28 * scale}}>
      <Img
        src={staticFile('brand/mark-h120.png')}
        style={{height: 196 * scale, transform: `scale(${settle})`, opacity: markIn}}
      />
      <div style={{opacity: word}}>
        <Display color={color.ink} size="display2" scale={scale * 1.1} weight={460} style={{letterSpacing: '-0.015em'}}>
          {COPY.wordmark.text}
        </Display>
      </div>
      <div style={{width: 160 * scale * rule, height: 2, background: color.brass}} />
    </div>
  );
};

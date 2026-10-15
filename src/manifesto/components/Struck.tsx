import React from 'react';
import {interpolate} from 'remotion';
import {FOREST} from '../../campaign/palette';
import {SANS} from '../../brand/type';
import {ease} from '../../brand/easing';

/*
 * The frustration, crossed out. The rule draws through the words rather than
 * appearing already there, which is the whole point of the device: you read
 * the problem, then watch it get struck.
 */
export const Struck: React.FC<{text: string; p: number; scale: number}> = ({text, p, scale}) => {
  const appear = interpolate(p, [0, 0.18], [0, 1], {easing: ease.out, extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const strike = interpolate(p, [0.22, 0.46], [0, 1], {easing: ease.emphasised, extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  return (
    <div style={{position: 'relative', display: 'inline-block', opacity: appear}}>
      <div style={{fontFamily: SANS, fontSize: 46 * scale, fontWeight: 600, color: FOREST, opacity: 0.82, letterSpacing: '-0.01em'}}>
        {text}
      </div>
      <div
        style={{
          position: 'absolute',
          left: 0,
          top: '52%',
          height: 4 * scale,
          width: `${strike * 100}%`,
          background: FOREST,
          borderRadius: 2,
        }}
      />
    </div>
  );
};

import React from 'react';
import {interpolate} from 'remotion';
import {color} from '../brand/tokens';
import {COPY} from '../brand/copy';
import {Display} from '../brand/type';
import {MaskedRise} from '../components/MaskedRise';

/*
 * Sits on the forest ground inside the room, so the foreground comes from the
 * onDark trio — not chalk, which tokens.css warns reads at 2.9:1 there.
 *
 * The second line separates by weight and by onDarkAccent, not by italics:
 * the shipped Fraunces subset is roman only, so fontStyle:'italic' would be a
 * browser-synthesised slant, which is exactly the tell of a cheap film.
 */
export const Headline: React.FC<{progress: number; scale: number}> = ({progress, scale}) => {
  const a = interpolate(progress, [0.02, 0.32], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const b = interpolate(progress, [0.14, 0.46], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const out = interpolate(progress, [0.88, 1], [1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});

  return (
    <div style={{opacity: out, display: 'grid', gap: 4 * scale}}>
      <MaskedRise progress={a}>
        <Display color={color.onDark} scale={scale} weight={380}>
          {COPY.headlineA.text}
        </Display>
      </MaskedRise>
      <MaskedRise progress={b}>
        <Display color={color.onDarkAccent} scale={scale} weight={620}>
          {COPY.headlineB.text}
        </Display>
      </MaskedRise>
    </div>
  );
};

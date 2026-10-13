import React from 'react';
import {interpolate} from 'remotion';
import {color} from '../brand/tokens';
import {COPY} from '../brand/copy';
import {Display, Label} from '../brand/type';
import {MaskedRise} from '../components/MaskedRise';

/** Restrained on purpose: this is an invitation, not a sales pitch. */
export const Fitted: React.FC<{progress: number; scale: number}> = ({progress, scale}) => {
  const q = interpolate(progress, [0.04, 0.38], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const a = interpolate(progress, [0.22, 0.6], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const out = interpolate(progress, [0.9, 1], [1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const bracket = {width: 2, height: 96 * scale, background: color.brass, opacity: q};

  return (
    <div style={{opacity: out, display: 'flex', alignItems: 'center', gap: 40 * scale}}>
      <div style={bracket} />
      <div style={{display: 'grid', gap: 18 * scale, justifyItems: 'center'}}>
        <MaskedRise progress={q}>
          <Display color={color.ink} size="display2" scale={scale} weight={420}>
            {COPY.fittedQ.text}
          </Display>
        </MaskedRise>
        <div style={{opacity: a}}>
          {/*
            * Sized up from the 24px `label` step. At 1080p that was ~17px of
            * cap height, which collapses to about 6px on a phone held at
            * 360dp — unreadable exactly where this film gets watched most.
            */}
          <Label color={color.inkMuted} scale={scale} size="body">
            {COPY.fittedA.text}
          </Label>
        </div>
      </div>
      <div style={bracket} />
    </div>
  );
};

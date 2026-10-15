import React from 'react';
import {interpolate} from 'remotion';
import {CREAM, FOREST} from '../palette';
import {DISPLAY} from '../../brand/type';
import {ease} from '../../brand/easing';

/*
 * Captions are not an accessibility afterthought here — they are the only
 * voice the film has. No voice-over could be generated (no licensed voice, no
 * API key), so the script is on screen, and the film has to play silently on a
 * phone in a feed. That is how most people will see it anyway.
 */
export const Caption: React.FC<{
  text: string;
  localFrame: number;
  outFrames: number;
  scale: number;
  onDark: boolean;
}> = ({text, localFrame, outFrames, scale, onDark}) => {
  const inP = interpolate(localFrame, [0, 9], [0, 1], {
    easing: ease.out,
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const outP = interpolate(localFrame, [outFrames - 7, outFrames], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  return (
    <div
      style={{
        opacity: Math.min(inP, outP),
        transform: `translateY(${(1 - inP) * 14 * scale}px)`,
        maxWidth: 880 * scale,
        textAlign: 'center',
        fontFamily: DISPLAY,
        fontSize: 52 * scale,
        lineHeight: 1.22,
        fontWeight: 420,
        letterSpacing: '-0.01em',
        color: onDark ? CREAM : FOREST,
        textShadow: onDark ? '0 2px 28px rgba(5,18,13,0.55)' : 'none',
      }}
    >
      {text}
    </div>
  );
};

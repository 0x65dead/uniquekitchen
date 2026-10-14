import React from 'react';
import {interpolate} from 'remotion';
import {ease} from '../../brand/easing';

/*
 * Type arrives by uncovering, not by sliding or fading. Seven frames at 60fps
 * is about 115ms — fast enough to read as a mechanism rather than a move,
 * which is the whole difference in register from film one.
 */
export const wipeAt = (framesInto: number, delay: number, duration = 7) =>
  interpolate(framesInto, [delay, delay + duration], [0, 1], {
    easing: ease.out,
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

export const Wipe: React.FC<{p: number; children: React.ReactNode}> = ({p, children}) => (
  <div style={{clipPath: `inset(0 ${(1 - p) * 100}% 0 0)`}}>{children}</div>
);

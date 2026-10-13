import React from 'react';
import {interpolate} from 'remotion';
import {ease} from '../brand/easing';

/*
 * Type that rises out from behind its own edge. The mask is what makes it read
 * as typesetting rather than as a div sliding up.
 */
export const MaskedRise: React.FC<{
  progress: number;
  children: React.ReactNode;
  distance?: number;
}> = ({progress, children, distance = 1.15}) => {
  const shift = interpolate(progress, [0, 1], [distance * 100, 0], {
    easing: ease.emphasised,
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  return (
    <div style={{overflow: 'hidden', paddingBottom: '0.08em'}}>
      <div style={{transform: `translateY(${shift}%)`}}>{children}</div>
    </div>
  );
};

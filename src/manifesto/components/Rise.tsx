import React from 'react';
import {interpolate} from 'remotion';
import {ease} from '../../brand/easing';

/** Type rising out from behind its own edge. */
export const Rise: React.FC<{p: number; children: React.ReactNode}> = ({p, children}) => {
  const shift = interpolate(p, [0, 1], [112, 0], {
    easing: ease.emphasised,
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  return (
    <div style={{overflow: 'hidden', paddingBottom: '0.1em'}}>
      <div style={{transform: `translateY(${shift}%)`}}>{children}</div>
    </div>
  );
};

import React from 'react';
import {interpolate} from 'remotion';
import {color} from '../brand/tokens';
import {ease} from '../brand/easing';

/*
 * The opening gesture: a brass hairline drawing itself across chalk. Brass is a
 * rule here, never text — tokens.css reserves #b08240 for exactly this, since
 * it is only 3.1:1 against the page.
 *
 * The leading edge fades from transparent rather than from brassSoft, which is
 * nearly invisible on chalk and made the whole gesture disappear.
 */
export const BrassRule: React.FC<{
  progress: number;
  width: number;
  top: number;
  thickness?: number;
}> = ({progress, width, top, thickness = 3}) => {
  const drawn = interpolate(progress, [0, 1], [0, width], {
    easing: ease.out,
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  return (
    <div
      style={{
        position: 'absolute',
        left: '50%',
        top,
        width: drawn,
        height: thickness,
        marginLeft: -drawn / 2,
        background: `linear-gradient(90deg, rgba(176,130,64,0) 0%, ${color.brass} 16%, ${color.brass} 84%, rgba(176,130,64,0) 100%)`,
        boxShadow: `0 0 22px rgba(176,130,64,0.35)`,
      }}
    />
  );
};

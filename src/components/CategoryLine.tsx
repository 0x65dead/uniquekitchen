import React from 'react';
import {interpolate} from 'remotion';
import {color} from '../brand/tokens';
import {ease} from '../brand/easing';
import {Display} from '../brand/type';

/*
 * A category, set as type with a brass lead-in rule — not as a white chip.
 * Chips read as website furniture; this is a film.
 *
 * It carries text, so it arrives on ease.emphasised: the product's own rule
 * forbids the spring curve under type, where the overshoot reads as a wobble.
 */
export const CategoryLine: React.FC<{
  label: string;
  progress: number;
  scale: number;
}> = ({label, progress, scale}) => {
  const lift = interpolate(progress, [0, 1], [26, 0], {
    easing: ease.emphasised,
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const opacity = interpolate(progress, [0, 0.42], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const rule = interpolate(progress, [0.08, 0.78], [0, 1], {
    easing: ease.out,
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 22 * scale,
        opacity,
        transform: `translateY(${lift}px)`,
      }}
    >
      <div style={{width: 58 * scale * rule, height: 2, background: color.brass, flex: '0 0 auto'}} />
      <Display size="title" weight={380} color={color.onDark} scale={scale} style={{whiteSpace: 'nowrap'}}>
        {label}
      </Display>
    </div>
  );
};

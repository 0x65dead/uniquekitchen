import React from 'react';
import {SANS} from '../../brand/type';

/*
 * Film two is set entirely in Figtree, heavy and uppercase, tracked tight.
 * Film one was Fraunces with optical refinement; this is the blunt instrument
 * on purpose — the two films should not be mistakable for one another.
 */
export const SIZES = {mega: 230, huge: 150, big: 104, mid: 76, small: 32, micro: 20} as const;

export const Big: React.FC<{
  children: React.ReactNode;
  size?: keyof typeof SIZES;
  weight?: number;
  color: string;
  scale: number;
  lower?: boolean;
  style?: React.CSSProperties;
}> = ({children, size = 'huge', weight = 900, color, scale, lower = false, style}) => (
  <div
    style={{
      fontFamily: SANS,
      fontSize: SIZES[size] * scale,
      fontWeight: weight,
      lineHeight: 0.94,
      letterSpacing: lower ? '-0.015em' : '-0.035em',
      textTransform: lower ? 'none' : 'uppercase',
      fontVariantNumeric: 'tabular-nums',
      color,
      ...style,
    }}
  >
    {children}
  </div>
);

export const Micro: React.FC<{children: React.ReactNode; color: string; scale: number}> = ({
  children,
  color,
  scale,
}) => (
  <div
    style={{
      fontFamily: SANS,
      fontSize: SIZES.micro * scale,
      fontWeight: 700,
      letterSpacing: '0.22em',
      textTransform: 'uppercase',
      color,
    }}
  >
    {children}
  </div>
);

import React from 'react';
import {interpolate} from 'remotion';
import {CATEGORIES} from '../brand/copy';
import {CategoryLine} from '../components/CategoryLine';

/*
 * The breadth of the marketplace, in the real category names from the database.
 * Staggered 5 frames (~83ms at 60fps), a touch slower than the product's 60ms
 * list entrance because film beats carry further than UI beats.
 */
const STAGGER = 5;

export const Breadth: React.FC<{
  frame: number;
  from: number;
  to: number;
  scale: number;
  columns: number;
}> = ({frame, from, to, scale, columns}) => {
  const out = interpolate(frame, [to - 50, to], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  return (
    <div
      style={{
        opacity: out,
        display: 'grid',
        gridTemplateColumns: `repeat(${columns}, auto)`,
        columnGap: 120 * scale,
        rowGap: 36 * scale,
        justifyContent: 'center',
      }}
    >
      {CATEGORIES.map((label, i) => (
        <CategoryLine
          key={label}
          label={label}
          scale={scale}
          progress={interpolate(frame, [from + i * STAGGER, from + i * STAGGER + 30], [0, 1], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
          })}
        />
      ))}
    </div>
  );
};

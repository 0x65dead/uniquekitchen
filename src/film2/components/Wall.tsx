import React from 'react';
import {SANS} from '../../brand/type';
import {CATEGORY_NAMES} from '../categories.generated';

/*
 * All sixty-one category names, as texture. The number on its own is a claim;
 * the wall is the evidence, and it is the real taxonomy rather than a
 * decorative word cloud.
 */
export const Wall: React.FC<{framesInto: number; color: string; scale: number; columns?: number}> = ({
  framesInto,
  color,
  scale,
  columns = 4,
}) => (
  <div
    style={{
      display: 'grid',
      gridTemplateColumns: `repeat(${columns}, 1fr)`,
      columnGap: 28 * scale,
      rowGap: 3 * scale,
    }}
  >
    {CATEGORY_NAMES.map((name, i) => (
      <div
        key={name}
        style={{
          fontFamily: SANS,
          fontSize: 21 * scale,
          fontWeight: 650,
          letterSpacing: '0.02em',
          color,
          opacity: framesInto >= 16 + i * 0.8 ? 1 : 0,
          whiteSpace: 'nowrap',
        }}
      >
        {name}
      </div>
    ))}
  </div>
);

import React from 'react';

/*
 * The twelve-column grid, left visible. Film one hid its structure under grain
 * and a vignette; this one admits it is typeset.
 */
export const Grid: React.FC<{color: string; columns?: number}> = ({color, columns = 12}) => (
  <div style={{position: 'absolute', inset: 0, pointerEvents: 'none'}}>
    {Array.from({length: columns - 1}, (_, i) => (
      <div
        key={i}
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: `${((i + 1) / columns) * 100}%`,
          width: 1,
          background: color,
        }}
      />
    ))}
    {[0.5].map((y) => (
      <div key={y} style={{position: 'absolute', left: 0, right: 0, top: `${y * 100}%`, height: 1, background: color}} />
    ))}
  </div>
);

import React from 'react';
import {Micro} from './Type2';

/*
 * A contact-strip along the foot: nine segments, one per beat, filling as the
 * film runs. It gives the cutting a visible pulse, which a film of hard cuts
 * needs or it just reads as a slideshow.
 */
export const Ticker: React.FC<{
  count: number;
  index: number;
  progress: number;
  label: string;
  color: string;
  dim: string;
  scale: number;
}> = ({count, index, progress, label, color, dim, scale}) => (
  <div
    style={{
      position: 'absolute',
      left: 120 * scale,
      right: 120 * scale,
      bottom: 72 * scale,
      display: 'grid',
      gap: 14 * scale,
    }}
  >
    <div style={{display: 'grid', gridTemplateColumns: `repeat(${count}, 1fr)`, gap: 8 * scale}}>
      {Array.from({length: count}, (_, i) => (
        <div key={i} style={{height: 4 * scale, background: dim, position: 'relative', overflow: 'hidden'}}>
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: color,
              transform: `scaleX(${i < index ? 1 : i === index ? progress : 0})`,
              transformOrigin: 'left',
            }}
          />
        </div>
      ))}
    </div>
    <div style={{display: 'flex', justifyContent: 'space-between'}}>
      <Micro color={color} scale={scale}>
        {label}
      </Micro>
      <Micro color={color} scale={scale}>
        {String(index + 1).padStart(2, '0')} / {String(count).padStart(2, '0')}
      </Micro>
    </div>
  </div>
);

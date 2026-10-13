import React from 'react';

/** Barely there. Enough to stop the corners competing with the centre. */
export const Vignette: React.FC<{strength?: number}> = ({strength = 0.26}) => (
  <div
    style={{
      position: 'absolute',
      inset: 0,
      background: `radial-gradient(120% 100% at 50% 45%, rgba(0,0,0,0) 48%, rgba(12,10,8,${strength}) 100%)`,
      pointerEvents: 'none',
    }}
  />
);

import React from 'react';
import {Img, staticFile} from 'remotion';

/*
 * The logo as shipped, not a redraw. Its own geometry is the film's set: a
 * brass "u" inside a green house, with a kitchen inside the letter's counter.
 *
 * ARCH is where that counter opening sits in the 1536x1024 artwork, as a
 * fraction of the image. The camera pushes at this point and the vector room's
 * arch is centred in frame, so the two silhouettes agree through the dissolve.
 */
export const ARCH = {x: 0.545, y: 0.5} as const;

export const Mark: React.FC<{
  opacity: number;
  scale: number;
  width?: number;
}> = ({opacity, scale, width = 1180}) => (
  <div
    style={{
      position: 'absolute',
      inset: 0,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      opacity,
    }}
  >
    <Img
      src={staticFile('brand/unique-kitchen-logo.png')}
      style={{
        width,
        // Push toward the letter's counter rather than the image centre.
        transform: `scale(${scale}) translate(${(0.5 - ARCH.x) * 100}%, ${(0.5 - ARCH.y) * 100}%)`,
        transformOrigin: 'center',
      }}
    />
  </div>
);

import React from 'react';
import {Img, staticFile} from 'remotion';
import {CREAM, FOREST_DEEP} from '../palette';

/*
 * A real capture of the live storefront, taken with Playwright at a 390x844
 * phone viewport. Not a mock-up and not a redraw.
 *
 * `offsetY` scrolls within the capture. It is used to stay on the parts of the
 * page that are accurate to show: every product in the shop grid is currently
 * badged "Sold out", and parading that in an advert would be a poor thing to
 * do to the business — while faking stock would be worse. So the film shows
 * the real page, framed above the grid.
 */
export const PhoneFrame: React.FC<{
  shot: 'home' | 'shop' | 'home-full';
  offsetY: number;
  width: number;
  height: number;
}> = ({shot, offsetY, width, height}) => (
  <div
    style={{
      width,
      height,
      borderRadius: width * 0.085,
      overflow: 'hidden',
      background: CREAM,
      border: `${Math.round(width * 0.016)}px solid ${FOREST_DEEP}`,
      boxShadow: '0 50px 120px rgba(5,18,13,0.55)',
      position: 'relative',
    }}
  >
    <Img
      src={staticFile(`campaign/shots/${shot}.png`)}
      style={{position: 'absolute', top: -offsetY, left: 0, width: '100%'}}
    />
  </div>
);

import React from 'react';
import {interpolate} from 'remotion';
import {CREAM, FOREST, FOREST_DEEP, ORANGE} from '../palette';
import {ease} from '../../brand/easing';

/*
 * The room is drawn, not photographed.
 *
 * The brief asks for a believable Nigerian home with a person in it. I have no
 * footage, no actors and no licensed library, and generating people would mean
 * exactly the AI faces and uncanny motion the brief forbids. So the film takes
 * the brief's own Scene 2 device — cream pencil lines resolving into an
 * interior — and makes it the visual language of the whole first half. It is
 * honestly an illustration, and it never pretends to be a photograph of
 * someone's home.
 *
 * `shell` draws the empty room, `draw` traces the furniture, `fill` resolves
 * the line work into solid shapes, `light` warms the window.
 */
const line = (p: number) => ({
  pathLength: 1,
  strokeDasharray: 1,
  strokeDashoffset: 1 - p,
}) as const;

export const Room: React.FC<{
  shell: number;
  draw: number;
  fill: number;
  light: number;
  scale?: number;
}> = ({shell, draw, fill, light}) => {
  const stroke = CREAM;
  const sw = 3.2;
  // Furniture traces in sequence rather than all at once.
  const stage = (i: number) => interpolate(draw, [i * 0.13, i * 0.13 + 0.42], [0, 1], {
    easing: ease.inOut,
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <svg viewBox="0 0 1080 1920" preserveAspectRatio="xMidYMid slice" style={{position: 'absolute', inset: 0, width: '100%', height: '100%'}}>
      <defs>
        <linearGradient id="wall" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={FOREST} />
          <stop offset="100%" stopColor={FOREST_DEEP} />
        </linearGradient>
        <radialGradient id="daylight" cx="68%" cy="34%" r="52%">
          <stop offset="0%" stopColor="#FFE2B0" stopOpacity="0.5" />
          <stop offset="100%" stopColor="#FFE2B0" stopOpacity="0" />
        </radialGradient>
      </defs>

      <rect x="0" y="0" width="1080" height="1920" fill="url(#wall)" />
      <rect x="0" y="0" width="1080" height="1920" fill="url(#daylight)" opacity={light} />

      {/* ---- the empty shell ---- */}
      <g stroke={stroke} strokeWidth={sw} fill="none" opacity={0.5 + 0.5 * shell}>
        <path d="M 60 1290 L 1020 1290" {...line(shell)} />
        <path d="M 150 330 L 150 1290" {...line(shell)} />
        <path d="M 930 330 L 930 1290" {...line(shell)} />
        <path d="M 150 330 L 930 330" {...line(shell)} />
        <rect x="560" y="470" width="330" height="360" {...line(shell)} />
        <path d="M 725 470 L 725 830" {...line(shell)} strokeWidth={2} />
        <path d="M 560 650 L 890 650" {...line(shell)} strokeWidth={2} />
      </g>

      {/* window light spilling in, once the room is lit */}
      <rect x="560" y="470" width="330" height="360" fill="#FFE6BC" opacity={0.16 * light} />

      {/* a warm floor, so the furniture sits on something */}
      <path d="M 60 1290 L 1020 1290 L 1080 1920 L 0 1920 Z" fill="#1B4A38" opacity={0.55 * fill} />

      {/* ---- furniture, traced then filled ---- */}
      <g>
        {/* sofa */}
        <g>
          <rect x="185" y="1035" width="420" height="190" rx="18" fill={CREAM} opacity={0.46 * fill} />
          <g stroke={stroke} strokeWidth={sw} fill="none">
            <path d="M 185 1225 L 185 1070 Q 185 1035 220 1035 L 570 1035 Q 605 1035 605 1070 L 605 1225" {...line(stage(0))} />
            <path d="M 185 1150 L 605 1150" {...line(stage(0))} strokeWidth={2.4} />
            <path d="M 215 1225 L 215 1270 M 575 1225 L 575 1270" {...line(stage(0))} strokeWidth={2.4} />
          </g>
          <rect x="470" y="1058" width="112" height="86" rx="14" fill={ORANGE} opacity={0.95 * fill} />
        </g>

        {/* low table */}
        <g>
          <rect x="655" y="1140" width="235" height="20" rx="8" fill={CREAM} opacity={0.52 * fill} />
          <g stroke={stroke} strokeWidth={sw} fill="none">
            <path d="M 655 1150 L 890 1150" {...line(stage(1))} />
            <path d="M 690 1150 L 690 1245 M 855 1150 L 855 1245" {...line(stage(1))} strokeWidth={2.4} />
          </g>
        </g>

        {/* shelving on the left wall */}
        <g stroke={stroke} strokeWidth={sw} fill="none">
          <path d="M 190 700 L 330 700 M 190 820 L 330 820 M 190 940 L 330 940" {...line(stage(2))} />
          <path d="M 190 700 L 190 940 M 330 700 L 330 940" {...line(stage(2))} strokeWidth={2.4} />
        </g>

        {/* framed piece on the wall */}
        <g>
          <rect x="250" y="450" width="170" height="190" rx="6" fill={CREAM} opacity={0.5 * fill} />
          <rect x="250" y="450" width="170" height="190" rx="6" stroke={stroke} strokeWidth={sw} fill="none" {...line(stage(3))} />
        </g>

        {/* standing lamp */}
        <g>
          <path d="M 905 905 L 975 905 L 958 975 L 922 975 Z" fill={ORANGE} opacity={0.95 * fill} />
          <g stroke={stroke} strokeWidth={sw} fill="none">
            <path d="M 905 905 L 975 905 L 958 975 L 922 975 Z" {...line(stage(4))} />
            <path d="M 940 975 L 940 1275" {...line(stage(4))} strokeWidth={2.4} />
          </g>
        </g>

        {/* rug */}
        <ellipse cx="600" cy="1300" rx="330" ry="52" fill={CREAM} opacity={0.26 * fill} />
        <ellipse cx="600" cy="1300" rx="330" ry="52" stroke={stroke} strokeWidth={2.4} fill="none" {...line(stage(5))} />
      </g>
    </svg>
  );
};

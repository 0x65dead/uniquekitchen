import React from 'react';
import {interpolate} from 'remotion';
import {color} from '../brand/tokens';
import {ease} from '../brand/easing';

/*
 * The room inside the letter, drawn as vector so it stays crisp as the camera
 * arrives. Not a redraw of the logo's interior — the same objects in the same
 * arrangement (arch, brass pendant, marble splashback, green cabinetry with
 * brass handles, a plant in a brass pot), so the dissolve out of the bitmap
 * reads as travel rather than as a cut.
 *
 * The arch is deliberately wide: after pushing through the letter we are close
 * to it, and a small arch made the arrival feel like a retreat.
 *
 * Three parallax depths from one pan value, tuned to the product's 1200px
 * perspective: the far wall barely moves, the pendant moves most.
 */
const ARCH_LEFT = 600;
const ARCH_RIGHT = 1320;
const RADIUS = (ARCH_RIGHT - ARCH_LEFT) / 2;
const SPRING = 520;
const APEX = SPRING - RADIUS;
const FLOOR = 900;
const WORKTOP = 660;

const archPath = `M ${ARCH_LEFT} ${FLOOR} L ${ARCH_LEFT} ${SPRING}
  A ${RADIUS} ${RADIUS} 0 0 1 ${ARCH_RIGHT} ${SPRING}
  L ${ARCH_RIGHT} ${FLOOR}`;

export const Room: React.FC<{
  pan: number;
  light: number;
  pendant: number;
}> = ({pan, light, pendant}) => {
  const cordLength = interpolate(pendant, [0, 1], [60, 200], {
    easing: ease.spring,
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const shadeY = APEX + 20 + cordLength;

  return (
    <svg
      viewBox="0 0 1920 1080"
      preserveAspectRatio="xMidYMid slice"
      style={{position: 'absolute', inset: 0, width: '100%', height: '100%'}}
    >
      <defs>
        <linearGradient id="brassSheen" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={color.brassSoft} />
          <stop offset="45%" stopColor={color.brass} />
          <stop offset="100%" stopColor={color.brassInk} />
        </linearGradient>
        <linearGradient id="panel" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color.forest600} stopOpacity="0.55" />
          <stop offset="100%" stopColor={color.forest800} stopOpacity="0.9" />
        </linearGradient>
        <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color.forest700} />
          <stop offset="100%" stopColor={color.forest800} />
        </linearGradient>
        <linearGradient id="reflect" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffe6b8" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#ffe6b8" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="roomLight" cx="50%" cy="34%" r="62%">
          <stop offset="0%" stopColor="#ffd79a" stopOpacity="0.30" />
          <stop offset="100%" stopColor="#ffd79a" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="marble" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f8f4ee" />
          <stop offset="100%" stopColor="#e7dfd2" />
        </linearGradient>
        <radialGradient id="bloom" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffe6b8" stopOpacity="0.9" />
          <stop offset="55%" stopColor="#ffd79a" stopOpacity="0.26" />
          <stop offset="100%" stopColor="#ffd79a" stopOpacity="0" />
        </radialGradient>
        <clipPath id="arch">
          <path d={`${archPath} Z`} />
        </clipPath>
      </defs>

      {/* ---- far: the wall the set is cut into ---- */}
      <g transform={`translate(${pan * 0.25} 0)`}>
        <rect x={-240} y={0} width={2400} height={1080} fill={color.forest800} />
        <path d={`M -240 1080 L 300 ${FLOOR} L 1620 ${FLOOR} L 2160 1080 Z`} fill="url(#floor)" />
        <path d={`M -240 0 L 300 150 L 300 ${FLOOR} L -240 1080 Z`} fill={color.forest800} opacity={0.88} />
        <path d={`M 2160 0 L 1620 150 L 1620 ${FLOOR} L 2160 1080 Z`} fill={color.forest800} opacity={0.88} />
      </g>

      {/* ---- mid: cabinetry, the aperture, marble, worktop ---- */}
      <g transform={`translate(${pan * 0.6} 0)`}>
        {[
          {x: 10, w: 550},
          {x: 1360, w: 550},
        ].map((col) => (
          <g key={col.x}>
            <rect x={col.x} y={150} width={col.w} height={FLOOR - 150} rx={12} fill="url(#panel)" />
            <rect
              x={col.x}
              y={150}
              width={col.w}
              height={FLOOR - 150}
              rx={12}
              fill="none"
              stroke={color.brass}
              strokeOpacity={0.16}
              strokeWidth={1.5}
            />
            <rect x={col.x + col.w / 2 - 70} y={430} width={3} height={160} fill="url(#brassSheen)" opacity={0.8} />
            <rect x={col.x + col.w / 2 + 70} y={430} width={3} height={160} fill="url(#brassSheen)" opacity={0.8} />
          </g>
        ))}

        <g clipPath="url(#arch)">
          <rect x={ARCH_LEFT} y={0} width={ARCH_RIGHT - ARCH_LEFT} height={1080} fill={color.forest600} />
          <rect x={ARCH_LEFT} y={480} width={ARCH_RIGHT - ARCH_LEFT} height={WORKTOP - 480} fill="url(#marble)" />
          {[0, 1, 2, 3].map((i) => (
            <path
              key={i}
              d={`M ${ARCH_LEFT + 60 + i * 180} 486 Q ${ARCH_LEFT + 120 + i * 180} 560 ${ARCH_LEFT + 70 + i * 180} ${WORKTOP - 6}`}
              stroke={color.brassInk}
              strokeOpacity={0.13}
              strokeWidth={2}
              fill="none"
            />
          ))}
          <rect x={ARCH_LEFT} y={WORKTOP + 10} width={ARCH_RIGHT - ARCH_LEFT} height={FLOOR} fill={color.forest700} />
          {[0, 1, 2].map((i) => (
            <rect
              key={i}
              x={630 + i * 220}
              y={WORKTOP + 34}
              width={200}
              height={118}
              rx={6}
              fill="none"
              stroke={color.brass}
              strokeOpacity={0.36}
              strokeWidth={1.5}
            />
          ))}
          {[0, 1, 2].map((i) => (
            <rect key={`h${i}`} x={706 + i * 220} y={WORKTOP + 150} width={48} height={3} fill="url(#brassSheen)" />
          ))}
        </g>

        <rect
          x={ARCH_LEFT}
          y={WORKTOP + 11}
          width={ARCH_RIGHT - ARCH_LEFT}
          height={70}
          fill="url(#reflect)"
          opacity={light}
        />
        <rect x={ARCH_LEFT - 10} y={WORKTOP} width={ARCH_RIGHT - ARCH_LEFT + 20} height={11} rx={4} fill="url(#brassSheen)" />
        <path d={archPath} fill="none" stroke="url(#brassSheen)" strokeWidth={6} />
      </g>

      {/* ---- near: pendant, bloom, plant ---- */}
      <g transform={`translate(${pan} 0)`}>
        <ellipse cx={960} cy={shadeY + 130} rx={560 * light} ry={380 * light} fill="url(#bloom)" opacity={light} />
        <rect x={958} y={APEX + 20} width={3} height={cordLength} fill="url(#brassSheen)" />
        <path d={`M ${960 - 86} ${shadeY + 58} A 86 66 0 0 1 ${960 + 86} ${shadeY + 58} Z`} fill="url(#brassSheen)" />
        <ellipse cx={960} cy={shadeY + 58} rx={86} ry={10} fill={color.brassSoft} opacity={0.55 + 0.45 * light} />
        <circle cx={960} cy={shadeY + 76} r={14} fill="#ffeccb" opacity={light} />

        <g transform={`translate(1176 ${WORKTOP - 100})`}>
          <path d="M 0 100 L 48 100 L 42 52 L 6 52 Z" fill="url(#brassSheen)" />
          {[-38, -18, 0, 18, 38].map((deg, i) => (
            <ellipse
              key={deg}
              cx={24}
              cy={26}
              rx={9}
              ry={27}
              fill={color.forestSoft}
              opacity={0.92}
              transform={`rotate(${deg} 24 52) translate(0 ${-i * 2})`}
            />
          ))}
        </g>
      </g>

      {/* Light falls off from the pendant rather than washing the frame flat. */}
      <rect x={0} y={0} width={1920} height={1080} fill="url(#roomLight)" opacity={light} />
      <rect x={0} y={0} width={1920} height={1080} fill={color.forest800} opacity={0.3 - 0.22 * light} />
    </svg>
  );
};

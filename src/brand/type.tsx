import React from 'react';
import {cancelRender, continueRender, delayRender, staticFile} from 'remotion';

/*
 * The product's own faces, loaded from the woff2 files the site ships — not the
 * Google Fonts CDN. A render that reaches the network is a render that can look
 * different tomorrow.
 *
 * Both are variable: Fraunces 100–900, Figtree 300–900 (see fonts.css), so
 * weight is animatable. Nothing here animates the optical-size or WONK axes:
 * the shipped subset is weight-only as far as the @font-face declaration
 * promises, and guessing at an axis that may not be present would silently do
 * nothing.
 */
const faces = [
  {family: 'Fraunces', file: 'fonts/fraunces-latin.woff2', weight: '100 900'},
  {family: 'Figtree', file: 'fonts/figtree-latin.woff2', weight: '300 900'},
] as const;

const handle = delayRender('Loading Unique Kitchen brand fonts');
Promise.all(
  faces.map(async (face) => {
    const loaded = await new FontFace(
      face.family,
      `url(${staticFile(face.file)}) format('woff2')`,
      {weight: face.weight, display: 'block'},
    ).load();
    document.fonts.add(loaded);
  }),
)
  .then(() => continueRender(handle))
  .catch((err) => cancelRender(err));

export const DISPLAY = 'Fraunces, Georgia, serif';
export const SANS = 'Figtree, system-ui, sans-serif';

/**
 * Type sizes in px for a 1080-tall canvas. Scaled per format rather than
 * redefined, so the vertical cut cannot drift typographically from the master.
 */
export const typeScale = {
  display1: 108,
  display2: 76,
  title: 54,
  body: 34,
  label: 24,
  micro: 18,
} as const;

export const Display: React.FC<{
  children: React.ReactNode;
  size?: keyof typeof typeScale;
  weight?: number;
  color: string;
  scale?: number;
  style?: React.CSSProperties;
}> = ({children, size = 'display1', weight = 420, color, scale = 1, style}) => (
  <div
    style={{
      fontFamily: DISPLAY,
      fontSize: typeScale[size] * scale,
      fontWeight: weight,
      lineHeight: 1.08,
      letterSpacing: '-0.02em',
      color,
      ...style,
    }}
  >
    {children}
  </div>
);

export const Label: React.FC<{
  children: React.ReactNode;
  color: string;
  scale?: number;
  size?: keyof typeof typeScale;
  style?: React.CSSProperties;
}> = ({children, color, scale = 1, size = 'label', style}) => (
  <div
    style={{
      fontFamily: SANS,
      fontSize: typeScale[size] * scale,
      fontWeight: 560,
      letterSpacing: '0.14em',
      textTransform: 'uppercase',
      color,
      ...style,
    }}
  >
    {children}
  </div>
);

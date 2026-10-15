import React from 'react';
import {AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {CREAM, FOREST, ORANGE} from '../campaign/palette';
import {DISPLAY, SANS} from '../brand/type';
import {ease} from '../brand/easing';
import {beat, inBeat, progress} from './beats';
import {CAVEAT, OPEN, PAIRS, PROBLEM, PROMISE, SIGNOFF} from './copy';
import {Struck} from './components/Struck';
import {Rise} from './components/Rise';

/*
 * Orange all the way through, as asked. That makes forest #12352A the only
 * usable colour for type: it reads 6.03:1 on the orange, while cream is 1.94:1
 * and could not be used for a single word. So the whole film is set in one ink
 * on one ground, and everything else — hierarchy, rhythm, emphasis — has to
 * come from size, weight and timing.
 *
 * Calm, editorial motion throughout: masked rises and drawn rules, deliberately
 * unlike the hard cuts of the amber film so the two are not mistaken for each
 * other.
 */
export const Manifesto: React.FC = () => {
  const frame = useCurrentFrame();
  const {width} = useVideoConfig();
  const s = width / 1920;
  const pad = 150 * s;

  const big = (size: number, weight = 800): React.CSSProperties => ({
    fontFamily: SANS,
    fontSize: size * s,
    fontWeight: weight,
    color: FOREST,
    letterSpacing: '-0.03em',
    lineHeight: 1.02,
  });

  const content = () => {
    if (inBeat(frame, 'open')) {
      const p = progress(frame, 'open');
      return (
        <div style={{display: 'grid', gap: 26 * s}}>
          <div style={{
            fontFamily: SANS, fontSize: 30 * s, fontWeight: 700, letterSpacing: '0.24em',
            textTransform: 'uppercase', color: FOREST,
            opacity: 0.8 * interpolate(p, [0, 0.2], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})}}>
            {OPEN.brand}
          </div>
          <Rise p={interpolate(p, [0.1, 0.5], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})}>
            <div style={big(132)}>{OPEN.line}</div>
          </Rise>
          <div style={{width: interpolate(p, [0.45, 0.9], [0, 420], {easing: ease.out, extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}) * s,
            height: 5 * s, background: FOREST}} />
        </div>
      );
    }

    if (inBeat(frame, 'problem')) {
      const p = progress(frame, 'problem');
      return (
        <div style={{display: 'grid', gap: 10 * s}}>
          {PROBLEM.map((l, i) => (
            <Rise key={l} p={interpolate(p, [0.05 + i * 0.13, 0.35 + i * 0.13], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})}>
              <div style={big(76, i === PROBLEM.length - 1 ? 800 : 500)}>{l}</div>
            </Rise>
          ))}
        </div>
      );
    }

    if (inBeat(frame, 'pairs')) {
      const b = beat('pairs');
      const per = b.durationInFrames / PAIRS.length;
      const i = Math.min(PAIRS.length - 1, Math.floor((frame - b.fromFrame) / per));
      const p = ((frame - b.fromFrame) % per) / per;
      const pair = PAIRS[i]!;
      const out = interpolate(p, [0.9, 1], [1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
      return (
        <div style={{opacity: out, display: 'grid', gap: 44 * s, maxWidth: 1400 * s, justifyItems: 'start'}}>
          <div style={{fontFamily: SANS, fontSize: 26 * s, fontWeight: 800, letterSpacing: '0.2em', color: FOREST, opacity: 0.6}}>
            {String(i + 1).padStart(2, '0')} / {String(PAIRS.length).padStart(2, '0')}
          </div>
          <Struck text={pair.bad} p={p} scale={s} />
          <Rise p={interpolate(p, [0.3, 0.62], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})}>
            <div style={big(88)}>{pair.good}</div>
          </Rise>
        </div>
      );
    }

    if (inBeat(frame, 'caveat')) {
      const p = progress(frame, 'caveat');
      // Understated on purpose: this is the document's own footnote, and a
      // positioning film that shouted it would be missing the point.
      return (
        <div style={{display: 'grid', gap: 22 * s, maxWidth: 1280 * s}}>
          <div style={{width: interpolate(p, [0, 0.35], [0, 300], {easing: ease.out, extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}) * s,
            height: 4 * s, background: FOREST}} />
          <Rise p={interpolate(p, [0.08, 0.42], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})}>
            <div style={big(62, 700)}>{CAVEAT.lead}</div>
          </Rise>
          <Rise p={interpolate(p, [0.26, 0.62], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})}>
            <div style={{...big(62, 500), opacity: 0.88}}>{CAVEAT.tail}</div>
          </Rise>
        </div>
      );
    }

    if (inBeat(frame, 'promise')) {
      const p = progress(frame, 'promise');
      return (
        <div style={{maxWidth: 1420 * s}}>
          <Rise p={interpolate(p, [0.05, 0.55], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})}>
            <div style={{fontFamily: DISPLAY, fontSize: 96 * s, fontWeight: 460, color: FOREST, lineHeight: 1.1, letterSpacing: '-0.02em'}}>
              {PROMISE}
            </div>
          </Rise>
        </div>
      );
    }

    const p = progress(frame, 'lockup');
    const land = interpolate(p, [0, 0.35], [0, 1], {easing: ease.out, extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
    return (
      <div style={{display: 'flex', alignItems: 'center', gap: 60 * s}}>
        {/*
          * The icon keeps a cream tile. Its own tile is orange, so dropped
          * straight onto an orange ground it would dissolve into the field.
          */}
        <div style={{background: CREAM, padding: 26 * s, borderRadius: 28 * s, opacity: land,
          transform: `scale(${0.94 + 0.06 * land})`, boxShadow: '0 30px 70px rgba(18,53,42,0.28)'}}>
          <Img src={staticFile('brand/closing-icon.png')} style={{height: 230 * s, display: 'block'}} />
        </div>
        <div style={{display: 'grid', gap: 14 * s}}>
          <Rise p={interpolate(p, [0.2, 0.55], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})}>
            <div style={big(84)}>{OPEN.brand}</div>
          </Rise>
          <Rise p={interpolate(p, [0.36, 0.72], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})}>
            <div style={{fontFamily: DISPLAY, fontSize: 56 * s, fontWeight: 420, color: FOREST, opacity: 0.92}}>
              {SIGNOFF}
            </div>
          </Rise>
        </div>
      </div>
    );
  };

  return (
    <AbsoluteFill style={{backgroundColor: ORANGE}}>
      <AbsoluteFill style={{justifyContent: 'center', alignItems: 'flex-start', paddingLeft: pad, paddingRight: pad, paddingBottom: 70 * s}}>
        {content()}
      </AbsoluteFill>
      {/* A single hairline foot, holding the whole film to one baseline. */}
      <div style={{position: 'absolute', left: pad, right: pad, bottom: 74 * s, height: 2 * s, background: FOREST, opacity: 0.22}} />
    </AbsoluteFill>
  );
};

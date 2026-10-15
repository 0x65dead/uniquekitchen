import React from 'react';
import {AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {CREAM, FOREST, ORANGE} from '../campaign/palette';
import {DISPLAY, SANS} from '../brand/type';
import {ease} from '../brand/easing';
import {beat, inBeat, progress} from './beats';
import {
  AMBITION, AUDIENCES, CATEGORIES_LABEL, CAVEAT, OPEN, PAIRS, PROBLEMS, PROMISE, RANGE_LINE, SIGNOFF, VISION,
} from './copy';
import {Struck} from './components/Struck';
import {Rise} from './components/Rise';
import {Shelf} from './components/Shelf';
import {Wall} from '../film2/components/Wall';
import {PRODUCTS} from '../campaign/products.generated';

/*
 * Three minutes, orange all the way through.
 *
 * The length is earned with material, not with slower pacing: the five problems
 * and their stated responses, the four audiences, the range, the real
 * catalogue, the comparison table, the bigger vision, the caveat and the
 * promise. Holding a 45-second film for 180 seconds would just be dead air.
 *
 * An orange ground settles the ink by arithmetic: forest #12352A reads 6.03:1
 * on it, cream reads 1.94:1 and cannot set a word. So hierarchy comes from
 * size, weight and timing, which is why it reads like a printed manifesto.
 */
export const Manifesto: React.FC = () => {
  const frame = useCurrentFrame();
  const {width} = useVideoConfig();
  const s = width / 1920;
  const pad = 150 * s;

  const big = (size: number, weight = 800, opacity = 1): React.CSSProperties => ({
    fontFamily: SANS,
    fontSize: size * s,
    fontWeight: weight,
    color: FOREST,
    letterSpacing: '-0.03em',
    lineHeight: 1.04,
    opacity,
  });
  const eyebrow = (p: number): React.CSSProperties => ({
    fontFamily: SANS,
    fontSize: 26 * s,
    fontWeight: 800,
    letterSpacing: '0.22em',
    textTransform: 'uppercase',
    color: FOREST,
    opacity: 0.62 * p,
  });
  const ramp = (p: number, a: number, b: number) =>
    interpolate(p, [a, b], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});

  /** One of the five problems: number, title, detail, stated response. */
  const problemBeat = (index: number, id: string) => {
    const pr = PROBLEMS[index]!;
    const p = progress(frame, id);
    const out = interpolate(p, [0.94, 1], [1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
    return (
      <div style={{opacity: out, display: 'grid', gap: 30 * s, maxWidth: 1480 * s, justifyItems: 'start'}}>
        <div style={eyebrow(ramp(p, 0, 0.08))}>
          Problem {pr.n} of {PROBLEMS.length}
        </div>
        <Rise p={ramp(p, 0.04, 0.26)}>
          <div style={big(74)}>{pr.title}</div>
        </Rise>
        <div style={{...big(38, 500, 0.86 * ramp(p, 0.2, 0.4)), maxWidth: 1180 * s, lineHeight: 1.34}}>{pr.detail}</div>
        <div style={{width: ramp(p, 0.36, 0.52) * 260 * s, height: 4 * s, background: FOREST, marginTop: 6 * s}} />
        <Rise p={ramp(p, 0.42, 0.72)}>
          <div style={{...big(56, 800), maxWidth: 1420 * s, lineHeight: 1.14}}>{pr.response}</div>
        </Rise>
        {'note' in pr && pr.note ? (
          <div style={{...big(30, 600, 0.8 * ramp(p, 0.68, 0.86)), maxWidth: 1180 * s, lineHeight: 1.34}}>{pr.note}</div>
        ) : null}
      </div>
    );
  };

  const content = () => {
    if (inBeat(frame, 'open')) {
      const p = progress(frame, 'open');
      return (
        <div style={{display: 'grid', gap: 26 * s, justifyItems: 'start'}}>
          <div style={eyebrow(ramp(p, 0, 0.2))}>{OPEN.brand}</div>
          <Rise p={ramp(p, 0.1, 0.5)}>
            <div style={big(132)}>{OPEN.line}</div>
          </Rise>
          <div style={{width: ramp(p, 0.45, 0.9) * 420 * s, height: 5 * s, background: FOREST}} />
        </div>
      );
    }

    if (inBeat(frame, 'ambition')) {
      const p = progress(frame, 'ambition');
      return (
        <div style={{display: 'grid', gap: 30 * s, maxWidth: 1500 * s, justifyItems: 'start'}}>
          <Rise p={ramp(p, 0.04, 0.34)}>
            <div style={big(82)}>{AMBITION.lead}</div>
          </Rise>
          <Rise p={ramp(p, 0.24, 0.58)}>
            <div style={{...big(50, 500), lineHeight: 1.26, maxWidth: 1460 * s}}>{AMBITION.tail}</div>
          </Rise>
        </div>
      );
    }

    for (let i = 0; i < PROBLEMS.length; i++) {
      const id = `problem${i + 1}`;
      if (inBeat(frame, id)) return problemBeat(i, id);
    }

    if (inBeat(frame, 'audiences')) {
      const p = progress(frame, 'audiences');
      return (
        <div style={{display: 'grid', gap: 34 * s, maxWidth: 1540 * s, justifyItems: 'start'}}>
          <div style={eyebrow(ramp(p, 0, 0.06))}>Who it is for</div>
          {AUDIENCES.map((a, i) => {
            const q = ramp(p, 0.05 + i * 0.16, 0.26 + i * 0.16);
            return (
              <div key={a.who} style={{opacity: q, transform: `translateY(${(1 - q) * 18 * s}px)`, display: 'grid', gap: 8 * s}}>
                <div style={big(50, 800)}>{a.who}</div>
                <div style={{...big(32, 500, 0.84), maxWidth: 1380 * s, lineHeight: 1.32}}>{a.what}</div>
              </div>
            );
          })}
        </div>
      );
    }

    if (inBeat(frame, 'rangeline')) {
      const p = progress(frame, 'rangeline');
      return (
        <div style={{maxWidth: 1520 * s}}>
          <Rise p={ramp(p, 0.05, 0.5)}>
            <div style={{...big(72, 700), lineHeight: 1.16}}>{RANGE_LINE}</div>
          </Rise>
        </div>
      );
    }

    if (inBeat(frame, 'categories')) {
      const b = beat('categories');
      const into = frame - b.fromFrame;
      const p = progress(frame, 'categories');
      return (
        <div style={{display: 'flex', gap: 90 * s, alignItems: 'flex-start', width: '100%'}}>
          <div style={{display: 'grid', gap: 10 * s, flex: '0 0 auto'}}>
            <div style={{...big(190, 800), opacity: ramp(p, 0, 0.12)}}>{CATEGORIES_LABEL.count}</div>
            <Rise p={ramp(p, 0.08, 0.3)}>
              <div style={big(78)}>{CATEGORIES_LABEL.word}</div>
            </Rise>
            <div style={eyebrow(ramp(p, 0.24, 0.42))}>{CATEGORIES_LABEL.foot}</div>
          </div>
          <div style={{flex: '1 1 auto', paddingTop: 22 * s}}>
            <Wall framesInto={into} color={FOREST} scale={s * 1.05} columns={4} />
          </div>
        </div>
      );
    }

    if (inBeat(frame, 'products')) {
      const b = beat('products');
      const per = b.durationInFrames / PRODUCTS.length;
      const i = Math.min(PRODUCTS.length - 1, Math.floor((frame - b.fromFrame) / per));
      const p = ((frame - b.fromFrame) % per) / per;
      return <Shelf product={PRODUCTS[i]!} p={p} scale={s} />;
    }

    if (inBeat(frame, 'pairs')) {
      const b = beat('pairs');
      const per = b.durationInFrames / PAIRS.length;
      const i = Math.min(PAIRS.length - 1, Math.floor((frame - b.fromFrame) / per));
      const p = ((frame - b.fromFrame) % per) / per;
      const pair = PAIRS[i]!;
      return (
        <div style={{opacity: interpolate(p, [0.9, 1], [1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}),
          display: 'grid', gap: 44 * s, maxWidth: 1400 * s, justifyItems: 'start'}}>
          <div style={eyebrow(1)}>
            {String(i + 1).padStart(2, '0')} / {String(PAIRS.length).padStart(2, '0')}
          </div>
          <Struck text={pair.bad} p={p} scale={s} />
          <Rise p={ramp(p, 0.3, 0.62)}>
            <div style={big(88)}>{pair.good}</div>
          </Rise>
        </div>
      );
    }

    if (inBeat(frame, 'vision')) {
      const p = progress(frame, 'vision');
      return (
        <div style={{display: 'grid', gap: 26 * s, maxWidth: 1500 * s, justifyItems: 'start'}}>
          <div style={eyebrow(ramp(p, 0, 0.08))}>{VISION.lead}</div>
          {VISION.thoughts.map((t, i) => (
            <Rise key={t} p={ramp(p, 0.06 + i * 0.15, 0.26 + i * 0.15)}>
              <div style={{fontFamily: DISPLAY, fontSize: 60 * s, fontWeight: 440, color: FOREST, lineHeight: 1.16}}>
                &ldquo;{t}&rdquo;
              </div>
            </Rise>
          ))}
        </div>
      );
    }

    if (inBeat(frame, 'caveat')) {
      const p = progress(frame, 'caveat');
      // Understated on purpose: this is the document's own footnote, and a
      // positioning film that shouted it would be missing the point.
      return (
        <div style={{display: 'grid', gap: 22 * s, maxWidth: 1280 * s, justifyItems: 'start'}}>
          <div style={{width: ramp(p, 0, 0.35) * 300 * s, height: 4 * s, background: FOREST}} />
          <Rise p={ramp(p, 0.08, 0.42)}>
            <div style={big(62, 700)}>{CAVEAT.lead}</div>
          </Rise>
          <Rise p={ramp(p, 0.26, 0.62)}>
            <div style={big(62, 500, 0.88)}>{CAVEAT.tail}</div>
          </Rise>
        </div>
      );
    }

    if (inBeat(frame, 'promise')) {
      const p = progress(frame, 'promise');
      return (
        <div style={{maxWidth: 1480 * s}}>
          <Rise p={ramp(p, 0.05, 0.5)}>
            <div style={{fontFamily: DISPLAY, fontSize: 96 * s, fontWeight: 460, color: FOREST, lineHeight: 1.1, letterSpacing: '-0.02em'}}>
              {PROMISE}
            </div>
          </Rise>
        </div>
      );
    }

    const p = progress(frame, 'lockup');
    const land = ramp(p, 0, 0.35);
    return (
      <div style={{display: 'flex', alignItems: 'center', gap: 60 * s}}>
        {/*
          * The mark keeps a cream tile. Its own tile is orange, so dropped
          * straight onto this ground it would dissolve into the field.
          */}
        <div style={{background: CREAM, padding: 26 * s, borderRadius: 28 * s, opacity: land,
          transform: `scale(${0.94 + 0.06 * land})`, boxShadow: '0 30px 70px rgba(18,53,42,0.28)'}}>
          <Img src={staticFile('brand/closing-icon.png')} style={{height: 230 * s, display: 'block'}} />
        </div>
        <div style={{display: 'grid', gap: 14 * s}}>
          <Rise p={ramp(p, 0.2, 0.55)}>
            <div style={big(84)}>{OPEN.brand}</div>
          </Rise>
          <Rise p={ramp(p, 0.36, 0.72)}>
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
      <div style={{position: 'absolute', left: pad, right: pad, bottom: 74 * s, height: 2 * s, background: FOREST, opacity: 0.22}} />
    </AbsoluteFill>
  );
};

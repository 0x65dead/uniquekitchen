import React from 'react';
import {AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import {ease} from '../brand/easing';
import {BEATS2, beatAt, framesInto, sec} from './beats';
import {fieldColor, onField} from './palette';
import {C2} from './copy';
import {Big, Micro} from './components/Type2';
import {Wipe, wipeAt} from './components/Wipe';
import {Grid} from './components/Grid';
import {Ticker} from './components/Ticker';
import {Wall} from './components/Wall';

/*
 * Film two. Everything about the construction is the opposite of film one:
 * hard cuts instead of one continuous camera, flat colour fields instead of a
 * lit room, Figtree at 900 instead of Fraunces, clip-path wipes instead of
 * eased dissolves, and no grain or vignette at all.
 *
 * Deliberately no strobing: the shortest field is 1.8s, so nothing here
 * flashes at a rate that could trouble a photosensitive viewer.
 */
export const Punch: React.FC = () => {
  const frame = useCurrentFrame();
  const {width} = useVideoConfig();
  const scale = width / 1920;
  const {beat, index, progress} = beatAt(frame);
  const into = framesInto(frame, beat);
  const fg = onField[beat.field];

  const twoLines = (a: string, b: string, size: 'huge' | 'big' = 'huge') => (
    <div style={{display: 'grid', gap: 2 * scale}}>
      <Wipe p={wipeAt(into, 0)}>
        <Big size={size} color={fg.primary} scale={scale}>
          {a}
        </Big>
      </Wipe>
      <Wipe p={wipeAt(into, 5)}>
        <Big size={size} color={fg.primary} scale={scale}>
          {b}
        </Big>
      </Wipe>
    </div>
  );

  const content = () => {
    switch (beat.id) {
      case 'claim':
        return twoLines(C2.claim.a, C2.claim.b);

      case 'pivot':
        return twoLines(C2.pivot.a, C2.pivot.b);

      case 'range': {
        const value = Math.round(
          interpolate(into, [8, sec(3.1)], [C2.rangeFrom, C2.rangeTo], {
            easing: ease.out,
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
          }),
        );
        return (
          <div style={{display: 'grid', gap: 10 * scale}}>
            <Micro color={fg.primary} scale={scale}>
              {C2.rangeFoot}
            </Micro>
            <Big size="mega" color={fg.accent} scale={scale}>
              {value.toLocaleString('en-US')}
            </Big>
            <Wipe p={wipeAt(into, 4)}>
              <Big size="big" color={fg.primary} scale={scale}>
                {C2.rangeUnit}
              </Big>
            </Wipe>
          </div>
        );
      }

      case 'breadth':
        return (
          <div style={{display: 'flex', gap: 80 * scale, alignItems: 'flex-start', width: '100%'}}>
            <div style={{display: 'grid', gap: 8 * scale, flex: '0 0 auto'}}>
              <Big size="mega" color={fg.primary} scale={scale}>
                {C2.breadthNumber}
              </Big>
              <Wipe p={wipeAt(into, 3)}>
                <Big size="big" color={fg.primary} scale={scale}>
                  {C2.breadthWord}
                </Big>
              </Wipe>
              <Micro color={fg.primary} scale={scale}>
                {C2.breadthFoot}
              </Micro>
            </div>
            <div style={{flex: '1 1 auto', paddingTop: 18 * scale}}>
              <Wall framesInto={into} color={fg.primary} scale={scale} />
            </div>
          </div>
        );

      case 'span':
        return twoLines(C2.span.a, C2.span.b, 'big');

      case 'eight':
        return twoLines(C2.eight.a, C2.eight.b, 'big');

      case 'where':
        return twoLines(C2.where.a, C2.where.b, 'big');

      case 'argument':
        return (
          <div style={{display: 'grid', gap: 6 * scale}}>
            <Wipe p={wipeAt(into, 0, 12)}>
              <Big size="mid" weight={700} color={fg.primary} scale={scale} lower>
                {C2.argument.a}
              </Big>
            </Wipe>
            <Wipe p={wipeAt(into, 10, 12)}>
              <Big size="mid" weight={700} color={fg.primary} scale={scale} lower>
                {C2.argument.b}
              </Big>
            </Wipe>
          </div>
        );

      case 'lockup': {
        const land = interpolate(into, [0, 9], [0, 1], {
          easing: ease.out,
          extrapolateLeft: 'clamp',
          extrapolateRight: 'clamp',
        });
        return (
          <div style={{display: 'grid', gap: 26 * scale, justifyItems: 'center'}}>
            {/*
              * The app icon from public/brand on main, with its white corners
              * masked off. Its tile orange measures rgb(253,152,3) against the
              * field's rgb(251,150,0), so it sits on the amber as an embossed
              * object rather than as a pasted square — which is why it needed
              * the background removed rather than a panel behind it.
              */}
            <Img
              src={staticFile('brand/closing-icon.png')}
              style={{
                height: 600 * scale,
                opacity: land,
                transform: `scale(${0.94 + 0.06 * land})`,
              }}
            />
            <Wipe p={wipeAt(into, 9, 10)}>
              <Big size="mid" color={fg.primary} scale={scale}>
                {C2.wordmark}
              </Big>
            </Wipe>
          </div>
        );
      }

      default:
        return null;
    }
  };

  return (
    <AbsoluteFill style={{backgroundColor: fieldColor[beat.field]}}>
      <Grid color={fg.hairline} />
      <AbsoluteFill
        style={{
          paddingLeft: 120 * scale,
          paddingRight: 120 * scale,
          paddingBottom: 150 * scale,
          justifyContent: 'center',
          alignItems: beat.id === 'lockup' ? 'center' : 'flex-start',
        }}
      >
        {content()}
      </AbsoluteFill>
      <Ticker
        count={BEATS2.length}
        index={index}
        progress={progress}
        label={beat.label}
        color={fg.primary}
        dim={fg.track}
        scale={scale}
      />
    </AbsoluteFill>
  );
};

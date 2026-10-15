import React from 'react';
import {Composition} from 'remotion';
import {FPS, MASTER_SECONDS, sec} from './brand/beats';
import {Film} from './compositions/Film';
import {Punch} from './film2/Punch';
import {Campaign} from './campaign/Campaign';
import {Short, SHORT_SECONDS} from './campaign/Short';
import {Manifesto} from './manifesto/Manifesto';
import {FPS as MFPS, MASTER_SECONDS as MSECS, sec as msec} from './manifesto/beats';
import {FPS as CFPS, MASTER_SECONDS as CSECS, sec as csec, W as CW, H as CH} from './campaign/beats';
import {FPS as FPS2, MASTER_SECONDS as SECONDS2, sec as sec2} from './film2/beats';

/*
 * Three renders, because the layouts genuinely differ. The 30s / 15s / 6s
 * cutdowns are NOT separate compositions: they are cut from the finished master
 * by scripts/build-cutdowns.mjs, so they can never disagree with it — and so
 * this box renders 3000 frames once rather than five times.
 */
export const RemotionRoot: React.FC = () => (
  <>
    <Composition
      id="Master16x9"
      component={Film}
      durationInFrames={sec(MASTER_SECONDS)}
      fps={FPS}
      width={1920}
      height={1080}
      defaultProps={{format: '16x9' as const, audio: false}}
    />
    <Composition
      id="Vertical9x16"
      component={Film}
      durationInFrames={sec(MASTER_SECONDS)}
      fps={FPS}
      width={1080}
      height={1920}
      defaultProps={{format: '9x16' as const, audio: false}}
    />
    <Composition
      id="Square1x1"
      component={Film}
      durationInFrames={sec(MASTER_SECONDS)}
      fps={FPS}
      width={1080}
      height={1080}
      defaultProps={{format: '1x1' as const, audio: false}}
    />

    {/*
      * Film two. Same project, deliberately unrelated film: flat amber fields,
      * hard cuts, Figtree at 900. It shares only the fonts and the four easing
      * curves with the master above.
      */}
    <Composition
      id="Punch16x9"
      component={Punch}
      durationInFrames={sec2(SECONDS2)}
      fps={FPS2}
      width={1920}
      height={1080}
    />

    {/*
      * "A Home That Feels Like You" — the marketing campaign. Vertical is the
      * master; landscape re-composes rather than stretches.
      */}
    <Composition
      id="CampaignVertical"
      component={Campaign}
      durationInFrames={csec(CSECS)}
      fps={CFPS}
      width={CW}
      height={CH}
      defaultProps={{format: 'vertical' as const}}
    />
    <Composition
      id="CampaignLandscape"
      component={Campaign}
      durationInFrames={csec(CSECS)}
      fps={CFPS}
      width={1920}
      height={1080}
      defaultProps={{format: 'landscape' as const}}
    />

    {/* Reusable category short. Override the prop at render time. */}
    <Composition
      id="CampaignShort"
      component={Short}
      durationInFrames={csec(SHORT_SECONDS)}
      fps={CFPS}
      width={CW}
      height={CH}
      defaultProps={{category: 'Ready-to-wear'}}
    />

    {/* "Home. Living. Fashion. More." — positioning film, orange throughout. */}
    <Composition
      id="Manifesto16x9"
      component={Manifesto}
      durationInFrames={msec(MSECS)}
      fps={MFPS}
      width={1920}
      height={1080}
    />
    <Composition
      id="ManifestoVertical"
      component={Manifesto}
      durationInFrames={msec(MSECS)}
      fps={MFPS}
      width={1080}
      height={1920}
    />
  </>
);

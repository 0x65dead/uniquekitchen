import React from 'react';
import {Composition} from 'remotion';
import {FPS, MASTER_SECONDS, sec} from './brand/beats';
import {Film} from './compositions/Film';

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
  </>
);

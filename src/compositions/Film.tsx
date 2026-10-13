import React from 'react';
import {AbsoluteFill, Sequence, useCurrentFrame, useVideoConfig} from 'remotion';
import {color} from '../brand/tokens';
import {beat, beatProgress} from '../brand/beats';
import {camera} from '../components/camera';
import {Grain} from '../components/Grain';
import {Vignette} from '../components/Vignette';
import {BrassRule} from '../components/BrassRule';
import {Mark} from '../components/Mark';
import {Room} from '../components/Room';
import {Headline} from '../scenes/Headline';
import {Breadth} from '../scenes/Breadth';
import {Naira} from '../scenes/Naira';
import {Fitted} from '../scenes/Fitted';
import {Lockup} from '../scenes/Lockup';
import {Track} from '../audio/Track';

export type Format = '16x9' | '9x16' | '1x1';

/*
 * One film, three frames. The variants differ only in the numbers below — the
 * timeline, the camera and the type are shared, so the vertical cut cannot
 * drift from the master.
 */
const FORMATS: Record<Format, {scale: number; markWidth: number; columns: number; inset: number}> = {
  '16x9': {scale: 1, markWidth: 1180, columns: 2, inset: 120},
  '9x16': {scale: 0.86, markWidth: 760, columns: 1, inset: 110},
  '1x1': {scale: 0.78, markWidth: 740, columns: 2, inset: 96},
};

export const Film: React.FC<{format: Format; audio: boolean}> = ({format, audio}) => {
  const frame = useCurrentFrame();
  const {width, height} = useVideoConfig();
  const cam = camera(frame);
  const f = FORMATS[format];

  const centre: React.CSSProperties = {
    justifyContent: 'center',
    alignItems: 'center',
    padding: f.inset,
  };

  return (
    <AbsoluteFill style={{backgroundColor: color.forest800}}>
      {/* The page ground. Carries the open and the close. */}
      <AbsoluteFill style={{backgroundColor: color.chalk, opacity: cam.chalkOpacity}} />

      {/* The room, behind everything, scaled by the camera. */}
      {cam.roomOpacity > 0.001 ? (
        <AbsoluteFill style={{opacity: cam.roomOpacity}}>
          <AbsoluteFill style={{transform: `scale(${cam.roomScale})`}}>
            <Room pan={cam.roomPan} light={cam.roomLight} pendant={cam.pendant} />
          </AbsoluteFill>
        </AbsoluteFill>
      ) : null}

      {/*
        * Scrim. The headline used to land across the pendant bloom and lose a
        * word to the glow; this gives the type a ground of its own without
        * cutting away from the room.
        */}
      {cam.scrim > 0.001 ? (
        <AbsoluteFill
          style={{
            opacity: cam.scrim,
            background:
              'linear-gradient(to top, rgba(12,31,25,0.95) 0%, rgba(12,31,25,0.91) 40%,' +
              ' rgba(12,31,25,0.84) 70%, rgba(12,31,25,0.44) 100%)',
          }}
        />
      ) : null}

      {/* The mark we travel through. */}
      {cam.markOpacity > 0.001 ? (
        <Mark opacity={cam.markOpacity} scale={cam.markScale} width={f.markWidth} />
      ) : null}

      {/* Beat 1: the brass rule, drawn on chalk before anything else exists. */}
      <Sequence from={beat('rule').fromFrame} durationInFrames={beat('rule').durationInFrames + 30}>
        <BrassRule progress={beatProgress(frame, 'rule')} width={width * 0.46} top={height / 2} />
      </Sequence>

      <Sequence from={beat('headline').fromFrame} durationInFrames={beat('headline').durationInFrames}>
        <AbsoluteFill style={{...centre, justifyContent: 'flex-end', paddingBottom: f.inset * 1.5}}>
          <Headline progress={beatProgress(frame, 'headline')} scale={f.scale} />
        </AbsoluteFill>
      </Sequence>

      <Sequence from={beat('breadth').fromFrame} durationInFrames={beat('breadth').durationInFrames}>
        <AbsoluteFill style={centre}>
          <Breadth
            frame={frame}
            from={beat('breadth').fromFrame + 18}
            to={beat('breadth').toFrame}
            scale={f.scale}
            columns={f.columns}
          />
        </AbsoluteFill>
      </Sequence>

      <Sequence from={beat('naira').fromFrame} durationInFrames={beat('naira').durationInFrames}>
        <AbsoluteFill style={centre}>
          <Naira progress={beatProgress(frame, 'naira')} scale={f.scale} />
        </AbsoluteFill>
      </Sequence>

      <Sequence from={beat('fitted').fromFrame} durationInFrames={beat('fitted').durationInFrames}>
        <AbsoluteFill style={centre}>
          <Fitted progress={beatProgress(frame, 'fitted')} scale={f.scale} />
        </AbsoluteFill>
      </Sequence>

      <Sequence from={beat('lockup').fromFrame}>
        <AbsoluteFill style={centre}>
          <Lockup progress={beatProgress(frame, 'lockup')} scale={f.scale} />
        </AbsoluteFill>
      </Sequence>

      <Vignette strength={0.28 - 0.2 * cam.chalkOpacity} />
      <Grain />
      <Track enabled={audio} />
    </AbsoluteFill>
  );
};

import React from 'react';
import {Audio} from '@remotion/media';
import {Sequence, staticFile} from 'remotion';
import {MASTER_SECONDS, sec} from '../brand/beats';
import film from '../../film.json';

/*
 * Audio is off until the files exist, so the picture can be locked and rendered
 * today. Switch it on per render:
 *
 *   pnpm exec remotion render Master16x9 out/film.mp4 --props='{"audio":true}'
 *
 * Music is supplied by the client at public/audio/music.mp3 (git-ignored: it is
 * licensed material, not ours to redistribute). Voice lines are generated only
 * after sign-off — see BRAND-FILM.md.
 */
export const MUSIC = 'audio/music.mp3';

/**
 * The three voice lines, in film order. `estimatedSeconds` only sizes the
 * ducking envelope before the real files exist; once they do, re-measure with
 * `ffprobe` and correct these, which is why the value is named as an estimate.
 */
export const VO = film.vo;

const BED = film.audio.musicBed;
const DUCKED = film.audio.duckedTo;
const RAMP = sec(film.audio.duckRampSeconds);

/** Music bed with the voice ducked out of it, plus head and tail fades. */
export const musicVolume = (frame: number): number => {
  const headIn = Math.min(1, frame / sec(1.2));
  const tailOut = Math.min(1, (sec(MASTER_SECONDS) - frame) / sec(1.5));
  let level = BED * Math.max(0, Math.min(headIn, tailOut));

  for (const line of VO) {
    const start = sec(line.at);
    const end = sec(line.at + line.estimatedSeconds);
    if (frame < start - RAMP || frame > end + RAMP) continue;
    const depth =
      frame < start
        ? (frame - (start - RAMP)) / RAMP
        : frame > end
          ? 1 - (frame - end) / RAMP
          : 1;
    const clamped = Math.max(0, Math.min(1, depth));
    level = Math.min(level, BED + (DUCKED - BED) * clamped);
  }
  return Math.max(0, level);
};

export const Track: React.FC<{enabled: boolean; withVoice?: boolean}> = ({enabled, withVoice = true}) => {
  if (!enabled) return null;
  return (
    <>
      <Audio src={staticFile(MUSIC)} volume={musicVolume} />
      {withVoice
        ? VO.map((line) => (
            <Sequence key={line.file} from={sec(line.at)} durationInFrames={sec(line.estimatedSeconds + 0.5)}>
              <Audio src={staticFile(line.file)} volume={1} />
            </Sequence>
          ))
        : null}
    </>
  );
};

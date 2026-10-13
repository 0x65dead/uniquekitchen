import film from '../../film.json';

/*
 * The timeline. Values come from film.json so that the captions, the audio
 * ducking envelope and the ffmpeg cutdowns are all derived from the same
 * numbers as the picture — a timing change cannot desync the subtitles.
 */
export const FPS = film.fps;
export const MASTER_SECONDS = film.masterSeconds;

export const BEAT_IDS = [
  'rule',
  'mark',
  'push',
  'room',
  'headline',
  'breadth',
  'naira',
  'fitted',
  'lockup',
] as const;
export type BeatId = (typeof BEAT_IDS)[number];

export interface Beat {
  readonly id: BeatId;
  readonly label: string;
  readonly from: number;
  readonly to: number;
}

export const BEATS: readonly Beat[] = film.beats.map((b) => {
  if (!(BEAT_IDS as readonly string[]).includes(b.id)) {
    throw new Error(`film.json declares unknown beat "${b.id}"`);
  }
  return b as Beat;
});

export const sec = (seconds: number) => Math.round(seconds * FPS);

const byId = new Map(BEATS.map((b) => [b.id, b]));

export const beat = (id: BeatId) => {
  const found = byId.get(id);
  if (!found) throw new Error(`film.json is missing the "${id}" beat`);
  return {
    ...found,
    fromFrame: sec(found.from),
    toFrame: sec(found.to),
    durationInFrames: sec(found.to) - sec(found.from),
  };
};

/** 0 → 1 across a beat, clamped outside it. */
export const beatProgress = (frame: number, id: BeatId) => {
  const {fromFrame, durationInFrames} = beat(id);
  if (durationInFrames <= 0) return 1;
  return Math.min(1, Math.max(0, (frame - fromFrame) / durationInFrames));
};

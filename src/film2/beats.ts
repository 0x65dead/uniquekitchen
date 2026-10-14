import film from '../../film2.json';
import type {Field} from './palette';

export const FPS = film.fps;
export const MASTER_SECONDS = film.masterSeconds;

export interface Beat2 {
  readonly id: string;
  readonly label: string;
  readonly from: number;
  readonly to: number;
  readonly field: Field;
}

export const BEATS2 = film.beats as readonly Beat2[];
export const sec = (s: number) => Math.round(s * FPS);

/** The beat a frame falls in. Hard cuts, so exactly one is ever active. */
export const beatAt = (frame: number): {beat: Beat2; index: number; progress: number} => {
  const t = frame / FPS;
  let index = BEATS2.findIndex((b) => t >= b.from && t < b.to);
  if (index === -1) index = BEATS2.length - 1;
  const beat = BEATS2[index] as Beat2;
  const span = beat.to - beat.from;
  return {beat, index, progress: span <= 0 ? 1 : Math.min(1, Math.max(0, (t - beat.from) / span))};
};

/** Frames elapsed inside the current beat — for frame-counted wipes. */
export const framesInto = (frame: number, beat: Beat2) => frame - sec(beat.from);

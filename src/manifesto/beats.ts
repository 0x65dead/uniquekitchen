import m from '../../manifesto.json';

export const FPS = m.fps;
export const MASTER_SECONDS = m.masterSeconds;

export interface MBeat {
  readonly id: string;
  readonly label: string;
  readonly from: number;
  readonly to: number;
}
export const BEATS = m.beats as readonly MBeat[];
export const sec = (s: number) => Math.round(s * FPS);

export const beat = (id: string) => {
  const b = BEATS.find((x) => x.id === id);
  if (!b) throw new Error(`manifesto.json has no beat "${id}"`);
  return {...b, fromFrame: sec(b.from), toFrame: sec(b.to), durationInFrames: sec(b.to) - sec(b.from)};
};
export const progress = (frame: number, id: string) => {
  const b = beat(id);
  return Math.min(1, Math.max(0, (frame - b.fromFrame) / Math.max(1, b.durationInFrames)));
};
export const inBeat = (frame: number, id: string) => {
  const b = beat(id);
  const t = frame / FPS;
  return t >= b.from && t < b.to;
};

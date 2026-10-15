import campaign from '../../campaign.json';

export const FPS = campaign.fps;
export const MASTER_SECONDS = campaign.masterSeconds;
export const W = campaign.width;
export const H = campaign.height;

export interface Scene {
  readonly id: string;
  readonly label: string;
  readonly from: number;
  readonly to: number;
}
export interface Caption {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

export const SCENES = campaign.scenes as readonly Scene[];
export const CAPTIONS = campaign.captions as readonly Caption[];

export const sec = (s: number) => Math.round(s * FPS);

export const scene = (id: string) => {
  const found = SCENES.find((s) => s.id === id);
  if (!found) throw new Error(`campaign.json has no scene "${id}"`);
  return {...found, fromFrame: sec(found.from), toFrame: sec(found.to), durationInFrames: sec(found.to) - sec(found.from)};
};

/** 0 → 1 across a scene, clamped. */
export const sceneProgress = (frame: number, id: string) => {
  const s = scene(id);
  return Math.min(1, Math.max(0, (frame - s.fromFrame) / Math.max(1, s.durationInFrames)));
};

/** The caption active at a frame, if any. */
export const captionAt = (frame: number): Caption | null => {
  const t = frame / FPS;
  return CAPTIONS.find((c) => t >= c.from && t < c.to) ?? null;
};

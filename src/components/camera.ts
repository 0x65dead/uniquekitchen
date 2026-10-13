import {interpolate} from 'remotion';
import {sec} from '../brand/beats';
import {ease} from '../brand/easing';

/*
 * One continuous camera for the whole film, rather than nine cuts. Every value
 * is keyed in seconds against the beat map in film.json.
 *
 * The push (9s → 15s) and the pull-back (27s → 35s) are the only two moves.
 *
 * The dissolve timing is the hinge of the whole film: the mark has to still be
 * legibly ON SCREEN and large while the room arrives, or the audience never
 * sees that it travelled through the letter — it just reads as a cut. So the
 * mark holds to 12.8s at 3x, and the two layers overlap for a full second.
 */
export interface CameraState {
  markOpacity: number;
  markScale: number;
  roomOpacity: number;
  roomScale: number;
  roomPan: number;
  roomLight: number;
  pendant: number;
  chalkOpacity: number;
  /** Forest scrim under the type beats, so words never fight the pendant. */
  scrim: number;
}

const at = (frame: number, stops: number[], values: number[], easing = ease.inOut) =>
  interpolate(frame, stops.map(sec), values, {
    easing,
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

export const camera = (frame: number): CameraState => {
  // Two separate ramps, because one interpolate would apply the same curve to
  // the fade-out and make the mark vanish in the first few frames of it.
  const markIn = at(frame, [3.6, 5.2], [0, 1], ease.out);
  const markOut = at(frame, [13.6, 15.8], [1, 0], ease.inOut);

  return {
    markOpacity: Math.min(markIn, markOut),
    markScale: at(frame, [4, 9, 14, 16], [1, 1.04, 3.1, 4.1], ease.inOut),

    roomOpacity: at(frame, [14.2, 16.3, 31, 35.4], [0, 1, 1, 0], ease.out),
    roomScale: at(frame, [14, 21, 27, 35], [1.26, 1, 1.04, 0.86], ease.inOut),
    roomPan: at(frame, [13.5, 27, 35], [-52, 30, 116], ease.inOut),
    roomLight: at(frame, [14, 17.6], [0, 1], ease.out),
    pendant: at(frame, [14.3, 17], [0, 1], ease.inOut),

    chalkOpacity: at(frame, [13.4, 15.2, 34, 36], [1, 0, 0, 1], ease.inOut),
    /*
     * Two levels. The headline beat keeps the arch and pendant clearly alive
     * behind the words; the category beat needs more, because the lit marble
     * splashback otherwise reads as a pale box behind the middle row.
     */
    scrim: at(frame, [19.4, 21, 27, 29.5, 34.4, 35.8], [0, 0.72, 0.72, 0.92, 0.92, 0], ease.out),
  };
};

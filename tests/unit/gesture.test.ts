/**
 * The drag gesture's arithmetic.
 *
 * These are the numbers that decide whether a sheet closes. Getting them wrong
 * is not a visual nicety: a sheet that dismisses on a held thumb loses whatever
 * the customer was reading, and one that springs back after a deliberate flick
 * feels broken in a way people do not report, they just stop using it.
 *
 * Testing them here rather than through a browser is the whole reason
 * `src/lib/gesture.ts` is a separate module — a Playwright test can tell you a
 * sheet did not close, but not that the velocity window was 1 ms wide.
 */

import { describe, expect, it } from 'vitest';

import {
  DISMISS_FRACTION,
  DISMISS_VELOCITY,
  OVERDRAG_LIMIT,
  canStartDrag,
  dampOverdrag,
  dragOffset,
  shouldDismiss,
  velocityFrom,
} from '@/lib/gesture';

describe('dampOverdrag', () => {
  it('tracks the finger almost exactly for the first few pixels', () => {
    // The start of the gesture must not feel lossy, or the sheet reads as
    // ignoring the thumb rather than resisting it.
    expect(dampOverdrag(1)).toBeCloseTo(0.986, 2);
    expect(dampOverdrag(4)).toBeCloseTo(3.79, 1);
  });

  it('approaches the limit without ever reaching it', () => {
    expect(dampOverdrag(OVERDRAG_LIMIT)).toBeCloseTo(OVERDRAG_LIMIT / 2, 5);
    expect(dampOverdrag(10_000)).toBeLessThan(OVERDRAG_LIMIT);
    expect(dampOverdrag(10_000)).toBeGreaterThan(OVERDRAG_LIMIT * 0.99);
  });

  it('is monotonic, so the sheet never moves backwards as the finger moves on', () => {
    let previous = 0;
    for (let d = 1; d <= 400; d += 7) {
      const value = dampOverdrag(d);
      expect(value).toBeGreaterThan(previous);
      previous = value;
    }
  });

  it('returns zero for nothing and for a negative distance', () => {
    expect(dampOverdrag(0)).toBe(0);
    expect(dampOverdrag(-50)).toBe(0);
  });
});

describe('dragOffset', () => {
  it('follows a downward drag one-for-one', () => {
    // Dismissal is the gesture being made; lag here is the one thing that makes
    // a drag feel like a web page rather than an app.
    for (const dy of [0, 1, 40, 320]) expect(dragOffset(dy)).toBe(dy);
  });

  it('resists an upward drag, and keeps the sign', () => {
    expect(dragOffset(-4)).toBeCloseTo(-3.79, 1);
    expect(dragOffset(-10_000)).toBeLessThan(0);
    expect(dragOffset(-10_000)).toBeGreaterThan(-OVERDRAG_LIMIT);
  });
});

describe('velocityFrom', () => {
  it('reads a steady drag as its actual speed', () => {
    const samples = [
      { y: 0, t: 1000 },
      { y: 20, t: 1020 },
      { y: 40, t: 1040 },
      { y: 60, t: 1060 },
    ];
    expect(velocityFrom(samples)).toBeCloseTo(1, 5);
  });

  it('is negative for an upward gesture', () => {
    expect(
      velocityFrom([
        { y: 100, t: 0 },
        { y: 60, t: 40 },
      ]),
    ).toBeCloseTo(-1, 5);
  });

  it('does not turn a burst of close events into a flick', () => {
    // This is the bug the window exists for. Pointer events arrive in bursts, so
    // the last two samples can be 1 ms apart; measured pairwise, 3 px of jitter
    // while holding still reads as 3 px/ms — six times the dismissal threshold —
    // and the sheet closes under a motionless thumb.
    const holding = [
      { y: 200, t: 0 },
      { y: 200, t: 40 },
      { y: 201, t: 70 },
      { y: 204, t: 71 },
    ];
    const pairwise = (204 - 201) / (71 - 70);
    expect(pairwise).toBeGreaterThan(DISMISS_VELOCITY);
    expect(velocityFrom(holding)).toBeLessThan(DISMISS_VELOCITY);
  });

  it('ignores samples older than the window', () => {
    // A gesture that paused and then flicked is a flick, not an average of the
    // two. Only the recent end of it describes the release.
    const pausedThenFlicked = [
      { y: 0, t: 0 },
      { y: 5, t: 500 },
      { y: 45, t: 540 },
      { y: 85, t: 560 },
    ];
    expect(velocityFrom(pausedThenFlicked)).toBeGreaterThan(DISMISS_VELOCITY);
  });

  it('measures a short gesture over what it has rather than discarding it', () => {
    expect(velocityFrom([{ y: 0, t: 0 }, { y: 30, t: 20 }])).toBeCloseTo(1.5, 5);
  });

  it('says nothing when there is nothing to say', () => {
    expect(velocityFrom([])).toBe(0);
    expect(velocityFrom([{ y: 10, t: 5 }])).toBe(0);
    // Identical timestamps would otherwise divide by zero and return Infinity,
    // which passes every `>=` threshold in the codebase.
    expect(velocityFrom([{ y: 0, t: 7 }, { y: 50, t: 7 }])).toBe(0);
  });
});

describe('shouldDismiss', () => {
  const height = 600;

  it('dismisses a flick that barely moved', () => {
    expect(shouldDismiss({ distance: 12, height, velocity: 0.9 })).toBe(true);
  });

  it('dismisses a slow drag that went far enough', () => {
    expect(shouldDismiss({ distance: height * DISMISS_FRACTION, height, velocity: 0 })).toBe(true);
  });

  it('springs back from a slow drag that did not', () => {
    expect(shouldDismiss({ distance: height * DISMISS_FRACTION - 1, height, velocity: 0 })).toBe(
      false,
    );
  });

  it('never dismisses on an upward gesture, however hard', () => {
    // "Pull up harder" must not be a way to close something.
    expect(shouldDismiss({ distance: -300, height, velocity: -5 })).toBe(false);
    expect(shouldDismiss({ distance: 0, height, velocity: 9 })).toBe(false);
  });

  it('treats the threshold as inclusive at exactly the dismissal velocity', () => {
    expect(shouldDismiss({ distance: 1, height, velocity: DISMISS_VELOCITY })).toBe(true);
    expect(shouldDismiss({ distance: 1, height, velocity: DISMISS_VELOCITY - 0.01 })).toBe(false);
  });

  it('does not divide by a height it has not measured yet', () => {
    // A sheet measured before layout reports 0. Without the guard, `distance >=
    // 0 * fraction` is true for any movement at all and the first touch closes it.
    expect(shouldDismiss({ distance: 5, height: 0, velocity: 0 })).toBe(false);
  });
});

describe('canStartDrag', () => {
  it('lets the handle start a drag whatever the content is doing', () => {
    expect(canStartDrag({ dy: 10, dx: 0, scrollTop: 900, fromHandle: true })).toBe(true);
    expect(canStartDrag({ dy: -10, dx: 40, scrollTop: 900, fromHandle: true })).toBe(true);
  });

  it('refuses to hijack a scrolled sheet', () => {
    // Pulling down inside something you are reading must scroll it back up, not
    // throw it away.
    expect(canStartDrag({ dy: 20, dx: 0, scrollTop: 1 })).toBe(false);
    expect(canStartDrag({ dy: 20, dx: 0, scrollTop: 0 })).toBe(true);
  });

  it('leaves a sideways swipe to whatever is underneath it', () => {
    // A gallery inside a sheet still has to be swipeable.
    expect(canStartDrag({ dy: 10, dx: 40, scrollTop: 0 })).toBe(false);
    expect(canStartDrag({ dy: 40, dx: 10, scrollTop: 0 })).toBe(true);
  });

  it('does not start on an upward drag', () => {
    expect(canStartDrag({ dy: -30, dx: 0, scrollTop: 0 })).toBe(false);
  });
});

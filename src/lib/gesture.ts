/**
 * The arithmetic behind a drag gesture.
 *
 * Separated from the component on purpose. A sheet that dismisses on the wrong
 * flick, or springs back when it should close, is a bug about *numbers* — and a
 * bug about numbers should be provable at a desk rather than chased around a
 * phone. Everything here is pure: given a displacement and a few samples, it
 * answers what to paint and whether to let go. The component owns the pointer
 * events and the DOM; this owns the decision.
 *
 * All distances are CSS pixels and all velocities are pixels per millisecond,
 * because that is what `PointerEvent.clientY` and `event.timeStamp` already give
 * — converting to seconds somewhere in the middle is how a threshold ends up a
 * thousand times out.
 */

/**
 * Past this speed a flick dismisses regardless of how far it travelled.
 *
 * 0.5 px/ms is ~500 px/s: a deliberate downward flick, not a slow reposition.
 * Below it, distance decides, so a careful drag can be taken back by returning
 * the sheet to where it started.
 */
export const DISMISS_VELOCITY = 0.5;

/** Without a flick, the sheet has to be dragged more than a third of its height. */
export const DISMISS_FRACTION = 0.35;

/**
 * How far the sheet may be pulled *past* its open position before it stops
 * moving, in pixels. Small on purpose: this is the "there is nothing more here"
 * signal, not a second axis of travel.
 */
export const OVERDRAG_LIMIT = 72;

/**
 * Resistance for a drag in the direction that has nowhere to go.
 *
 * Pulling a sheet upward past open should move it a little and then refuse,
 * which is what tells a thumb it has reached the end. A hard stop at zero feels
 * broken rather than finished; unlimited travel reads as a layout bug.
 *
 * `distance * limit / (distance + limit)` approaches `limit` and never reaches
 * it: the first few pixels track the finger almost exactly, and the hundredth
 * barely moves. That is the shape a rubber band has, written as one expression
 * with no branches and no magic constants beyond the limit itself.
 */
export function dampOverdrag(distance: number, limit = OVERDRAG_LIMIT): number {
  if (distance <= 0) return 0;
  return (distance * limit) / (distance + limit);
}

/**
 * The translation to paint for a raw finger displacement.
 *
 * Downward is free travel — the sheet is being dismissed and should keep up with
 * the thumb exactly, because any lag there reads as the gesture not working.
 * Upward is damped, and returned as a negative number so the caller can write it
 * straight into a transform without knowing the sign convention.
 */
export function dragOffset(dy: number, limit = OVERDRAG_LIMIT): number {
  return dy >= 0 ? dy : -dampOverdrag(-dy, limit);
}

export interface DragSample {
  /** `clientY`, in CSS pixels. */
  y: number;
  /** `event.timeStamp`, in milliseconds. */
  t: number;
}

/**
 * Velocity over the most recent samples, in px/ms, positive downward.
 *
 * Measured over a window rather than between the last two events, because
 * pointer events arrive in bursts: two samples 1 ms apart turn a 3 px jitter
 * into 3 px/ms, six times the dismissal threshold, and the sheet closes on a
 * gesture that was holding still. 80 ms is long enough to average out the burst
 * and short enough that it describes the end of the gesture rather than its
 * middle.
 *
 * Returns 0 for a single sample, or when every sample shares a timestamp — both
 * of which mean "no information", and neither of which should read as a flick.
 */
export function velocityFrom(samples: readonly DragSample[], windowMs = 80): number {
  if (samples.length < 2) return 0;

  const last = samples[samples.length - 1]!;
  // The oldest sample still inside the window, falling back to the first one so
  // a short gesture is measured over what it has rather than discarded.
  let first = samples[0]!;
  for (let i = samples.length - 1; i >= 0; i -= 1) {
    const sample = samples[i]!;
    if (last.t - sample.t > windowMs) break;
    first = sample;
  }

  const elapsed = last.t - first.t;
  if (elapsed <= 0) return 0;
  return (last.y - first.y) / elapsed;
}

/**
 * Whether releasing here should dismiss.
 *
 * Two independent reasons, either sufficient: the sheet was thrown, or it was
 * carried far enough that leaving it open would be the surprise. An upward drag
 * never dismisses however hard it is flicked — `distance` is clamped at zero —
 * because "pull up harder" must not be a way to close something.
 */
export function shouldDismiss({
  distance,
  height,
  velocity,
  fraction = DISMISS_FRACTION,
  minVelocity = DISMISS_VELOCITY,
}: {
  distance: number;
  height: number;
  velocity: number;
  fraction?: number;
  minVelocity?: number;
}): boolean {
  const travelled = Math.max(0, distance);
  if (travelled === 0) return false;
  if (velocity >= minVelocity) return true;
  return height > 0 && travelled >= height * fraction;
}

/**
 * Whether a downward drag may begin, given what is under the finger.
 *
 * This is the rule that keeps a draggable sheet from eating its own scrolling.
 * A sheet whose content is scrolled down is being read, and pulling down there
 * must scroll back up, not dismiss. Only at the very top — and only for a
 * gesture that is more vertical than horizontal, so a swipe across a carousel
 * inside the sheet is left alone — does the drag take over.
 *
 * `fromHandle` is the deliberate exception: the grab handle is there precisely
 * to offer a place where the gesture always works, whatever the content is doing.
 */
export function canStartDrag({
  dy,
  dx,
  scrollTop,
  fromHandle = false,
}: {
  dy: number;
  dx: number;
  scrollTop: number;
  fromHandle?: boolean;
}): boolean {
  if (fromHandle) return true;
  if (dy <= 0) return false;
  if (scrollTop > 0) return false;
  return Math.abs(dy) > Math.abs(dx);
}

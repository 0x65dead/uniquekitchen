/**
 * The shape a form action reports back to the component that submitted it.
 *
 * This lives in `lib` rather than beside the actions themselves because a
 * `'use server'` module may export *only* async functions — Next rejects a
 * plain object export at invocation time with "A 'use server' file can only
 * export async functions", which takes down every action in that file, not
 * just the offending export. The initial state is a value, so it belongs on
 * this side of the boundary and is imported by both the client components and
 * the actions.
 */

export interface ActionState {
  ok: boolean;
  message: string;
  /**
   * When the result arrived, in epoch milliseconds. Distinguishes a fresh
   * result from the initial render, and orders results when one component
   * holds several actions at once.
   */
  at: number | null;
}

export const IDLE_ACTION_STATE: ActionState = { ok: true, message: '', at: null };

export function actionOk(message: string): ActionState {
  return { ok: true, message, at: Date.now() };
}

export function actionFailed(message: string): ActionState {
  return { ok: false, message, at: Date.now() };
}

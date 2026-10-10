'use client';

/**
 * A bottom sheet, built on the element that already knows how to be a modal.
 *
 * `<dialog>` with `showModal()` brings the focus trap, the Escape handling, the
 * `::backdrop`, the top-layer placement and the inert background with it. Every
 * one of those is a thing hand-rolled modals get subtly wrong — focus escaping to
 * the page behind is the usual one — and none of them is worth re-implementing.
 * The admin's delete confirmation already uses the same element, so this is the
 * house pattern rather than a new one.
 *
 * WHAT THIS ADDS OVER THE NATIVE ELEMENT
 *
 *   - It arrives and leaves. `@starting-style` and `transition-behavior:
 *     allow-discrete` animate the entry in CSS with no JS timers; the exit is the
 *     one place a timer is unavoidable, because `close()` must not run until the
 *     panel has finished travelling.
 *   - It can be thrown away with a thumb. The arithmetic for that lives in
 *     `src/lib/gesture.ts` and is unit-tested; this file owns only the pointer
 *     events and the DOM.
 *
 * WHAT IT DELIBERATELY DOES NOT DO
 *
 *   - It does not lock the page behind it. The usual trick — `overflow: hidden`
 *     on the document — removes the scrollbar and shifts the layout underneath,
 *     which is a CLS regression on every desktop route to fix a mobile papercut.
 *     `overscroll-behavior: contain` on the panel stops scroll chaining, which is
 *     the part that actually feels broken on a phone.
 *   - It is never the only way to reach its contents. Every sheet in this app
 *     wraps something that already exists as a real control or a real page, so a
 *     browser that runs no JavaScript loses the gesture and keeps the function.
 */

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';

import { canStartDrag, dragOffset, shouldDismiss, velocityFrom, type DragSample } from '@/lib/gesture';

import styles from './Sheet.module.css';

/** Long enough for the exit transition; the race below means it is only a floor. */
const EXIT_TIMEOUT_MS = 400;

interface SheetProps {
  open: boolean;
  onClose: () => void;
  /** The accessible name. Rendered as the sheet's heading unless `hideTitle`. */
  title: string;
  hideTitle?: boolean;
  children: ReactNode;
  /**
   * `sheet` stays bottom-anchored at every width; `adaptive` becomes a centred
   * dialog on a large screen, which is where a bottom sheet starts to look like
   * a phone affordance stranded on a desktop.
   */
  variant?: 'sheet' | 'adaptive';
  /** Extra class on the panel, for a sheet that needs its own height or padding. */
  className?: string;
}

export function Sheet({
  open,
  onClose,
  title,
  hideTitle = false,
  children,
  variant = 'adaptive',
  className,
}: SheetProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const headingId = useId();

  /*
   * `open` is the caller's intent; `present` is what the DOM is doing. They
   * differ for exactly as long as the exit transition takes, which is why a
   * closing sheet still renders its children — unmounting them on the first
   * render would animate an empty panel away.
   *
   * `present` is derived rather than stored, and that is not a style choice.
   * This was previously a `present` state set from a guarded render-phase
   * update (`if (open !== previousOpen) setPresent(true)`), and in a production
   * build that update did not reach the commit that opened the dialog: the
   * first open of every sheet in the application rendered an empty panel —
   * handle, heading, close button and nothing else — and only the second open
   * had content. Reading `open` directly cannot have that failure mode, because
   * there is no update to lose: the render in which the caller sets `open` is
   * the render in which the children exist.
   *
   * `mounted` then only has to answer the other half of the question — "were
   * these children on screen a moment ago?" — so they survive the exit
   * transition. It is set in the opening effect and cleared when the exit
   * finishes, and a frame's delay on either is invisible because `open` is
   * already carrying the opening case.
   */
  const [mounted, setMounted] = useState(open);
  const [state, setState] = useState<'open' | 'closed'>(open ? 'open' : 'closed');

  const present = open || mounted;

  /** Pointer bookkeeping. Refs, not state: none of it should cause a render. */
  const drag = useRef<{
    id: number;
    startY: number;
    startX: number;
    active: boolean;
    fromHandle: boolean;
    samples: DragSample[];
  } | null>(null);

  const reducedMotion = () =>
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** Put the panel back where it belongs, with the transition re-enabled. */
  const resetTransform = useCallback(() => {
    const panel = panelRef.current;
    if (!panel) return;
    panel.removeAttribute('data-dragging');
    panel.style.removeProperty('--sheet-drag');
  }, []);

  /* ------------------------------------------------------------- opening -- */

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    // Remember that these children have been on screen, so the exit transition
    // below has something to animate away. `present` does not wait for this.
    setMounted(true);
    resetTransform();
    /*
     * One frame between `showModal()` and the open state, so the browser has a
     * layout to transition *from*. Set in the same tick, the panel is already at
     * its final position when the first style recalculation happens and the
     * entry animation is skipped entirely.
     */
    const frame = requestAnimationFrame(() => setState('open'));
    return () => cancelAnimationFrame(frame);
  }, [open, resetTransform]);

  /* ------------------------------------------------------------- closing -- */

  useEffect(() => {
    if (open) return;
    const dialog = dialogRef.current;
    const panel = panelRef.current;
    if (!dialog?.open) {
      setMounted(false);
      return;
    }

    setState('closed');

    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      dialog.close();
      setMounted(false);
      resetTransform();
    };

    /*
     * A race, not a bet on either mechanism. `transitionend` is the right signal
     * and fires first in the ordinary case; the timeout covers the two cases
     * where it never arrives — reduced motion, where globals.css cuts every
     * duration to 0.01ms and the event can be missed, and a panel that was never
     * laid out because the sheet was closed before it finished opening.
     */
    const onEnd = (event: TransitionEvent) => {
      if (event.target === panel && event.propertyName === 'transform') finish();
    };
    panel?.addEventListener('transitionend', onEnd);
    const timer = window.setTimeout(finish, reducedMotion() ? 0 : EXIT_TIMEOUT_MS);

    return () => {
      panel?.removeEventListener('transitionend', onEnd);
      window.clearTimeout(timer);
    };
  }, [open, resetTransform]);

  /* ------------------------------------------- escape and backdrop taps -- */

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    // Escape fires `cancel`, which would close the element instantly and skip
    // the exit animation. Routing it through `onClose` keeps one way out.
    const onCancel = (event: Event) => {
      event.preventDefault();
      onClose();
    };
    // A click whose target is the dialog itself landed on the backdrop: the
    // panel fills the element, so anything inside targets the panel instead.
    const onClick = (event: MouseEvent) => {
      if (event.target === dialog) onClose();
    };

    dialog.addEventListener('cancel', onCancel);
    dialog.addEventListener('click', onClick);
    return () => {
      dialog.removeEventListener('cancel', onCancel);
      dialog.removeEventListener('click', onClick);
    };
  }, [onClose]);

  /* ---------------------------------------------------------------- drag -- */

  const onPointerDown = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' || reducedMotion()) return;
    const fromHandle = (event.target as HTMLElement).closest(`.${styles.handleZone}`) !== null;
    drag.current = {
      id: event.pointerId,
      startY: event.clientY,
      startX: event.clientX,
      active: false,
      fromHandle,
      samples: [{ y: event.clientY, t: event.timeStamp }],
    };
  }, []);

  const onPointerMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    const panel = panelRef.current;
    if (!current || current.id !== event.pointerId || !panel) return;

    const dy = event.clientY - current.startY;
    const dx = event.clientX - current.startX;
    current.samples.push({ y: event.clientY, t: event.timeStamp });
    // Two hundred samples is several seconds of a gesture; nothing reads further
    // back than the velocity window, so the rest is only memory.
    if (current.samples.length > 200) current.samples.shift();

    if (!current.active) {
      if (!canStartDrag({ dy, dx, scrollTop: bodyRef.current?.scrollTop ?? 0, fromHandle: current.fromHandle })) {
        return;
      }
      current.active = true;
      panel.setAttribute('data-dragging', '');
      // Capture after the decision, so a gesture that turns out to belong to the
      // scroller is never stolen from it.
      panel.setPointerCapture(event.pointerId);
    }

    /*
     * Written as a custom property rather than through React state. A drag
     * produces a pointermove per frame, and a re-render per frame is precisely
     * what makes a hand-rolled sheet feel worse than the native scrolling it
     * replaced.
     */
    panel.style.setProperty('--sheet-drag', `${dragOffset(dy)}px`);
  }, []);

  const endDrag = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const current = drag.current;
      const panel = panelRef.current;
      drag.current = null;
      if (!current || !panel) return;
      if (panel.hasPointerCapture(event.pointerId)) panel.releasePointerCapture(event.pointerId);
      if (!current.active) return;

      const distance = event.clientY - current.startY;
      const dismiss = shouldDismiss({
        distance,
        height: panel.getBoundingClientRect().height,
        velocity: velocityFrom(current.samples),
      });

      resetTransform();
      if (dismiss) onClose();
    },
    [onClose, resetTransform],
  );

  /* -------------------------------------------------------------- render -- */

  return (
    <dialog
      ref={dialogRef}
      className={styles.dialog}
      data-state={state}
      data-variant={variant}
      aria-labelledby={headingId}
    >
      <div
        ref={panelRef}
        className={`${styles.panel}${className ? ` ${className}` : ''}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <div className={styles.handleZone}>
          <span className={styles.handle} aria-hidden="true" />
        </div>

        <div className={styles.header}>
          <h2 id={headingId} className={hideTitle ? 'uk-visually-hidden' : styles.title}>
            {title}
          </h2>
          {/*
           * The gesture's twin. Dragging is the quick way out and this is the
           * one that works with a keyboard, a switch, a screen reader, or a
           * thumb that never learned the gesture exists.
           */}
          <button type="button" className={styles.close} onClick={onClose}>
            <span className="uk-visually-hidden">Close</span>
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false">
              <path
                d="M6 6l12 12M18 6L6 18"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        <div ref={bodyRef} className={styles.body}>
          {present ? children : null}
        </div>
      </div>
    </dialog>
  );
}

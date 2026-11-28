'use client';

import { useCallback, useEffect, useMemo, useRef, type RefObject } from 'react';

/** Distance from the end that counts as reading the latest message. */
const PIN_DISTANCE = 40;

function reducedMotion() {
  return (
    document.documentElement.dataset.reduceMotion === 'true' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/** Ease a fraction of the remaining distance each frame while pinned. */
function glide(
  node: HTMLElement,
  followingRef: RefObject<boolean>,
  frame: RefObject<number>,
) {
  frame.current = 0;
  if (!followingRef.current) return;
  const target = node.scrollHeight - node.clientHeight;
  const gap = target - node.scrollTop;
  if (gap <= 1) {
    node.scrollTop = target;
    return;
  }
  node.scrollTop += Math.max(1, Math.ceil(gap * 0.28));
  frame.current = requestAnimationFrame(() => glide(node, followingRef, frame));
}

/**
 * Keeps a transcript pinned to its end while it grows. `following` is the
 * single source of truth: only the organizer's own scrolling (wheel, touch,
 * keys, scrollbar) unpins it, so programmatic glides and late layout growth
 * never mistake themselves for reading history. Returning within
 * PIN_DISTANCE of the end pins it again.
 */
export function useChatFollow(
  viewportRef: RefObject<HTMLDivElement | null>,
  followingRef: RefObject<boolean>,
) {
  const frame = useRef(0);
  const intentUntil = useRef(0);
  const holding = useRef(false);

  const stop = useCallback(() => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
  }, []);

  /** Glide to the end, easing the remaining distance each frame. */
  const toEnd = useCallback(
    (instant = false) => {
      const node = viewportRef.current;
      if (!node) return;
      if (instant || reducedMotion()) {
        stop();
        node.scrollTop = node.scrollHeight;
        return;
      }
      if (frame.current) return;
      frame.current = requestAnimationFrame(() =>
        glide(node, followingRef, frame),
      );
    },
    [followingRef, stop, viewportRef],
  );

  useEffect(() => {
    const node = viewportRef.current;
    if (!node) return;
    const intent = (ms: number) => {
      intentUntil.current = Math.max(intentUntil.current, performance.now() + ms);
    };
    const unpin = () => {
      followingRef.current = false;
      stop();
    };
    const wheel = (event: WheelEvent) => {
      intent(250);
      if (event.deltaY < 0) unpin();
    };
    const touchstart = () => {
      holding.current = true;
      intent(250);
    };
    // Momentum scrolling continues after the finger lifts.
    const touchend = () => {
      holding.current = false;
      intent(1200);
    };
    const keydown = (event: KeyboardEvent) => {
      if (event.target !== node) return;
      if (['ArrowUp', 'PageUp', 'Home'].includes(event.key)) {
        intent(600);
        unpin();
      } else if (['ArrowDown', 'PageDown', 'End', ' '].includes(event.key))
        intent(600);
    };
    // Dragging the scrollbar targets the scroller itself.
    const pointerdown = (event: PointerEvent) => {
      if (event.target === node) holding.current = true;
    };
    const pointerup = () => {
      if (!holding.current) return;
      holding.current = false;
      intent(300);
    };
    node.addEventListener('wheel', wheel, { passive: true });
    node.addEventListener('touchstart', touchstart, { passive: true });
    node.addEventListener('touchend', touchend, { passive: true });
    node.addEventListener('touchcancel', touchend, { passive: true });
    node.addEventListener('keydown', keydown);
    node.addEventListener('pointerdown', pointerdown);
    window.addEventListener('pointerup', pointerup);
    return () => {
      stop();
      node.removeEventListener('wheel', wheel);
      node.removeEventListener('touchstart', touchstart);
      node.removeEventListener('touchend', touchend);
      node.removeEventListener('touchcancel', touchend);
      node.removeEventListener('keydown', keydown);
      node.removeEventListener('pointerdown', pointerdown);
      window.removeEventListener('pointerup', pointerup);
    };
  }, [followingRef, stop, viewportRef]);

  /** Update the pin from a scroll event; returns the distance from the end. */
  const observe = useCallback(
    (node: HTMLElement) => {
      const distance = node.scrollHeight - node.scrollTop - node.clientHeight;
      if (distance <= PIN_DISTANCE) followingRef.current = true;
      else if (holding.current || performance.now() < intentUntil.current) {
        followingRef.current = false;
        stop();
      }
      return distance;
    },
    [followingRef, stop],
  );

  return useMemo(() => ({ toEnd, observe, stop }), [toEnd, observe, stop]);
}

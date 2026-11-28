'use client';

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { Pause, Play } from 'lucide-react';

/**
 * Steps a looping product scene. Each entry is how long its step stays on
 * screen. The scene runs only while visible, uncovered and not paused;
 * reduced motion holds the complete `rest` step, which is also the
 * server-rendered state. `held` marks a moving scene that is not running, so
 * its CSS animations can pause with it.
 */
export function useLoop<T extends HTMLElement>(
  durations: readonly number[],
  rest = durations.length - 1,
) {
  const ref = useRef<T>(null);
  const [step, setStep] = useState(rest);
  const [visible, setVisible] = useState(false);
  const [paused, setPaused] = useState(false);
  const [moving, setMoving] = useState(false);
  const [covered, setCovered] = useState(false);

  useEffect(() => {
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => {
      setMoving(!motion.matches);
      if (motion.matches) setStep(rest);
    };
    update();
    motion.addEventListener('change', update);
    return () => motion.removeEventListener('change', update);
  }, [rest]);

  useEffect(() => {
    const element = ref.current;
    if (!element || !moving) return;
    // Rewind just before the scene arrives so it starts from its first step.
    const arm = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        arm.disconnect();
        setStep(0);
      },
      { rootMargin: '0px 0px 40% 0px' },
    );
    const view = new IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting),
      { threshold: 0.35 },
    );
    arm.observe(element);
    view.observe(element);
    return () => {
      arm.disconnect();
      view.disconnect();
    };
  }, [moving]);

  // Another screen, such as Contact, makes the landing inert while it covers
  // it; IntersectionObserver still reports the scene as visible then.
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const update = () => setCovered(Boolean(element.closest('[inert]')));
    update();
    const watch = new MutationObserver(update);
    for (let node = element.parentElement; node; node = node.parentElement)
      watch.observe(node, { attributes: true, attributeFilter: ['inert'] });
    return () => watch.disconnect();
  }, []);

  const running = moving && visible && !paused && !covered;
  useEffect(() => {
    if (!running) return;
    const timer = window.setTimeout(
      () => setStep((current) => (current + 1) % durations.length),
      durations[step],
    );
    return () => window.clearTimeout(timer);
  }, [running, step, durations]);

  const held = moving && !running;
  return { ref, step, moving, running, held, paused, setPaused };
}

/** Keeps a scene's transcript on its newest message, like Studio Chat. */
export function usePinnedEnd(
  ref: RefObject<HTMLElement | null>,
  step: number,
  smooth: boolean,
) {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    const pin = () => {
      element.style.paddingBottom = '';
      const padding = parseFloat(getComputedStyle(element).paddingBottom);
      element.style.paddingBottom = `${padding + wholeRowRoom(element)}px`;
      element.scrollTo({
        top: element.scrollHeight,
        behavior: smooth ? 'smooth' : 'auto',
      });
    };
    pin();
    // Posters can finish loading after a step renders, and the window can be
    // resized; re-pin on later size changes, not the initial report.
    let initial = true;
    const resized = new ResizeObserver(() => {
      if (initial) initial = false;
      else pin();
    });
    resized.observe(element);
    for (const child of element.children) resized.observe(child);
    return () => resized.disconnect();
  }, [ref, step, smooth]);
}

/**
 * The change to the transcript's bottom padding that ends it with no row cut
 * by its top edge, moving it as little as possible: down into the padding, or
 * up to hide a row. A run counts its heading and each tool as rows; the
 * newest row stays in view.
 */
function wholeRowRoom(list: HTMLElement) {
  const box = list.getBoundingClientRect();
  const end = list.scrollHeight - list.clientHeight;
  const rows = [...list.children]
    .flatMap((child) =>
      child.querySelector('li')
        ? [child.firstElementChild!, ...child.querySelectorAll('li')]
        : [child],
    )
    .map((row) => row.getBoundingClientRect())
    .filter((row) => row.height > 0)
    .map((row) => ({
      top: row.top - box.top + list.scrollTop - end,
      bottom: row.bottom - box.top + list.scrollTop - end,
    }));
  const padding = parseFloat(getComputedStyle(list).paddingBottom);
  const whole = (room: number) =>
    rows
      .slice(0, -1)
      .every((row) => row.top >= room - 0.5 || row.bottom <= room + 0.5);
  return (
    [0, ...rows.flatMap((row) => [row.top, row.bottom])]
      .filter((room) => room >= -padding && whole(room))
      .sort((a, b) => Math.abs(a) - Math.abs(b))[0] ?? 0
  );
}

export function LoopToggle({
  paused,
  onChange,
  className,
}: {
  paused: boolean;
  onChange: (paused: boolean) => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      className={className}
      aria-label={paused ? 'Play animation' : 'Pause animation'}
      onClick={() => onChange(!paused)}
    >
      {paused ? (
        <Play
          size={14}
          strokeWidth={2}
          fill="currentColor"
          aria-hidden="true"
        />
      ) : (
        <Pause
          size={14}
          strokeWidth={2}
          fill="currentColor"
          aria-hidden="true"
        />
      )}
    </button>
  );
}

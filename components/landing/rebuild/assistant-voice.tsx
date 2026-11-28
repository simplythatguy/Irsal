'use client';

import { lazy, Suspense, useEffect, useState, type CSSProperties } from 'react';
import {
  CalendarCheck,
  Check,
  ChevronDown,
  Image as ImageIcon,
  ImagePlus,
  LoaderCircle,
  Mic,
  Send,
  X,
  type LucideIcon,
} from 'lucide-react';
import { PosterImage } from './poster-image';
import { LoopToggle, useLoop } from './use-loop';
import styles from './landing-story.module.css';

// The WebGL orb loads after the page; until then the plain blue disc stands in.
const LandingOrb = lazy(() =>
  import('./landing-orb').then((module) => ({ default: module.LandingOrb })),
);

/**
 * One spoken request handled in Studio Chat, drawn with the same transcript,
 * activity rows and voice controls as the product. The orb is the Studio's own
 * renderer. It loops while on screen; nothing is recorded or sent.
 */

const request =
  'Make a poster for Saturday, get posts ready for Instagram, LinkedIn and X for Friday at 6, and tell me how many spots are left.';
const reply =
  'Your poster is ready. Three posts are set for Friday at 6:00 PM and are waiting for your review. 16\u00a0of\u00a080 spots are left.';
const tools: { icon: LucideIcon; label: string; done: string }[] = [
  { icon: ImageIcon, label: 'Create poster', done: 'Completed' },
  {
    icon: Send,
    label: 'Prepare posts for Instagram, LinkedIn and X',
    done: 'Needs review',
  },
  { icon: CalendarCheck, label: 'Read guest list', done: 'Completed' },
];

/* Step 0 hears the request, 1 thinks, 2–4 run each tool, 5 speaks and 6
   listens again. Each entry is how long that step stays on screen. */
const steps = [1900, 800, 1200, 1200, 900, 3600, 3400] as const;
const elapsed = ['', '1s', '3s', '14s', '26s', '31s', '31s'];
const FINAL = steps.length - 1;

/** The Studio orb, driven by a scripted level while someone is talking. */
function Orb({ talking, moving }: { talking: boolean; moving: boolean }) {
  const [level, setLevel] = useState(0);
  useEffect(() => {
    if (!talking) return;
    const started = performance.now();
    const timer = window.setInterval(() => {
      const t = (performance.now() - started) / 1000;
      setLevel(0.45 + 0.35 * Math.sin(t * 7.3) * Math.sin(t * 2.1));
    }, 90);
    return () => window.clearInterval(timer);
  }, [talking]);
  return (
    <Suspense fallback={<span className="voice-orb-artwork" aria-hidden="true" />}>
      <LandingOrb level={talking ? level : 0} moving={moving} />
    </Suspense>
  );
}

export function AssistantScene({
  className,
  style,
  toggleClassName,
}: {
  className?: string;
  style?: CSSProperties;
  toggleClassName?: string;
}) {
  const {
    ref,
    step,
    moving,
    running: playing,
    held,
    paused,
    setPaused,
  } = useLoop<HTMLElement>(steps);
  const running = step >= 1 && step < 5;
  const status =
    step === 0 || step === FINAL
      ? 'Listening'
      : step === 5
        ? 'Speaking'
        : 'Thinking';
  return (
    <>
      <figure
        ref={ref}
        className={`${styles.window} ${styles.assistant} ${className ?? ''}`}
        style={style}
        aria-label="Example: one spoken request, handled in Irsal Chat"
        data-assistant-demo
        data-fill
        data-step={step}
        data-paused={held || undefined}
      >
        <ol className={styles.transcript}>
          <li className={styles.userTurn}>
            <span className={styles.chatAuthor}>
              <Mic size={12} aria-label="Voice message" />
            </span>
            {request}
          </li>
          <li className={styles.run} data-pending={step < 1 || undefined}>
            <div className={styles.runHeading}>
              {running ? (
                <LoaderCircle className={styles.spin} aria-hidden="true" />
              ) : (
                <Check aria-hidden="true" />
              )}
              <span className={running ? styles.shimmer : undefined}>
                {running ? 'Working' : 'Completed'}
              </span>
              <Mic aria-label="Voice request" />
              <span className={styles.elapsed}>{elapsed[step]}</span>
            </div>
            <ul aria-label="Tool activity">
              {tools.map(({ icon: Icon, label, done }, index) => {
                const at = index + 2;
                const working = step === at;
                return (
                  <li
                    key={label}
                    data-pending={step < at || undefined}
                    data-review={
                      (!working && done === 'Needs review') || undefined
                    }
                  >
                    <Icon aria-hidden="true" />
                    <span className={working ? styles.shimmer : undefined}>
                      {label}
                    </span>
                    <span className={styles.toolStatus}>
                      {working ? 'Working' : done}
                    </span>
                    <ChevronDown
                      className={styles.disclosure}
                      aria-hidden="true"
                    />
                  </li>
                );
              })}
            </ul>
          </li>
          <li
            className={styles.assistantTurn}
            data-pending={step < 5 || undefined}
          >
            <span className={styles.chatAuthor}>Irsal</span>
            <p>{reply}</p>
            <span className={styles.chatResult}>
              <PosterImage id="f1-watch-night" sizes="72px" preload />
            </span>
          </li>
        </ol>
        <div className={styles.voiceBar} aria-hidden="true">
          <div className={styles.voiceControls}>
            <span className={styles.voiceUtility}>
              <ImagePlus />
            </span>
            <span className={styles.voiceOrb}>
              <Orb
                talking={playing && (step === 0 || step === 5)}
                moving={playing}
              />
            </span>
            <span className={styles.voiceUtility}>
              <X />
            </span>
          </div>
          <span className={styles.voiceStatus}>{status}</span>
        </div>
      </figure>
      {moving && (
        <LoopToggle
          paused={paused}
          onChange={setPaused}
          className={toggleClassName}
        />
      )}
    </>
  );
}

'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  CalendarCheck,
  Check,
  ChevronRight,
  Copy,
  Image,
  ImagePlus,
  ListChecks,
  Mic,
  PencilLine,
  X,
} from 'lucide-react';
import { PosterImage } from './poster-image';
import { TipButton, cx, reducedMotion, useSheet } from './studio-demo-parts';
import { createRows, type DemoEvent, type ToolKind } from './studio-demo-data';
import base from './studio-demo.module.css';
import styles from './studio-demo-sheets.module.css';

const icon = { size: 16, strokeWidth: 2, 'aria-hidden': true } as const;

/* Create: one sentence fills a new event, then its poster arrives. */

/** 0 waits for the sentence; 1 names it; 2 to 5 fill rows; 6 adds the poster. */
const FILLED = 6;

export function CreateSheet({
  event,
  onClose,
}: {
  event: DemoEvent;
  onClose: () => void;
}) {
  const [filled, setFilled] = useState(0);
  const [typed, setTyped] = useState(false);
  const sentence =
    event.conversation[0].from === 'user' ? event.conversation[0].text : '';
  const timers = useRef<number[]>([]);
  const { first, onKeyDown } = useSheet<HTMLButtonElement>(onClose);
  useEffect(() => () => timers.current.forEach(window.clearTimeout), []);

  function fill() {
    if (filled) return;
    if (reducedMotion()) return setFilled(FILLED);
    let at = 0;
    for (let step = 1; step <= FILLED; step++) {
      at += step === FILLED ? 1600 : 420;
      timers.current.push(window.setTimeout(() => setFilled(step), at));
    }
  }

  const rowStep = (index: number) => Math.min(index + 2, 5);

  return (
    <div
      role="presentation"
      className={cx(base.scrim, styles.createLayer)}
      onPointerDown={(pointer) => {
        if (pointer.target === pointer.currentTarget) onClose();
      }}
      onKeyDown={onKeyDown}
    >
      {/* oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- The replica's sheet stays inside its frame; a native dialog would leave the scaled canvas. */}
      <div className={styles.create} role="dialog" aria-label="New event">
        <div className={styles.createHead}>
          <h3>
            {filled ? (
              <span data-fresh={filled === 1 || undefined}>{event.title}</span>
            ) : (
              'New event'
            )}
          </h3>
          <TipButton
            ref={first}
            label="Close"
            className={cx(base.icon, styles.close)}
            onClick={onClose}
          >
            <X {...icon} />
          </TipButton>
        </div>
        <div className={styles.createBody}>
          <div className={styles.cover} aria-live="polite">
            {filled === FILLED ? (
              <PosterImage
                id={event.posters[0].artwork}
                sizes="(max-width: 699px) 45vw, 250px"
              />
            ) : (
              <>
              <p className={styles.coverName} data-empty={!filled || undefined}>
                {filled ? event.title : 'Untitled event'}
              </p>
              <span className={styles.coverMeta}>
                <span>
                  {filled >= 2 ? createRows[0].filled : createRows[0].start}
                </span>
                {filled >= 3 && <span>{createRows[1].filled}</span>}
                {filled ? (
                  <span className={styles.making}>
                    <span className={styles.spinner} aria-hidden="true" />
                    Making poster
                  </span>
                ) : (
                  <span
                    className={cx(base.outlined, styles.make)}
                    aria-hidden="true"
                  >
                    Make poster
                  </span>
                )}
              </span>
              </>
            )}
          </div>
          <dl className={styles.values}>
            {createRows.map((row, index) => (
              <div key={row.label}>
                <dt>{row.label}</dt>
                <dd>
                  {filled >= rowStep(index) ? (
                    <span data-fresh={filled === rowStep(index) || undefined}>
                      {row.filled}
                    </span>
                  ) : (
                    row.start
                  )}
                </dd>
                <ChevronRight className={styles.chevron} {...icon} />
              </div>
            ))}
          </dl>
        </div>
        <div className={styles.publish}>
          <span
            className={base.primary}
            aria-disabled={filled < FILLED || undefined}
            aria-hidden="true"
          >
            Publish
          </span>
        </div>
        <div className={cx(base.composer, styles.createField)} data-raised>
          <button
            type="button"
            className={base.composerField}
            data-typed={(typed && !filled) || undefined}
            aria-label="Fill in the example event"
            disabled={filled > 0}
            onClick={() => setTyped(true)}
          >
            {filled
              ? 'Describe a change…'
              : typed
                ? sentence
                : 'Name it, or describe it…'}
          </button>
          <span className={base.composerAction} aria-hidden="true">
            <Mic {...icon} />
          </span>
          <TipButton
            label="Send"
            side="top"
            className={base.send}
            data-ready={(typed && !filled) || undefined}
            disabled={!typed || filled > 0}
            onClick={fill}
          >
            <ArrowUp {...icon} />
          </TipButton>
        </div>
      </div>
    </div>
  );
}

/* Chat: the event's one conversation in a sheet under the top bar. */

const toolIcons: Record<ToolKind, typeof Image> = {
  details: PencilLine,
  date: CalendarCheck,
  plan: ListChecks,
  poster: Image,
};

export function ChatSheet({
  event,
  onClose,
  onPoster,
}: {
  event: DemoEvent;
  onClose: () => void;
  onPoster: () => void;
}) {
  const { first, onKeyDown } = useSheet<HTMLButtonElement>(onClose);
  return (
    <div className={styles.chatFrame} role="presentation" onKeyDown={onKeyDown}>
      <div
        role="presentation"
        className={cx(base.scrim, styles.chatScrim)}
        data-under-bar
        onPointerDown={onClose}
      />
      <aside
        className={styles.chatSheet}
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- The replica's sheet stays inside its frame; a native dialog would leave the scaled canvas.
        role="dialog"
        aria-label="Conversation"
      >
        <header className={styles.chatHead}>
          <h3>Conversation</h3>
          <TipButton
            ref={first}
            label="Close conversation"
            className={cx(base.icon, styles.chatClose)}
            onClick={onClose}
          >
            <X {...icon} />
          </TipButton>
        </header>
        <ChatThread event={event} onPoster={onPoster} />
        <div className={styles.chatDock}>
          <div className={base.composer} data-raised aria-hidden="true">
            <span className={base.composerAction}>
              <ImagePlus {...icon} size={19} />
            </span>
            <span className={base.composerField}>Ask Irsal…</span>
            <span className={base.composerAction}>
              <Mic {...icon} size={18} />
            </span>
            <span className={base.send}>
              <ArrowUp {...icon} size={18} />
            </span>
          </div>
        </div>
      </aside>
    </div>
  );
}

/** Plays the scripted exchange once each time the sheet opens. */
function ChatThread({
  event,
  onPoster,
}: {
  event: DemoEvent;
  onPoster: () => void;
}) {
  const thread = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(event.conversation.length);

  useLayoutEffect(() => {
    const element = thread.current;
    if (!element || reducedMotion()) return;
    setShown(0);
    let timers: number[] = [];
    let at = 200;
    event.conversation.forEach((message, index) => {
      timers.push(window.setTimeout(() => setShown(index + 1), at));
      at += message.from === 'user' ? 600 : 1500;
    });
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onMotionChange = () => {
      if (!motion.matches) return;
      timers.forEach((timer) => window.clearTimeout(timer));
      timers = [];
      setShown(event.conversation.length);
    };
    motion.addEventListener('change', onMotionChange);
    return () => {
      motion.removeEventListener('change', onMotionChange);
      timers.forEach((timer) => window.clearTimeout(timer));
      timers = [];
    };
  }, [event]);

  // Pinned to the newest message; earlier turns pass under the top fade.
  useLayoutEffect(() => {
    const element = thread.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [shown]);

  return (
    <div ref={thread} className={styles.thread}>
      <ol aria-label={`${event.title} conversation`}>
        {event.conversation.slice(0, shown).map((message, index) => {
          if (message.from === 'user')
            return (
              <li key={index} className={styles.user}>
                <p>{message.text}</p>
                <span className={styles.copy} aria-hidden="true">
                  <Copy {...icon} />
                </span>
              </li>
            );
          return (
            <li key={index} className={styles.assistant}>
              <span className={styles.author}>
                {/* oxlint-disable-next-line next/no-img-element */}
                <img src="/landing/irsal-mark.png" width={16} height={14} alt="" />
                Irsal
                <span className={styles.elapsed}>{message.elapsed}</span>
              </span>
              <ul className={styles.tools} aria-label="Completed steps">
                {message.tools.map((tool) => {
                  const Glyph = toolIcons[tool.kind];
                  return (
                    <li key={tool.label}>
                      <Glyph size={15} strokeWidth={2} aria-hidden="true" />
                      <span>{tool.label}</span>
                      <Check
                        className={styles.toolDone}
                        size={15}
                        strokeWidth={2.25}
                        aria-label="Completed"
                      />
                    </li>
                  );
                })}
              </ul>
              <p>{message.text}</p>
              {message.poster && (
                <TipButton
                  label="Open in Poster"
                  className={styles.chatPoster}
                  style={{ aspectRatio: message.poster.aspect }}
                  onClick={onPoster}
                >
                  <PosterImage
                    id={message.poster.artwork}
                    format={message.poster.format}
                    sizes="200px"
                  />
                </TipButton>
              )}
              <span className={styles.copy} aria-hidden="true">
                <Copy {...icon} />
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

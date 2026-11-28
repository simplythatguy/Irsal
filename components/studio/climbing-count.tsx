'use client';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { motionMs } from '@/lib/motion';

/* Last value each count showed in this tab, so returning to a screen climbs
   from what the organizer last saw rather than from zero. */
const seen = new Map<string, number>();

const easeOut = (t: number) => 1 - (1 - t) ** 3;

/**
 * A tabular number that climbs from the last value it showed (per `id`) to
 * `value`. Screen readers hear `phrase` once, politely, after it changes.
 */
export function ClimbingCount({
  id,
  value,
  phrase,
  className,
  format = (n) => n.toLocaleString(),
}: {
  id: string;
  value: number;
  phrase?: string;
  className?: string;
  format?: (value: number) => string;
}) {
  const [shown, setShown] = useState(() => seen.get(id) ?? value);
  const [climbing, setClimbing] = useState(false);
  const frame = useRef(0);
  const from = useRef(shown);

  useEffect(() => {
    const start = from.current;
    seen.set(id, value);
    if (start === value) return;
    const duration = motionMs('--ds-dur-count', 600);
    let began = 0;
    const step = (now: number) => {
      if (!began) began = now;
      const t = duration ? Math.min(1, (now - began) / duration) : 1;
      const next = Math.round(start + (value - start) * easeOut(t));
      from.current = next;
      setShown(next);
      setClimbing(t < 1);
      if (t < 1) frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame.current);
  }, [id, value]);

  return (
    <>
      <span
        className={className ? `ds-count ${className}` : 'ds-count'}
        data-climbing={climbing || undefined}
        aria-hidden={phrase ? true : undefined}
      >
        {/* Keyed by the value, so each new number rises into place as the count ticks. */}
        <span key={shown} data-step={climbing || undefined}>
          {format(shown)}
        </span>
      </span>
      {phrase && (
        <output className="sr-only" aria-live="polite">
          {phrase}
        </output>
      )}
    </>
  );
}

/** A small filled circle whose tick draws once when `draw` is set. */
export function DrawnTick({
  size = 20,
  draw = false,
  className,
  label,
}: {
  size?: number;
  draw?: boolean;
  className?: string;
  label?: string;
}) {
  return (
    <svg
      className={className ? `ds-tick ${className}` : 'ds-tick'}
      data-draw={draw || undefined}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <circle cx="12" cy="12" r="12" />
      <path d="M7 12.5 10.5 16 17 8.5" />
    </svg>
  );
}

/**
 * A thin progress track that grows to `value / max` and turns to the success
 * ink when full. It is decorative: pair it with a count that carries the phrase.
 */
export function ProgressTrack({
  value,
  max,
  className,
}: {
  value: number;
  max: number;
  className?: string;
}) {
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <span
      className={className ? `ds-track ${className}` : 'ds-track'}
      aria-hidden="true"
      data-complete={max > 0 && value >= max ? '' : undefined}
    >
      <span style={{ '--ds-track-ratio': ratio } as CSSProperties} />
    </span>
  );
}

'use client';

import { useEffect, useId, useRef, type ComponentProps } from 'react';
import { PosterImage } from './poster-image';
import type { DemoPoster, PlatformId } from './studio-demo-data';
import styles from './studio-demo.module.css';

export const reducedMotion = () =>
  typeof window !== 'undefined' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const cx = (...names: (string | false | undefined)[]) =>
  names.filter(Boolean).join(' ');

/** An icon-only button with a linked text tooltip on hover and focus. */
export function TipButton({
  label,
  side,
  children,
  className,
  ...props
}: ComponentProps<'button'> & { label: string; side?: 'top' }) {
  const id = useId();
  return (
    <button
      type="button"
      {...props}
      className={cx(styles.tipHost, className)}
      aria-label={label}
      data-ui-tooltip={id}
    >
      {children}
      <span role="tooltip" id={id} className={styles.tooltip} data-side={side}>
        {label}
      </span>
    </button>
  );
}

export function PlatformLogo({
  id,
  size = 25,
}: {
  id: PlatformId;
  size?: number;
}) {
  return (
    <picture>
      {/* oxlint-disable-next-line next/no-img-element */}
      <img
        src={`/landing/platform-icons/${id}.svg`}
        alt=""
        width={size}
        height={size}
        draggable={false}
      />
    </picture>
  );
}

/** A complete poster with Studio's light behind it: a blurred copy of itself. */
export function GlowPoster({
  poster,
  sizes,
  eager = false,
  className,
}: {
  poster: DemoPoster;
  sizes: string;
  eager?: boolean;
  className?: string;
}) {
  return (
    <span className={cx(styles.glow, className)}>
      <span className={styles.glowLight} aria-hidden="true">
        <PosterImage id={poster.artwork} format={poster.format} sizes={sizes} />
      </span>
      <PosterImage
        id={poster.artwork}
        format={poster.format}
        sizes={sizes}
        eager={eager}
      />
    </span>
  );
}

/** Moves focus into a sheet as it opens and closes it on Escape. */
export function useSheet<T extends HTMLElement>(onClose: () => void) {
  const first = useRef<T>(null);
  useEffect(() => first.current?.focus({ preventScroll: true }), []);
  const onKeyDown = (event: { key: string }) => {
    if (event.key === 'Escape') onClose();
  };
  return { first, onKeyDown };
}

'use client';
/* oxlint-disable jsx-a11y/prefer-tag-over-role -- Fullscreen API excludes <dialog>; this modal implements focus trapping and Escape. */
import { useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Minimize2 } from 'lucide-react';
import { dimensions, type DesignCanvas } from '@/lib/document';
import { Poster, PosterImageRecovery } from './poster';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';

type Frame = { left: number; top: number; width: number; height: number };
export type FullscreenPoster = {
  canvas: DesignCanvas;
  source: HTMLElement;
  frame: Frame;
  trigger: HTMLButtonElement;
};

/** The canvas stays mounted; only its selected complete image is presented. */
export function PosterFullscreen({
  poster,
  container,
  reduceMotion,
  onClose,
}: {
  poster: FullscreenPoster;
  container: RefObject<HTMLDivElement | null>;
  reduceMotion: boolean;
  onClose: () => void;
}) {
  const [frame, setFrame] = useState(poster.frame);
  const [shown, setShown] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  const close = useRef<() => void>(() => {});
  useEffect(() => {
    const root = container.current;
    if (!root) return;
    const shell = document.querySelector<HTMLElement>('.zen-shell');
    const wasInert = shell?.inert ?? false;
    if (shell) shell.inert = true;
    const reduced =
      reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;
    let disposed = false;
    let closing = false;
    let hadFullscreen = document.fullscreenElement === root;
    let timer = 0;
    let frameId = 0;
    const fit = () => {
      if (closing || disposed) return;
      const size = dimensions(poster.canvas.document, poster.canvas.format);
      const width = Math.min(
        innerWidth - 40,
        ((innerHeight - 112) * size.width) / size.height,
      );
      const height = (width * size.height) / size.width;
      setFrame({
        left: (innerWidth - width) / 2,
        top: (innerHeight - height) / 2 - 12,
        width,
        height,
      });
      setShown(true);
    };
    const finish = () => {
      if (closing || disposed) return;
      closing = true;
      // Wait for the normal viewport and canvas observer to settle after Escape.
      cancelAnimationFrame(frameId);
      frameId = requestAnimationFrame(() => {
        frameId = requestAnimationFrame(() => {
          const rect = poster.source.isConnected
            ? poster.source.getBoundingClientRect()
            : poster.frame;
          setFrame({
            left: rect.left,
            top: rect.top,
            width: rect.width,
            height: rect.height,
          });
          setShown(false);
          timer = window.setTimeout(
            () => {
              if (disposed) return;
              if (shell) shell.inert = wasInert;
              onClose();
              if (poster.trigger.isConnected)
                poster.trigger.focus({ preventScroll: true });
            },
            reduced ? 0 : 340,
          );
        });
      });
    };
    close.current = () => {
      if (closing || disposed) return;
      if (document.fullscreenElement === root)
        void document.exitFullscreen().catch(finish);
      else finish();
    };
    const fullscreenChanged = () => {
      if (document.fullscreenElement === root) {
        hadFullscreen = true;
        fit();
      } else if (hadFullscreen) finish();
    };
    const recoverFocus = () => {
      if (closing || disposed || !root.isConnected) return;
      const active = document.activeElement;
      if (!root.contains(active) || active?.matches(':disabled'))
        closeButton.current?.focus({ preventScroll: true });
    };
    const keydown = (event: KeyboardEvent) => {
      if (disposed || !root.isConnected) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        close.current();
      } else if (event.key === 'Tab') {
        event.preventDefault();
        event.stopPropagation();
        const controls = Array.from(
          root.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
        );
        const current = controls.indexOf(
          document.activeElement as HTMLButtonElement,
        );
        const next =
          current < 0
            ? event.shiftKey
              ? controls.length - 1
              : 0
            : (current + (event.shiftKey ? -1 : 1) + controls.length) %
              controls.length;
        (controls[next] ?? closeButton.current)?.focus();
      }
    };
    // A disabled or removed Retry can leave focus on BODY. This modal owns
    // keyboard input until it closes, including the Fullscreen API fallback.
    const focusObserver = new MutationObserver(recoverFocus);
    focusObserver.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['disabled'],
    });
    document.addEventListener('fullscreenchange', fullscreenChanged);
    document.addEventListener('keydown', keydown, true);
    document.addEventListener('focusin', recoverFocus, true);
    window.addEventListener('resize', fit);
    closeButton.current?.focus({ preventScroll: true });
    frameId = requestAnimationFrame(fit);
    return () => {
      disposed = true;
      close.current = () => {};
      focusObserver.disconnect();
      clearTimeout(timer);
      cancelAnimationFrame(frameId);
      document.removeEventListener('fullscreenchange', fullscreenChanged);
      document.removeEventListener('keydown', keydown, true);
      document.removeEventListener('focusin', recoverFocus, true);
      window.removeEventListener('resize', fit);
      if (shell) shell.inert = wasInert;
      if (document.fullscreenElement === root)
        void document.exitFullscreen().catch(() => {});
    };
  }, [container, onClose, poster, reduceMotion]);
  return createPortal(
    <div
      ref={container}
      className="poster-fullscreen"
      role="dialog"
      aria-modal="true"
      aria-label="Fullscreen poster"
      data-shown={shown || undefined}
      data-reduce-motion={reduceMotion || undefined}
    >
      <div className="poster-fullscreen-frame" style={frame}>
        <PosterImageRecovery value>
          <Poster
            document={poster.canvas.document}
            format={poster.canvas.format}
          />
        </PosterImageRecovery>
      </div>
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              ref={closeButton}
              type="button"
              className="poster-fullscreen-close"
              aria-label="Minimize poster"
              onClick={() => close.current()}
            />
          }
        >
          <Minimize2 size={21} />
        </TooltipTrigger>
        <TooltipContent role="tooltip" container={container} side="bottom">
          Minimize poster · Escape
        </TooltipContent>
      </Tooltip>
    </div>,
    document.body,
  );
}

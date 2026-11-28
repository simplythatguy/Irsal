'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { ChatSheetSlotProps } from './event-slots';

function openDialogAbove() {
  return !!document.querySelector('[role="dialog"][data-open], [role="alertdialog"][data-open]');
}

function reducedMotion() {
  return (
    document.documentElement.dataset.reduceMotion === 'true' ||
    matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * The event conversation as a second frame beside the current screen (a sheet on phones). The screen
 * stays mounted and narrows beside it, so closing returns to the same place and scroll position; the
 * shell maps `open` to `?chat=open`, which lets the platform back gesture close it. On close the panel
 * stays mounted, without a composer, until it has slid out.
 */
export default function ChatSheet({ open, onClose, chat, composer, running }: ChatSheetSlotProps) {
  const sheet = useRef<HTMLElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    setLeaving(!open && !reducedMotion());
  }

  useEffect(() => {
    if (!leaving) return;
    const panel = sheet.current;
    const done = () => setLeaving(false);
    const end = (event: TransitionEvent) => {
      if (event.target === panel && event.propertyName === 'translate') done();
    };
    panel?.addEventListener('transitionend', end);
    // transitionend never fires when the transition is skipped, so the CSS duration also bounds the exit.
    const duration = panel ? parseFloat(getComputedStyle(panel).transitionDuration) * 1000 : 0;
    const timer = window.setTimeout(done, duration + 100);
    return () => {
      panel?.removeEventListener('transitionend', end);
      window.clearTimeout(timer);
    };
  }, [leaving]);

  useLayoutEffect(() => {
    if (!open) return;
    const panel = sheet.current;
    const opener = document.activeElement;
    returnFocus.current = opener instanceof HTMLElement && opener !== document.body ? opener : null;
    // A touch keyboard would cover the transcript, so only fine pointers start in the field.
    const field = matchMedia('(pointer: fine)').matches
      ? sheet.current?.querySelector<HTMLElement>('.studio-chat-sheet-composer textarea')
      : null;
    (field ?? panel)?.focus({ preventScroll: true });
    return () => {
      const target = returnFocus.current;
      returnFocus.current = null;
      if (target?.isConnected) {
        target.focus({ preventScroll: true });
        return;
      }
      // The page composer that opened the panel remounts in this commit, so its Conversation
      // button takes focus once it is there, unless focus has already moved somewhere real.
      requestAnimationFrame(() => {
        const active = document.activeElement;
        if (active && active !== document.body && !panel?.contains(active)) return;
        document.querySelector<HTMLElement>('.studio-conversation-button')?.focus({ preventScroll: true });
      });
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing || openDialogAbove()) return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open, onClose]);

  if (!open && !leaving) return null;
  return (
    <aside
      ref={sheet}
      className="studio-chat-sheet"
      aria-label="Conversation"
      tabIndex={-1}
      data-chat-sheet=""
      data-leaving={leaving || undefined}
      inert={leaving || undefined}
    >
      <header className="studio-chat-sheet-heading">
        <h2>Conversation</h2>
        <Button
          variant="ghost"
          size="icon"
          className="studio-chat-sheet-close"
          aria-label="Close conversation"
          title="Close conversation"
          onClick={onClose}
        >
          <X size={18} aria-hidden="true" />
        </Button>
      </header>
      {running}
      <div className="studio-chat-sheet-body">{chat}</div>
      {/* While leaving, the page has the composer back; an empty row of its height keeps the transcript still. */}
      <div className="studio-chat-sheet-composer">{leaving ? <div className="studio-chat-sheet-composer-gap" /> : composer}</div>
    </aside>
  );
}

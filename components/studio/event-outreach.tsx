'use client';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Check, ChevronRight, Link2, Mail, Send } from 'lucide-react';
import { useCachedRead } from '@/hooks/use-cached-read';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import type {
  MessageBatch,
  MessageExclusionReason,
} from '@/lib/event-messages';
import type { EventRegistration } from '@/lib/event-operations';
import { eventPagePath } from '@/lib/social-post-links';
import { useReadCache } from './read-cache';
import styles from './event-outreach.module.css';

export function useSessionDraft<T>(key: string, fresh: () => T) {
  const cache = useReadCache();
  const [held, setHeld] = useState(() => ({
    key,
    value: cache.peekState<T>(key) ?? fresh(),
  }));
  let current = held;
  if (held.key !== key) {
    current = { key, value: cache.peekState<T>(key) ?? fresh() };
    setHeld(current);
  }
  const shown = current.value;
  // The session cache, not React state, owns the draft: a send that settles after
  // the screen unmounts must still land where the next mount reads it.
  useEffect(() => {
    if (cache.peekState<T>(key) === undefined) cache.rememberState(key, shown);
  }, [cache, key, shown]);
  const change = useCallback(
    (next: (value: T) => T) => {
      const previous = cache.peekState<T>(key);
      if (previous === undefined) return;
      const value = cache.rememberState(key, next(previous));
      setHeld((state) => (state.key === key ? { key, value } : state));
    },
    [cache, key],
  );
  return [shown, change] as const;
}

export type OutreachFailure =
  | { kind: 'network' }
  | { kind: 'stale' }
  | { kind: 'unconfigured' }
  | { kind: 'other'; message: string };

export function outreachFailure(cause: unknown): OutreachFailure {
  const status =
    cause && typeof cause === 'object' && 'status' in cause
      ? cause.status
      : undefined;
  if (typeof status !== 'number') return { kind: 'network' };
  if (status === 409) return { kind: 'stale' };
  if (status === 503) return { kind: 'unconfigured' };
  return {
    kind: 'other',
    message:
      cause instanceof Error && cause.message
        ? cause.message
        : 'That did not go through. Try again.',
  };
}

export const notConfigured = 'Email sending is off.';

/** The published page's address, or null while the event is a draft or its page is still loading. */
export function usePublicLink(eventId: string) {
  const page = useCachedRead<EventRegistration>(
    '/api/events/' + encodeURIComponent(eventId) + '/registration',
  );
  const path = page.data ? eventPagePath(page.data) : null;
  return path ? location.origin + path : null;
}

/** Copies text and says so for a moment. */
export function useCopy() {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = (text: string) =>
    void navigator.clipboard
      .writeText(text)
      .then(() => setCopied(true))
      .catch(() => undefined);
  return { copied, copy };
}

/** Copies the page's address and says "Copied" for a moment; the one label for this action everywhere. */
export function useCopyLink(link: string | null) {
  const { copied, copy } = useCopy();
  return {
    copied,
    copy: () => {
      if (link) copy(link);
    },
    label: copied ? 'Copied' : 'Copy link',
  };
}

const OFF_WHY: Record<'invite' | 'message' | 'emails', string> = {
  invite: 'Invitations send once the email sender is verified. Until then, copy the emails and send the link yourself.',
  message: 'Messages send once the email sender is verified. Until then, copy your message and send it yourself, or post an update.',
  emails: 'Tickets and reminders send once the email sender is verified. Until then, guests see their ticket on the page when they register.',
};

/** Why New email and the other send actions wait: one line for a tooltip. */
export const EMAIL_OFF = 'Sends once the email sender is verified.';

/**
 * The first row on a screen that sends email while sending is off: "Email · Off", whose popover
 * says why and offers the one thing that still reaches people. Message posts the update where
 * guests follow the event; Invite copies the page's link. Sending turns on with a verified
 * sender, a server setting, so nothing here pretends to set it up.
 */
export function SendingBlocked({ eventId, purpose }: { eventId: string; purpose: keyof typeof OFF_WHY }) {
  const link = usePublicLink(eventId);
  const { copied, copy, label } = useCopyLink(link);
  const share = '#event/' + encodeURIComponent(eventId) + '/share';
  return (
    <div className={'ds-value-list ' + styles.blocked}>
      <Popover>
        <PopoverTrigger render={<button type="button" className="ds-value-row" aria-label="Email Off" />}>
          <span className="ds-value-row-icon" aria-hidden="true">
            <Mail />
          </span>
          <span className="ds-value-row-label">Email</span>
          <span className="ds-value-row-value" data-tone="warning">
            Off
          </span>
          <ChevronRight className="ds-value-row-chevron" aria-hidden="true" />
        </PopoverTrigger>
        <PopoverContent align="end" className={styles.offPopup} aria-label="Email is off">
          <p>{OFF_WHY[purpose]}</p>
          {purpose === 'message' ? (
            <a href={share} data-prefetch-href={share} className={styles.offAction}>
              <Send size={15} aria-hidden="true" />
              Post an update
            </a>
          ) : (
            purpose === 'invite' &&
            link && (
              <button type="button" onClick={copy} className={styles.offAction}>
                {copied ? <Check size={15} aria-hidden="true" /> : <Link2 size={15} aria-hidden="true" />}
                {label}
              </button>
            )
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}

export function failureText(failure: OutreachFailure) {
  switch (failure.kind) {
    case 'network':
      return 'Not sent. Check your connection and try again.';
    case 'stale':
      return 'The guest list changed.';
    case 'unconfigured':
      return notConfigured;
    case 'other':
      return failure.message;
  }
}

export const plural = (count: number, one: string, many: string) =>
  count + ' ' + (count === 1 ? one : many);

const exclusionNames: Record<MessageExclusionReason, string> = {
  no_email: 'No email',
  duplicate_email: 'Listed twice',
  already_registered: 'Already going',
  already_invited: 'Already invited',
  declined: 'Declined',
};

export function whenText(iso: string, now = new Date()) {
  const date = new Date(iso);
  const time = date.toLocaleTimeString(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  });
  const day = (value: Date) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((day(now) - day(date)) / 86_400_000);
  if (days === 0) return 'Today, ' + time;
  if (days === 1) return 'Yesterday, ' + time;
  return (
    date.toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
    }) +
    ', ' +
    time
  );
}

export type ReviewStep =
  | { kind: 'review'; batch: MessageBatch }
  | { kind: 'stale'; batch: MessageBatch };

export function OutreachReview({
  step,
  title,
  action,
  busy,
  error,
  onConfirm,
  onReviewAgain,
  onCancel,
}: {
  step: ReviewStep | null;
  title: string;
  action: string;
  busy: boolean;
  error: string;
  onConfirm: () => void;
  onReviewAgain: () => void;
  onCancel: () => void;
}) {
  const batch = step?.batch;
  const stale = step?.kind === 'stale';
  let body: ReactNode = null;
  if (batch && !stale)
    body = (
      <>
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users scroll a long message. */}
        <section className={styles.reviewMessage} tabIndex={0} aria-label="Message">
          {batch.preview || batch.message}
        </section>
        <p className={styles.reviewLine}>Sends now</p>
        {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- Keyboard users scroll a long recipient list. */}
        <section className={styles.reviewPeople} tabIndex={0} aria-label="Recipients">
          <ul>
            {batch.recipients.map((person) => (
              <li key={person.id}>
                <span>{person.name || person.email}</span>
                {person.name && <span className={styles.muted}>{person.email}</span>}
              </li>
            ))}
            {batch.excluded.map((person, index) => (
              <li key={'x' + index} className={styles.excluded}>
                <span>{person.name || person.email || 'Guest'}</span>
                <span className={styles.muted}>
                  {exclusionNames[person.reason]}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </>
    );
  return (
    <Dialog
      open={!!step}
      onOpenChange={(open) => {
        if (!open && !busy) onCancel();
      }}
    >
      <DialogContent className={styles.review}>
        <DialogHeader>
          <DialogTitle>{stale ? 'The guest list changed.' : title}</DialogTitle>
        </DialogHeader>
        {body}
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <DialogFooter className={styles.reviewActions}>
          <Button variant="ghost" className={styles.quiet} disabled={busy} onClick={onCancel}>
            Cancel
          </Button>
          {stale ? (
            <Button disabled={busy} onClick={onReviewAgain}>
              Review again
            </Button>
          ) : (
            <Button
              disabled={busy || !batch?.recipientCount}
              onClick={onConfirm}
            >
              {action}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

'use client';
import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { useCachedRead } from '@/hooks/use-cached-read';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  cancelEventMessage,
  confirmEventMessage,
  readEventMessage,
  reviewEventMessage,
} from '@/lib/event-message-client';
import {
  messageAudiences,
  type MessageAudience,
  type MessageBatch,
  type MessageBatchSummary,
  type MessageOverview,
} from '@/lib/event-messages';
import { ValueChoice } from './choice-select';
import { ValueList } from '@/components/ui/value-row';
import { EventReadState } from './event-product-ui';
import {
  OutreachReview,
  failureText,
  SendingBlocked,
  outreachFailure,
  useCopy,
  usePublicLink,
  plural,
  whenText,
  type ReviewStep,
  useSessionDraft,
} from './event-outreach';
import type { MessageSlotProps } from './event-slots';
import { messageDraftKey } from '@/lib/event-message-draft';
import styles from './event-outreach.module.css';

const audienceNames: Record<MessageAudience, string> = {
  going: 'Going',
  checked_in: 'Checked in',
  not_checked_in: 'Not checked in',
  waitlist: 'Waitlist',
  invited: 'Invited',
};

type Editor = {
  audience: MessageAudience;
  text: string;
  requestId: string;
  step: ReviewStep | { kind: 'compose' } | { kind: 'sent' };
  latest: MessageBatch | null;
};

const guests = (count: number) => plural(count, 'guest', 'guests');

function waiting(counts: MessageBatchSummary['counts']) {
  return Math.max(
    0,
    counts.recipients - counts.delivered - counts.failed - counts.cancelled,
  );
}

function DeliveryLine({ counts }: { counts: MessageBatchSummary['counts'] }) {
  const parts = [
    [counts.delivered, 'delivered'],
    [waiting(counts), 'waiting'],
    [counts.failed, 'failed'],
    [counts.cancelled, 'cancelled'],
  ] as const;
  return (
    <>
      {parts
        .filter(([count]) => count > 0)
        .map(([count, label], index) => (
          <span key={label}>
            {index > 0 && ' · '}
            <span key={count} className={styles.count}>
              {count}
            </span>{' '}
            {label}
          </span>
        ))}
    </>
  );
}

export default function EventMessage({ campaign }: MessageSlotProps) {
  const eventId = campaign.id;
  const [editor, change] = useSessionDraft<Editor>(
    messageDraftKey(eventId),
    (): Editor => ({
      audience: 'going',
      text: '',
      requestId: crypto.randomUUID(),
      step: { kind: 'compose' },
      latest: null,
    }),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const read = useCachedRead<MessageOverview>(
    '/api/events/' + encodeURIComponent(eventId) + '/messages',
    eventId !== 'draft',
  );
  const overview = read.data;
  const configured = overview?.configuration.configured ?? false;
  const reachable = overview?.audiences[editor.audience]?.reachable ?? null;


  const [polls, setPolls] = useState(0);
  const latestId = editor.latest?.id;
  const pending = editor.latest ? waiting(editor.latest.counts) > 0 : false;
  useEffect(() => {
    if (!latestId || !pending) return;
    let stopped = false;
    const timer = setTimeout(() => {
      void readEventMessage(eventId, latestId)
        .then((batch) => {
          if (!stopped)
            change((current) =>
              current.latest?.id === batch.id
                ? { ...current, latest: batch }
                : current,
            );
        })
        .catch(() => undefined)
        .finally(() => {
          if (!stopped) setPolls((count) => count + 1);
        });
    }, 5000);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [eventId, latestId, pending, polls, change]);

  async function review() {
    if (lock.current || !editor.text.trim() || !configured) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const batch = await reviewEventMessage(eventId, {
        requestId: editor.requestId,
        audience: editor.audience,
        message: editor.text,
      });
      if (batch.state === 'confirmed') sent(batch);
      else
        change((current) => ({
          ...current,
          requestId: crypto.randomUUID(),
          step:
            batch.state === 'review'
              ? { kind: 'review', batch }
              : { kind: 'compose' },
        }));
    } catch (cause) {
      const failure = outreachFailure(cause);
      if (failure.kind !== 'network')
        change((current) => ({ ...current, requestId: crypto.randomUUID() }));
      if (failure.kind === 'unconfigured' || failure.kind === 'stale')
        void read.load(true);
      setError(failureText(failure));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function sent(batch: MessageBatch) {
    change((current) => ({
      ...current,
      text: '',
      requestId: crypto.randomUUID(),
      step: { kind: 'sent' },
      latest: batch,
    }));
    void read.load(true);
  }

  async function confirm() {
    const step = editor.step;
    if (lock.current || step.kind !== 'review') return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      sent(await confirmEventMessage(eventId, step.batch));
    } catch (cause) {
      const failure = outreachFailure(cause);
      if (failure.kind === 'stale')
        change((current) => ({
          ...current,
          step: { kind: 'stale', batch: step.batch },
        }));
      else {
        const saved =
          failure.kind === 'network'
            ? await readEventMessage(eventId, step.batch.id).catch(() => null)
            : null;
        if (saved?.state === 'confirmed') sent(saved);
        else setError(failureText(failure));
      }
      void read.load(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function cancel() {
    const step = editor.step;
    if (lock.current || (step.kind !== 'review' && step.kind !== 'stale')) return;
    change((current) => ({ ...current, step: { kind: 'compose' } }));
    setError('');
    void cancelEventMessage(eventId, step.batch).catch(() => undefined);
  }

  async function reviewAgain() {
    const step = editor.step;
    if (step.kind !== 'stale') return;
    void cancelEventMessage(eventId, step.batch).catch(() => undefined);
    change((current) => ({ ...current, step: { kind: 'compose' } }));
    await read.load(true);
    await review();
  }

  const options = messageAudiences
    .filter(
      (audience) =>
        audience === editor.audience ||
        (overview?.audiences[audience]?.reachable ?? 0) > 0,
    )
    .map((audience) => {
      const count = overview?.audiences[audience]?.reachable;
      return {
        value: audience,
        label:
          audienceNames[audience] +
          (count === undefined ? '' : ' · ' + guests(count)),
      };
    });
  const latest = editor.latest;
  const showSent = editor.step.kind === 'sent' && latest;
  const history = (overview?.items ?? [])
    .filter((item) => item.kind === 'message' && item.state === 'confirmed')
    .map((item) => (latest && item.id === latest.id ? latest : item));
  if (latest && !history.some((item) => item.id === latest.id))
    history.unshift(latest);
  if (showSent) history.splice(history.indexOf(latest), 1);
  const canSend =
    configured && !!editor.text.trim() && !!reachable && !busy;
  // While email is off the host still writes the message, then copies it with the page's link to
  // send it elsewhere.
  const link = usePublicLink(eventId);
  const copyMessage = useCopy();
  const copyText = () => {
    const text = editor.text.trim();
    return link && !text.includes(link) ? text + '\n\n' + link : text;
  };
  const reviewStep =
    editor.step.kind === 'review' || editor.step.kind === 'stale'
      ? editor.step
      : null;

  return (
    <div className="event-product ds-screen">
      <header className="ds-screen-head">
        <div className={styles.titleBlock} aria-live="polite">
          <h1 className="ds-screen-title">
            {showSent ? 'Sent to ' + guests(latest.recipientCount) : 'Message'}
          </h1>
          {showSent && (
            <p className={styles.status}>
              <DeliveryLine counts={latest.counts} />
            </p>
          )}
        </div>
        {overview && (
          <div className="event-heading-actions">
            {configured ? (
              <Button disabled={!canSend} onClick={() => void review()}>
                {reachable ? 'Send to ' + guests(reachable) : 'Send'}
              </Button>
            ) : (
              <Button disabled={!editor.text.trim()} onClick={() => copyMessage.copy(copyText())}>
                {copyMessage.copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                {copyMessage.copied ? 'Copied' : 'Copy message'}
              </Button>
            )}
          </div>
        )}
      </header>
      <EventReadState
        busy={read.busy}
        error={read.error}
        hasData={!!overview}
        retry={() => void read.load(true)}
      />
      {overview && !configured && <SendingBlocked eventId={eventId} purpose="message" />}
      {overview && (
      <div className={styles.composer}>
        {configured && (
        <ValueList>
          <ValueChoice
            id="message-audience"
            label="To"
            value={editor.audience}
            items={options}
            disabled={busy}
            onValueChange={(value) => {
              const audience = messageAudiences.find((item) => item === value);
              if (audience)
                change((current) => ({
                  ...current,
                  audience,
                  requestId: crypto.randomUUID(),
                }));
            }}
          />
        </ValueList>
        )}
        <Label htmlFor="message-text" className="sr-only">
          Message
        </Label>
        <Textarea
          id="message-text"
          className={styles.text + ' event-message-text'}
          data-writing-surface=""
          value={editor.text}
          maxLength={3000}
          placeholder="Write to your guests"
          disabled={busy}
          onChange={(event) => {
            const text = event.target.value;
            change((current) => ({
              ...current,
              text,
              requestId: crypto.randomUUID(),
              step: current.step.kind === 'sent' ? { kind: 'compose' } : current.step,
            }));
            setError('');
          }}
        />
        {error && !reviewStep && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
      </div>
      )}
      {history.length > 0 && (
        <ul className={styles.history} aria-label="Sent messages">
          {history.map((item) => (
            <li key={item.id}>
              <span className={styles.excerpt}>{item.message}</span>
              <span className={styles.muted}>
                {whenText(item.confirmedAt ?? item.createdAt)} · Sent to{' '}
                {item.recipientCount}
                {item.counts.delivered > 0 &&
                  ' · ' + item.counts.delivered + ' delivered'}
              </span>
            </li>
          ))}
        </ul>
      )}
      <OutreachReview
        step={reviewStep}
        title={
          reviewStep ? 'To ' + guests(reviewStep.batch.recipientCount) : ''
        }
        action={
          reviewStep
            ? 'Send to ' + guests(reviewStep.batch.recipientCount)
            : ''
        }
        busy={busy}
        error={reviewStep ? error : ''}
        onConfirm={() => void confirm()}
        onReviewAgain={() => void reviewAgain()}
        onCancel={cancel}
      />
    </div>
  );
}

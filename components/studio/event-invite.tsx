'use client';
import { useRef, useState } from 'react';
import { Check, Copy, Plus } from 'lucide-react';
import { useCachedRead } from '@/hooks/use-cached-read';
import { Button } from '@/components/ui/button';
import {
  cancelEventInvitations,
  confirmEventInvitations,
  readEventInvitationBatch,
  reviewEventInvitations,
} from '@/lib/event-invitation-host-client';
import type {
  InvitationOverview,
  MessageBatch,
} from '@/lib/event-messages';
import { EventReadState } from './event-product-ui';
import {
  OutreachReview,
  failureText,
  SendingBlocked,
  outreachFailure,
  useCopy,
  plural,
  whenText,
  type ReviewStep,
  useSessionDraft,
} from './event-outreach';
import type { InviteSlotProps } from './event-slots';
import { SearchField } from './search-field';
import styles from './event-outreach.module.css';

type Person = { email: string; name: string };
type Editor = {
  selected: Person[];
  added: Person[];
  query: string;
  requestId: string;
  step: ReviewStep | { kind: 'compose' } | { kind: 'sent'; count: number };
};

const people = (count: number) => plural(count, 'person', 'people');
const initials = (name: string) =>
  name
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join('');
const emailPattern = /[^\s,;<>"'()]+@[^\s,;<>"'()]+\.[^\s,;<>"'()]+/g;
const emailsIn = (text: string) => [
  ...new Set((text.match(emailPattern) ?? []).map((email) => email.toLowerCase())),
];
const matches = (person: Person, query: string) =>
  !query ||
  person.name.toLowerCase().includes(query) ||
  person.email.toLowerCase().includes(query);

export default function EventInvite({ campaign }: InviteSlotProps) {
  const eventId = campaign.id;
  const [editor, change] = useSessionDraft<Editor>(
    'event-invite-editor:' + eventId,
    (): Editor => ({
      selected: [],
      added: [],
      query: '',
      requestId: crypto.randomUUID(),
      step: { kind: 'compose' },
    }),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const read = useCachedRead<InvitationOverview>(
    '/api/events/' + encodeURIComponent(eventId) + '/invitations',
    eventId !== 'draft',
  );
  const overview = read.data;
  const configured = overview?.configuration.configured ?? false;

  const invited = new Map(
    (overview?.invited ?? []).map((person) => [person.email.toLowerCase(), person]),
  );
  const selected = new Set(editor.selected.map((person) => person.email));
  const known = new Map<string, Person>();
  const source = new Map((overview?.candidates ?? []).map((person) => [person.email.toLowerCase(), person.source]));
  // A source label tells people apart only when the list mixes past guests with people invited before.
  const mixedSources = new Set(source.values()).size > 1;
  for (const person of [...editor.added, ...(overview?.candidates ?? [])])
    if (!known.has(person.email.toLowerCase()))
      known.set(person.email.toLowerCase(), {
        email: person.email.toLowerCase(),
        name: person.name,
      });
  const choices = [...known.values()].filter((person) => !invited.has(person.email));
  const query = editor.query.trim().toLowerCase();
  const typed = emailsIn(editor.query).filter(
    (email) => !known.has(email) && !invited.has(email),
  );
  const visible = choices.filter(
    (person) => selected.has(person.email) || matches(person, query),
  );
  const invitedRows = [...invited.values()]
    .filter((person) => matches(person, query))
    .sort((a, b) => Date.parse(b.invitedAt) - Date.parse(a.invitedAt));
  const chosen = editor.selected.filter((person) => !invited.has(person.email)).map((person) => person.email);
  const count = chosen.length;
  // While email is off the host still picks people, then copies their addresses to write to them.
  const copyEmails = useCopy();

  function edit(next: (current: Editor) => Editor) {
    change((current) => {
      const updated = next(current);
      return {
        ...updated,
        requestId: crypto.randomUUID(),
        step: updated.step.kind === 'sent' ? { kind: 'compose' } : updated.step,
      };
    });
    setError('');
  }

  function toggle(person: Person) {
    edit((current) =>
      current.selected.some((row) => row.email === person.email)
        ? {
            ...current,
            selected: current.selected.filter((row) => row.email !== person.email),
            added: current.added.filter((row) => row.email !== person.email),
          }
        : { ...current, selected: [...current.selected, person] },
    );
  }

  function add(text: string) {
    const emails = emailsIn(text).filter((email) => !invited.has(email));
    if (!emails.length) return false;
    edit((current) => {
      const taken = new Set(current.selected.map((person) => person.email));
      const fresh = emails
        .filter((email) => !taken.has(email))
        .map((email) => known.get(email) ?? { email, name: '' });
      return {
        ...current,
        query: '',
        added: [
          ...fresh.filter(
            (person) => !current.added.some((row) => row.email === person.email),
          ),
          ...current.added,
        ],
        selected: [...current.selected, ...fresh],
      };
    });
    return true;
  }

  async function review() {
    if (lock.current || !count || !configured) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      const batch = await reviewEventInvitations(eventId, {
        requestId: editor.requestId,
        people: editor.selected
          .filter((person) => !invited.has(person.email))
          .map((person) => ({
            email: person.email,
            ...(person.name ? { name: person.name } : {}),
          })),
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
      selected: [],
      added: [],
      query: '',
      requestId: crypto.randomUUID(),
      step: { kind: 'sent', count: batch.recipientCount },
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
      sent(await confirmEventInvitations(eventId, step.batch));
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
            ? await readEventInvitationBatch(eventId, step.batch.id).catch(
                () => null,
              )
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
    void cancelEventInvitations(eventId, step.batch).catch(() => undefined);
  }

  async function reviewAgain() {
    const step = editor.step;
    if (step.kind !== 'stale') return;
    void cancelEventInvitations(eventId, step.batch).catch(() => undefined);
    change((current) => ({ ...current, step: { kind: 'compose' } }));
    await read.load(true);
    await review();
  }

  const reviewStep =
    editor.step.kind === 'review' || editor.step.kind === 'stale'
      ? editor.step
      : null;
  const success =
    editor.step.kind === 'sent'
      ? editor.step.count === 1
        ? '1 invitation is on its way.'
        : editor.step.count + ' invitations are on their way.'
      : null;
  const action = count ? 'Invite ' + people(count) : 'Invite people';

  return (
    <div className="event-product ds-screen">
      <header className="ds-screen-head">
        <div className={styles.titleBlock} aria-live="polite">
          <h1 className="ds-screen-title">{success ?? 'Invite'}</h1>
        </div>
        {overview && (
          <div className="event-heading-actions">
            {configured ? (
              <Button disabled={!count || busy} onClick={() => void review()}>
                {action}
              </Button>
            ) : (
              <Button disabled={!count} onClick={() => copyEmails.copy(chosen.join(', '))}>
                {copyEmails.copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
                {copyEmails.copied ? 'Copied' : count ? 'Copy ' + plural(count, 'email', 'emails') : 'Copy emails'}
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
      {overview && !configured && <SendingBlocked eventId={eventId} purpose="invite" />}
      <div className={styles.composer}>
        {overview && (
          <SearchField
            type="text"
            aria-label="Search or paste emails"
            placeholder="Search or paste emails"
            value={editor.query}
            disabled={busy}
            onChange={(event) => {
              const value = event.target.value;
              change((current) => ({ ...current, query: value }));
            }}
            onPaste={(event) => {
              const text = event.clipboardData.getData('text');
              if (emailsIn(text).length > 1 || /[\n,;]/.test(text.trim()))
                if (add(text)) event.preventDefault();
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                event.preventDefault();
                add(editor.query);
              }
            }}
          />
        )}
        <ul className={styles.people} aria-label="People">
          {typed.length > 0 && (
            <li>
              <button
                type="button"
                className={styles.person}
                onClick={() => add(editor.query)}
              >
                <span className={styles.mark} aria-hidden="true">
                  <Plus size={14} />
                </span>
                <span className={styles.who}>
                  <span>
                    Add{' '}
                    {typed.length === 1 ? typed[0] : plural(typed.length, 'email', 'emails')}
                  </span>
                </span>
              </button>
            </li>
          )}
          {overview && visible.map((person) => {
            const on = selected.has(person.email);
            return (
              <li key={person.email}>
                <label className={styles.person} data-on={on || undefined}>
                  <input
                    type="checkbox"
                    className={styles.hit}
                    checked={on}
                    disabled={busy}
                    onChange={() => toggle(person)}
                  />
                  <span className={styles.avatar} aria-hidden="true">
                    {initials(person.name || person.email)}
                  </span>
                  <span className={styles.who}>
                    <span className="ds-person-name">{person.name || person.email}</span>
                    {person.name && <span className={styles.muted + ' ds-person-detail'}>{person.email}</span>}
                  </span>
                  {mixedSources && source.has(person.email) && (
                    <span className={styles.source}>
                      {source.get(person.email) === 'past_guest' ? 'Past guest' : 'Invited before'}
                    </span>
                  )}
                  <span className={styles.mark} aria-hidden="true">
                    {on && <Check size={14} />}
                  </span>
                </label>
              </li>
            );
          })}
          {invitedRows.map((person) => (
            <li key={person.email} className={styles.invited}>
              <div className={styles.person} aria-disabled="true">
                <span className={styles.avatar} aria-hidden="true">
                  {initials(person.name || person.email)}
                </span>
                <span className={styles.who}>
                  <span className="ds-person-name">{person.name || person.email}</span>
                  <span className={styles.muted + ' ds-person-detail'}>
                    {person.status === 'accepted'
                      ? 'Going · ' + whenText(person.respondedAt ?? person.invitedAt)
                      : person.status === 'declined'
                        ? 'Declined · ' + whenText(person.respondedAt ?? person.invitedAt)
                        : 'Invited · ' + whenText(person.invitedAt)}
                  </span>
                </span>
              </div>
            </li>
          ))}
        </ul>
        {error && !reviewStep && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
      </div>
      <OutreachReview
        step={reviewStep}
        title={reviewStep ? 'Invite ' + people(reviewStep.batch.recipientCount) + '?' : ''}
        action={reviewStep ? 'Invite ' + people(reviewStep.batch.recipientCount) : ''}
        busy={busy}
        error={reviewStep ? error : ''}
        onConfirm={() => void confirm()}
        onReviewAgain={() => void reviewAgain()}
        onCancel={cancel}
      />
    </div>
  );
}

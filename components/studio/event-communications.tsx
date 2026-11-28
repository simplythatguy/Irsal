'use client';
import { useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useCachedRead } from '@/hooks/use-cached-read';
import { api } from '@/lib/client';
import type { EventGuest, EventRegistration } from '@/lib/event-operations';
import type { OrderReceipt } from '@/lib/event-orders';
import { communicationParts, type CommunicationPurpose, type CommunicationReceipt } from '@/lib/event-communications';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ChoiceSelect } from './choice-select';
import { EventReadState, EventRefresh } from './event-product-ui';
import { useReadCache } from './read-cache';
import { eventEndCandidates, resolveEventEnd } from '@/lib/event-management';
import { EventConfirmation } from './event-confirmation';
import { DateField } from './date-field';
import { clockTime, wrapBeforeSeparators } from '@/lib/moment-label';
import { studioNavigationHref } from '@/lib/studio-navigation';
import { prefillMessage } from '@/lib/event-message-draft';
import { ValueList, ValueRow } from '@/components/ui/value-row';
import { EMAIL_OFF, SendingBlocked, usePublicLink } from './event-outreach';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

const purposeNames: Record<CommunicationPurpose, string> = {
  confirmation: 'Resend confirmation', reminder: 'Event reminder', event_update: 'Event update', cancellation: 'Cancellation notice',
};
const stateNames: Record<CommunicationReceipt['state'], string> = {
  review: 'Awaiting your review', queued: 'Queued', submitting: 'Submitting', unknown: 'Acceptance unconfirmed',
  accepted: 'Accepted by provider', delivered: 'Delivered', bounced: 'Bounced', complained: 'Complaint received', failed: 'Failed', cancelled: 'Cancelled',
};
/** "Thu 5 Nov · 2:00 PM" for a wall-clock "YYYY-MM-DDTHH:mm" in its own zone. */
function sendAtLabel(local: string) {
  const instant = Date.parse(local + 'Z');
  if (!Number.isFinite(instant)) return local;
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(instant).replace(',', '');
  const time = clockTime(instant, 'UTC');
  return day + ' · ' + time;
}
type Draft = { guestId: string; purpose: CommunicationPurpose; message: string; requestId: string; localSendAt: string; timeZone: string; occurrence: string };
type Editor = { kind: 'draft'; value: Draft } | { kind: 'review' | 'submitted'; receipt: CommunicationReceipt };
type CommunicationsRead = { configuration: { configured: boolean; deliveryVerified: false }; items: CommunicationReceipt[] };

export function EventCommunicationsDialog({ eventId, recipients, open, onOpenChange, receipt, recent = true }: {
  eventId: string; recipients: EventGuest[]; open: boolean; onOpenChange: (open: boolean) => void;
  /** Opens this sent or reviewed email instead of the draft. */
  receipt?: CommunicationReceipt | null;
  /** Manage → Guest emails already lists sent email under the dialog. */
  recent?: boolean;
}) {
  const busy = useRef(false);
  return <Dialog open={open} onOpenChange={(next) => { if (!busy.current) onOpenChange(next); }}>
    <DialogContent className="event-product-dialog event-reviewed-dialog">
      <DialogHeader><DialogTitle>Attendee email</DialogTitle><DialogDescription>Send to a saved registration address after reviewing the exact message. A saved confirmation is required.</DialogDescription></DialogHeader>
      {open && <EventCommunications key={receipt?.id ?? 'draft'} eventId={eventId} recipients={recipients} receipt={receipt} recent={recent} onBusyChange={(value) => { busy.current = value; }} />}
    </DialogContent>
  </Dialog>;
}

/** Receipt email for one saved guest, inside the dialog. */
export function EventCommunications({ eventId, recipients, archived = false, onBusyChange, receipt: opened, recent = true }: {
  eventId: string; recipients: EventGuest[]; archived?: boolean; onBusyChange?: (busy: boolean) => void;
  receipt?: CommunicationReceipt | null; recent?: boolean;
}) {
  const cache = useReadCache();
  const base = '/api/events/' + eventId + '/communications';
  const key = 'event-email-editor:' + eventId;
  const available = recipients.filter((guest) => guest.source === 'rsvp' && !!guest.email);
  const newDraft = (): Editor => ({ kind: 'draft', value: { guestId: available[0]?.id ?? '', purpose: 'reminder', message: '', requestId: crypto.randomUUID(), localSendAt: '', timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, occurrence: '' } });
  const [editor, setEditor] = useState<Editor>(() =>
    opened ? { kind: opened.state === 'review' ? 'review' : 'submitted', receipt: opened } : cache.peekState<Editor>(key) ?? newDraft(),
  );
  const [busy, setBusyState] = useState(false), [error, setError] = useState('');
  function setBusy(value: boolean) { setBusyState(value); onBusyChange?.(value); }
  const [cancelling, setCancelling] = useState<CommunicationReceipt | null>(null);
  const [scheduling, setScheduling] = useState(() => editor.kind === 'draft' && !!editor.value.localSendAt);
  const lock = useRef(false);
  const read = useCachedRead<CommunicationsRead>(base);
  const refreshed = editor.kind === 'submitted' ? read.data?.items.find((item) => item.id === editor.receipt.id && item.revision >= editor.receipt.revision) : null;
  const receipt = editor.kind === 'draft' ? null : refreshed ?? editor.receipt;
  let occurrences: string[] = [];
  if (editor.kind === 'draft' && editor.value.localSendAt) {
    try { occurrences = eventEndCandidates(editor.value.localSendAt, editor.value.timeZone); } catch { /* Validation is reported on review. */ }
  }
  const selectedGuestId = editor.kind === 'draft' && available.some((guest) => guest.id === editor.value.guestId) ? editor.value.guestId : available[0]?.id ?? '';
  function change(next: Editor) { cache.rememberState(key, next); setEditor(next); setError(''); }
  async function review() {
    if (lock.current || editor.kind !== 'draft') return;
    const draft = editor.value, guest = available.find((row) => row.id === selectedGuestId);
    if (!guest) { setError('Choose a current registered guest.'); return; }
    lock.current = true; setBusy(true); setError('');
    try {
      const sendAt = draft.localSendAt ? resolveEventEnd(draft.localSendAt, draft.timeZone, draft.occurrence) : null;
      const order = guest.orderId ? await api<OrderReceipt>('/api/events/' + eventId + '/orders/' + guest.orderId) : null;
      const receipt = await api<CommunicationReceipt>(base + '/review', { method: 'POST', body: JSON.stringify({
        requestId: draft.requestId, source: order ? 'order' : 'rsvp', sourceId: order?.id ?? guest.id,
        sourceRevision: order?.revision ?? guest.revision, purpose: draft.purpose, message: draft.message, sendAt,
      }) });
      change({ kind: receipt.state === 'review' ? 'review' : 'submitted', receipt });
      void read.load(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The email could not be reviewed.'); }
    finally { lock.current = false; setBusy(false); }
  }
  async function submit() {
    if (lock.current || editor.kind !== 'review') return;
    const reviewed = editor.receipt;
    lock.current = true; setBusy(true); setError('');
    try {
      const receipt = await api<CommunicationReceipt>(base, { method: 'POST', body: JSON.stringify({ reviewId: reviewed.id, revision: reviewed.revision, confirmed: true }) });
      change({ kind: 'submitted', receipt });
      void read.load(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Email submission is unconfirmed. Retry this exact review to check it.'); }
    finally { lock.current = false; setBusy(false); }
  }
  async function cancel(reviewed: CommunicationReceipt) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try {
      const result = await api<CommunicationReceipt>(base + '/' + reviewed.id + '/cancel', { method: 'POST', body: JSON.stringify({ revision: reviewed.revision, confirmed: true }) });
      change({ kind: 'submitted', receipt: result });
      void read.load(true);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Email cancellation is unconfirmed. Refresh its status.'); }
    finally { lock.current = false; setBusy(false); }
  }
  const draftValue = editor.kind === 'draft' ? editor.value : null;
  const deliveryValue = draftValue?.localSendAt ? sendAtLabel(draftValue.localSendAt) : 'Now';
  const items = read.data?.items ?? [];
  return <div className="event-communications v2m-form">
      <EventReadState busy={read.busy} error={read.error} hasData={!!read.data} retry={() => void read.load(true)} />
      {read.data && !read.data.configuration.configured && <SendingBlocked eventId={eventId} purpose="emails" />}
      {editor.kind === 'draft' ? <div className="ds-fields">
        <div className="ds-field"><Label htmlFor="communication-guest">Registered guest</Label><ChoiceSelect id="communication-guest" value={selectedGuestId} disabled={busy} items={available.map((guest) => ({ value: guest.id, label: guest.name + ' · ' + guest.email }))} onValueChange={(guestId) => change({ kind: 'draft', value: { ...editor.value, guestId, requestId: crypto.randomUUID() } })} /></div>
        {!available.length && <p className="v2m-note">No registered guests with email yet.</p>}
        <div className="ds-field"><Label htmlFor="communication-purpose">Message type</Label><ChoiceSelect id="communication-purpose" value={editor.value.purpose} disabled={busy} items={Object.entries(purposeNames).map(([value, label]) => ({ value, label }))} onValueChange={(purpose) => { const parsed = ['confirmation','reminder','event_update','cancellation'].find((value): value is CommunicationPurpose => value === purpose); if (parsed) change({ kind: 'draft', value: { ...editor.value, purpose: parsed, requestId: crypto.randomUUID() } }); }} /></div>
        <div className="ds-field"><Label htmlFor="communication-message">Message{['event_update','cancellation'].includes(editor.value.purpose) ? ' (required)' : ''}</Label><Textarea id="communication-message" value={editor.value.message} maxLength={3000} disabled={busy} onChange={(event) => change({ kind: 'draft', value: { ...editor.value, message: event.target.value, requestId: crypto.randomUUID() } })} /></div>
        <div className="v2m-disclosure">
          <button type="button" className="ds-value-row" aria-expanded={scheduling} aria-controls="communication-schedule" onClick={() => setScheduling(!scheduling)}>
            <span>Delivery</span><span className="ds-value-row-value">{deliveryValue}</span>{scheduling ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
          </button>
          {scheduling && <div id="communication-schedule" className="ds-fields">
            <div className="ds-field">
              <Label htmlFor="communication-send-at">Send date and time (optional)</Label>
              <DateField
                mode="datetime"
                label="Send date and time (optional)"
                optional
                id="communication-send-at"
                value={editor.value.localSendAt}
                disabled={busy}
                onValueChange={(value) => change({ kind: 'draft', value: { ...editor.value, localSendAt: value, occurrence: '', requestId: crypto.randomUUID() } })}
              />
            </div>
            <div className="ds-field"><Label htmlFor="communication-time-zone">Time zone</Label>
            <Input id="communication-time-zone" value={editor.value.timeZone} disabled={busy} onChange={(event) => change({ kind: 'draft', value: { ...editor.value, timeZone: event.target.value, occurrence: '', requestId: crypto.randomUUID() } })} /></div>
            {occurrences.length > 1 && <div className="ds-field"><Label htmlFor="communication-occurrence">This time occurs twice</Label><ChoiceSelect id="communication-occurrence" value={editor.value.occurrence} disabled={busy} items={occurrences.map((instant, index) => ({ value: instant, label: `${index === 0 ? 'First' : 'Second'} occurrence · ${instant}` }))} onValueChange={(occurrence) => change({ kind: 'draft', value: { ...editor.value, occurrence, requestId: crypto.randomUUID() } })} /></div>}
          </div>}
        </div>
        <div className="v2m-actions"><Button disabled={busy || archived || !read.data?.configuration.configured || !available.length || (!editor.value.message.trim() && ['event_update','cancellation'].includes(editor.value.purpose))} onClick={() => void review()}>{busy ? 'Preparing review…' : 'Review email'}</Button></div>
      </div> : receipt && <div className="ds-fields">
        <dl className="event-change-facts"><div><dt>To</dt><dd>{receipt.recipient}</dd></div><div><dt>Subject</dt><dd>{receipt.subject}</dd></div><div><dt>Send</dt><dd>{receipt.sendAt && Date.parse(receipt.sendAt) > Date.parse(receipt.createdAt) ? new Date(receipt.sendAt).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'long' }) : 'As soon as submitted'}</dd></div></dl>
        <p className="v2m-preview">{receipt.preview}</p>
        {editor.kind === 'review' ? <div className="v2m-actions"><Button variant="outline" disabled={busy} onClick={() => change(newDraft())}>Discard review</Button><Button disabled={busy} onClick={() => void submit()}>{busy ? 'Submitting…' : 'Confirm email'}</Button></div>
          : <><output className="v2m-state" data-state={receipt.state}>{stateNames[receipt.state]}</output>{receipt.attention && <p role="alert" className="v2m-error">{receipt.attention}</p>}<div className="v2m-actions"><Button variant="outline" disabled={busy} onClick={() => change(newDraft())}>New message</Button>{receipt.state === 'queued' && <Button variant="outline" disabled={busy} onClick={() => setCancelling(receipt)}>Cancel email</Button>}</div></>}
      </div>}
      {error && <p role="alert" className="v2m-error">{error}</p>}
      {recent && (!!items.length || !!receipt) && <section className="v2m-section" aria-labelledby="communication-recent">
        <header className="v2m-section-head"><h2 id="communication-recent">Recent emails</h2><EventRefresh busy={read.busy} onClick={() => void read.load(true)} /></header>
        {!!items.length && <div className="studio-value-list">{items.map((item) => <button key={item.id} type="button" className="ds-value-row" disabled={busy} onClick={() => change({ kind: item.state === 'review' ? 'review' : 'submitted', receipt: item })}>
          <span>{item.recipient}<small>{purposeNames[item.purpose]}{item.attention ? ' · ' + item.attention : ''}</small></span><span className="ds-value-row-value">{stateNames[item.state]}</span><ChevronRight aria-hidden="true" />
        </button>)}</div>}
      </section>}
    <EventConfirmation open={!!cancelling} title="Cancel this email?" description={cancelling ? `Stop the reviewed email to ${cancelling.recipient} before provider submission. A message already submitting cannot be recalled.` : ''} action="Cancel email" destructive={false} onClose={() => setCancelling(null)} onConfirm={() => { if (cancelling) void cancel(cancelling); }} />
  </div>;
}

/**
 * A guest's confirmation email as they read it: the subject, the body, and the private link as the
 * button it is in their mail. Built from the published page and the same parts as the sent email.
 */
function ConfirmationPreview({ eventId }: { eventId: string }) {
  const page = useCachedRead<EventRegistration>('/api/events/' + encodeURIComponent(eventId) + '/registration');
  const link = usePublicLink(eventId);
  const snapshot = page.data?.snapshot;
  if (!snapshot || !link) return null;
  const email = communicationParts({ purpose: 'confirmation', snapshot, publicUrl: link, privateUrl: '' });
  return <section className="v2m-section" aria-labelledby="confirmation-preview">
    <header className="v2m-section-head"><h2 id="confirmation-preview">Confirmation email</h2></header>
    <article className="v2m-email-preview" aria-label={email.subject}>
      <p className="v2m-email-subject">{email.subject}</p>
      <p>{email.introduction}</p>
      {email.when && <p className="v2m-email-when">{wrapBeforeSeparators(email.when)}</p>}
      <span className="v2m-email-button" aria-hidden="true">Your private link</span>
      <p className="v2m-email-small">{email.caution}</p>
    </article>
  </section>;
}

/**
 * Manage → Guest emails: every receipt email sent or waiting, each with its delivery state, then
 * what a guest's confirmation says. While nothing has gone out it proposes the usual first one, a
 * reminder to everyone going. With sending off the history and the confirmation still show.
 */
export function EventEmailHistory({ eventId, recipients, archived = false }: { eventId: string; recipients: EventGuest[]; archived?: boolean }) {
  const cache = useReadCache();
  const read = useCachedRead<CommunicationsRead>('/api/events/' + eventId + '/communications');
  const [open, setOpen] = useState<{ receipt: CommunicationReceipt | null } | null>(null);
  const items = read.data?.items ?? [];
  const configured = !!read.data?.configuration.configured;
  return <div className="event-communications v2m-form">
    {read.data && <div className="v2m-title-actions">{configured || archived
      ? <Button variant="outline" disabled={archived} onClick={() => setOpen({ receipt: null })}>New email</Button>
      // Unavailable but focusable, so hover and keyboard focus both say why.
      : <><Tooltip><TooltipTrigger render={(props) => <Button {...props} data-slot="button" variant="outline" disabled focusableWhenDisabled aria-describedby="new-email-off" />}>New email</TooltipTrigger><TooltipContent>{EMAIL_OFF}</TooltipContent></Tooltip><span id="new-email-off" className="sr-only">{EMAIL_OFF}</span></>}</div>}
    <EventReadState busy={read.busy} error={read.error} hasData={!!read.data} retry={() => void read.load(true)} />
    {read.data && !configured && <SendingBlocked eventId={eventId} purpose="emails" />}
    {read.data && (items.length ? <ValueList className="v2m-email-history">{items.map((item) => <ValueRow key={item.id} onClick={() => setOpen({ receipt: item })}
      label={<>{item.recipient}<small>{purposeNames[item.purpose]}{item.attention ? ' · ' + item.attention : ''}</small></>}
      value={<span className="v2m-state" data-state={item.state}>{stateNames[item.state]}</span>}
    />)}</ValueList> : configured && !archived && <ValueList>
      <ValueRow
        href={studioNavigationHref('message', { eventId })}
        label="Remind everyone going"
        value="Draft it"
        tone="needs"
        onClick={() => prefillMessage(cache, eventId, 'going', 'A quick reminder: we look forward to seeing you soon.')}
      />
    </ValueList>)}
    {read.data && <ConfirmationPreview eventId={eventId} />}
    <EventCommunicationsDialog eventId={eventId} recipients={recipients} open={!!open} receipt={open?.receipt} recent={false} onOpenChange={(next) => { if (!next) { setOpen(null); void read.load(true); } }} />
  </div>;
}

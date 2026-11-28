'use client';

import '@/app/create-event.css';
import { useState, type SubmitEvent } from 'react';
import { ArrowUp, Mic, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { ValueList, ValueRow } from '@/components/ui/value-row';
import { RailTooltip } from './rail-tooltip';
import { SuccessCheck } from '@/components/ui/success-check';
import { LinkField } from './link-field';
import { useComposerExpand } from './composer-expand';
import { PosterChoices, type PosterChoiceCandidate } from './poster-choices';
import { eventClockInstant } from '@/lib/event-dates';
import { countLabel } from '@/lib/count-label';

import type { Campaign } from '@/lib/document';
import {
  createCanPublish,
  createDateLabel,
  createDraftFields,
  createEntry,
  createValues,
  defaultCreateStart,
  type CreateDraftFields,
} from '@/lib/create-event';

const viewerZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export type { CreateDraftFields } from '@/lib/create-event';

/** The one durable poster job for this draft, as the shell already tracks it. */
export type CreatePosterState =
  | { kind: 'none' }
  | { kind: 'making' }
  | { kind: 'ready'; url: string; alt: string }
  | { kind: 'failed'; message: string };

export type CreateEventProps = {
  open: boolean;
  /** Closing keeps a draft only when the host typed, spoke or edited; Create never deletes one. */
  onClose: () => void;
  /** Its exit has finished playing, so it can unmount. */
  onClosed?: () => void;
  /** Closing hands over to the publication review, which takes its place at once. */
  handover?: boolean;
  /** The restored last-used active organization, or null when none is active. */
  organization: { id: string; name: string } | null;
  /** Creates the first organization (existing workspace create) when none is active. */
  onCreateOrganization: (name: string) => Promise<void>;
  /** The live saved draft once `onCreateDraft` has saved it, otherwise null. */
  campaign: Campaign | null;
  poster: CreatePosterState;
  /** Asked-for posters to choose from, shown side by side in the poster's place until one is chosen. */
  posterChoices?: { candidates: PosterChoiceCandidate[]; making: boolean } | null;
  onChoosePoster?: (id: string) => void;
  /** Ticket value as Manage shows it ("Free · 150 spots"); null keeps the default. */
  tickets: string | null;
  /** Saved Plan task count for the draft. */
  planCount: number;
  /** The public link once native publication review succeeds; shows the success card. */
  published: { url: string } | null;
  /** Existing `newDesign` plus a revision-checked save with these fields. */
  onCreateDraft: (fields: CreateDraftFields) => Promise<void>;
  /** Existing revision-checked rename of the saved draft (a short entry after the first save). */
  onRename: (name: string) => Promise<unknown>;
  /** Existing assistant send for the saved draft; the assistant fills the page. */
  onSentence: (text: string) => Promise<void>;
  /** Ordinary new-poster request for the saved draft (one durable job). */
  onMakePoster: () => void;
  /** Opens the existing native publication review. Never publishes on its own. */
  onPublish: () => void;
  /** Starts voice for the draft; omitted when voice is unavailable. */
  onVoice?: () => void;
  /** Opens the native editor for one value row (Manage → Details, Tickets, Plan checklist, Page, Organization). */
  onEditRow: (row: CreateRow) => void;
  onOpenEvent: (id: string) => void;
  onShare: (id: string) => void;
};

export type CreateRow = 'date' | 'place' | 'tickets' | 'plan' | 'visibility' | 'organization';

/** A value that differs from the one Create opened with shows in orange ink, then settles (CSS). */
function useFresh(value: string | null) {
  const [initial] = useState(value);
  return value !== null && value !== initial;
}

function FilledRow({ label, value, filled, onOpen }: { label: string; value: string; filled: string | null; onOpen: () => void }) {
  const fresh = useFresh(filled);
  return <ValueRow key={filled ?? ''} label={label} value={value} fresh={fresh} onClick={onOpen} />;
}

function OrganizationStep({ onCreate }: { onCreate: (name: string) => Promise<void> }) {
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = name.trim();
    if (!value || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onCreate(value);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not create the organization.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="create-event-card" onSubmit={submit}>
      <DialogTitle className="create-event-card-title">Name your organization</DialogTitle>
      <Input aria-label="Organization name" value={name} maxLength={120} onChange={(event) => setName(event.target.value)} />
      {error && <p className="create-event-error" role="alert">{error}</p>}
      <Button type="submit" className="create-event-primary" data-ready={!!name.trim() || undefined} disabled={busy}>
        Continue
      </Button>
    </form>
  );
}

/**
 * The empty poster slot is a quiet live typographic poster: the name, date and place as entered,
 * so typing the name visibly fills it, in one type size whatever its length. Before there is a
 * name it lays out "Untitled event" in hint ink, so it already reads as a poster. It is the one
 * place a typed name echoes before Send. A made poster replaces it at the same size and casts its
 * light. The place line stays empty until there is a place.
 */
function PosterSlot({ poster, name, date, place, disabled, onMake }: { poster: CreatePosterState; name: string | null; date: string; place: string | null; disabled: boolean; onMake: () => void }) {
  if (poster.kind === 'ready')
    return (
      <span className="create-event-cover ds-poster-glow" data-state="ready">
        {/* oxlint-disable-next-line next/no-img-element */}
        <img className="ds-poster-glow-light" src={poster.url} alt="" aria-hidden="true" />
        {/* oxlint-disable-next-line next/no-img-element */}
        <img className="create-event-cover-image" src={poster.url} alt={poster.alt} />
      </span>
    );
  return (
    <div className="create-event-cover" data-state={poster.kind}>
      <p className="create-event-cover-name" data-empty={!name || undefined}>
        {name ?? 'Untitled event'}
      </p>
      <p className="create-event-cover-meta">
        <span className="create-event-cover-date">{date}</span>
        {place && <span>{place}</span>}
      </p>
      <button type="button" className="create-event-make" disabled={poster.kind === 'making' || disabled} onClick={onMake}>
        {poster.kind === 'making' ? (
          <>
            <Spinner />
            Making poster
          </>
        ) : poster.kind === 'failed' ? (
          poster.message
        ) : (
          'Make poster'
        )}
      </button>
    </div>
  );
}

/** "Add a place to publish." for what Publish still needs, or '' when nothing visible is missing. */
function publishReason(name: string | null, place: string | null) {
  const missing = [!name && 'a name', !place && 'a place'].filter(Boolean);
  return missing.length ? `Add ${missing.join(' and ')} to publish.` : '';
}

function SuccessCard({ campaign, poster, url, onOpenEvent, onShare }: { campaign: Campaign; poster: CreatePosterState; url: string; onOpenEvent: (id: string) => void; onShare: (id: string) => void }) {
  return (
    <div className="create-event-card create-event-success">
      <span className={'create-event-success-art' + (poster.kind === 'ready' ? ' ds-poster-glow' : '')}>
        {poster.kind === 'ready' && (
          <>
            {/* oxlint-disable-next-line next/no-img-element */}
            <img className="ds-poster-glow-light" src={poster.url} alt="" aria-hidden="true" />
            {/* oxlint-disable-next-line next/no-img-element */}
            <img className="create-event-success-poster" src={poster.url} alt={poster.alt} />
          </>
        )}
        <SuccessCheck size={32} className="create-event-success-tick" />
      </span>
      <DialogTitle className="create-event-card-title">Event published.</DialogTitle>
      <p>{campaign.name} is live.</p>
      <LinkField url={url} />
      <div className="create-event-actions">
        <Button variant="outline" onClick={() => onOpenEvent(campaign.id)}>View page</Button>
        <Button className="create-event-primary" data-ready="" onClick={() => onShare(campaign.id)}>Share</Button>
      </div>
    </div>
  );
}

export default function CreateEvent(props: CreateEventProps) {
  const { campaign, poster } = props;
  const [text, setText] = useState(() => campaign?.composerDraft ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [start] = useState(defaultCreateStart);
  // A sentence is being filled in; the filled rows and poster then speak for themselves.
  const [sent, setSent] = useState(false);
  const { ref: composerRef, focus: focusComposer, expanded, button: expandButton } = useComposerExpand(text);
  const values = createValues(campaign);
  const entry = createEntry(text, !!values.name);
  const hasDraft = !!campaign;
  const posterReady = hasDraft || entry.kind !== 'empty';
  const canPublish = createCanPublish(values, true);
  const dateFilled = values.startsAt && eventClockInstant(values.startsAt, values.timeZone || viewerZone()) !== start.getTime() ? values.startsAt : null;
  const dateValue = createDateLabel(
    values.startsAt ? new Date(eventClockInstant(values.startsAt, values.timeZone || viewerZone())) : start,
    values.timeZone,
    values.startsAt && values.endsAt ? new Date(eventClockInstant(values.endsAt, values.timeZone || viewerZone())) : null,
  );

  async function ensureDraft() {
    if (campaign) return true;
    const fields = createDraftFields(entry, start);
    if (!fields) return false;
    await props.onCreateDraft(fields);
    return true;
  }

  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  }

  function submit(event?: SubmitEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (entry.kind === 'empty') return;
    void run(async () => {
      if (campaign && entry.kind === 'name') await props.onRename(entry.name);
      else if (!(await ensureDraft())) return;
      if (entry.kind === 'sentence') {
        setSent(true);
        setText('');
        try {
          await props.onSentence(entry.text);
        } catch (reason) {
          setText(entry.text);
          throw reason;
        } finally {
          setSent(false);
        }
      }
      setText('');
    });
  }

  /** A typed or saved draft is kept on Home when the sheet closes; Create never deletes one. Its row on
   * Home shows that, so closing says nothing. */
  function close() {
    if (busy) return;
    void run(async () => {
      await ensureDraft();
      props.onClose();
    });
  }

  const closeButton = (
    <RailTooltip label="Close" enabled side="bottom">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="create-event-close"
        aria-label="Close"
        disabled={busy}
        onClick={close}
      />
      <X size={18} aria-hidden="true" />
    </RailTooltip>
  );

  const card = !props.organization ? 'organization' : campaign && props.published ? 'published' : null;
  // A typed name echoes only in the slot until Send; the title takes the name once it is saved, so
  // an unsent name never prints in the title, the slot and the field at once.
  const name = (entry.kind === 'name' ? entry.name : null) ?? values.name;
  // Once the host has started, an unavailable Publish says what it still needs.
  const reason = posterReady && !canPublish ? publishReason(name, values.place) : '';

  return (
    <Dialog
      open={props.open}
      onOpenChange={(next) => !next && close()}
      onOpenChangeComplete={(next) => !next && props.onClosed?.()}
    >
      <DialogContent className="create-event ds-flow-sheet" data-card={card ?? undefined} data-handover={props.handover || undefined} showCloseButton={false} aria-describedby={undefined} initialFocus={card ? undefined : focusComposer}>
        {card === 'organization' ? (
          <>
            <header className="create-event-head">{closeButton}</header>
            <OrganizationStep onCreate={props.onCreateOrganization} />
          </>
        ) : card === 'published' && campaign && props.published ? (
          <>
            <header className="create-event-head">{closeButton}</header>
            <SuccessCard campaign={campaign} poster={poster} url={props.published.url} onOpenEvent={props.onOpenEvent} onShare={props.onShare} />
          </>
        ) : (
          <>
            <header className="create-event-head">
              <DialogTitle className="sr-only">New event</DialogTitle>
              <h2 className="create-event-name">{values.name ?? 'New event'}</h2>
              {closeButton}
            </header>
            <div className="create-event-body">
              {props.posterChoices && props.onChoosePoster && props.posterChoices.candidates.some((candidate) => candidate.canvas || props.posterChoices!.making) ? (
                <div className="create-event-cover" data-state="choices">
                  <PosterChoices {...props.posterChoices} wrap name={values.name ?? undefined} onChoose={props.onChoosePoster} />
                </div>
              ) : (
              <PosterSlot
                poster={poster}
                name={name}
                date={dateValue}
                place={values.place}
                disabled={busy}
                onMake={() => {
                  // Before there is anything to make a poster for, the slot hands over to the field.
                  if (!posterReady) {
                    focusComposer();
                    return;
                  }
                  void run(async () => {
                    if (await ensureDraft()) props.onMakePoster();
                  });
                }}
              />
              )}
              <ValueList className="create-event-rows">
                <FilledRow label="Date" value={dateValue} filled={dateFilled} onOpen={() => props.onEditRow('date')} />
                <FilledRow label="Place" value={values.place ?? 'Add place'} filled={values.place} onOpen={() => props.onEditRow('place')} />
                <FilledRow label="Tickets" value={props.tickets ?? 'Free · Unlimited'} filled={props.tickets} onOpen={() => props.onEditRow('tickets')} />
                <FilledRow
                  label="Plan"
                  value={props.planCount ? countLabel(props.planCount, 'task') : 'Add plan'}
                  filled={props.planCount ? String(props.planCount) : null}
                  onOpen={() => props.onEditRow('plan')}
                />
                <FilledRow label="Visibility" value="Unlisted" filled={null} onOpen={() => props.onEditRow('visibility')} />
                <FilledRow label="Organization" value={props.organization!.name} filled={null} onOpen={() => props.onEditRow('organization')} />
              </ValueList>
            </div>
            <div className="create-event-actions">
              {error ? (
                <p className="create-event-error" role="alert">{error}</p>
              ) : (
                <p className="create-event-filled" aria-live="polite" data-running={(busy && sent) || undefined}>
                  {busy && sent ? (
                    <>
                      <Spinner />
                      Filling in
                    </>
                  ) : (
                    reason && <span className="create-event-reason">{reason}</span>
                  )}
                </p>
              )}
              <Button className="create-event-primary" disabled={busy || !canPublish} onClick={props.onPublish}>
                Publish
              </Button>
            </div>
            <form className="create-event-field" data-expanded={expanded || undefined} onSubmit={submit}>
              <textarea
                aria-label="Describe your event"
                placeholder={values.name ? 'Describe a change…' : 'Name it, or describe it…'}
                rows={1}
                maxLength={2000}
                value={text}
                enterKeyHint="send"
                ref={composerRef}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.repeat) return;
                  event.preventDefault();
                  submit();
                }}
              />
              <div className="create-event-field-actions">
                {expandButton}
                {props.onVoice && (
                  <Button type="button" variant="ghost" size="icon" aria-label="Speak" title="Speak" onClick={props.onVoice}>
                    <Mic size={18} aria-hidden="true" />
                  </Button>
                )}
                <Button
                  type="submit"
                  size="icon"
                  className="create-event-send"
                  aria-label="Send"
                  title="Send"
                  data-ready={entry.kind !== 'empty' || undefined}
                  disabled={busy || entry.kind === 'empty'}
                >
                  {busy ? <Spinner /> : <ArrowUp size={18} aria-hidden="true" />}
                </Button>
              </div>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

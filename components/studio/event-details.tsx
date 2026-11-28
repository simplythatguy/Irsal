'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import type { Campaign } from '@/lib/document';
import type { WorkspaceIndex } from '@/lib/workspace';
import type { SocialAccount } from '@/lib/social-contract';
import { readBrandKit } from '@/lib/campaign-brand';
import type {
  EventLifecycle,
  OrganizationDefaults,
} from '@/lib/event-workspace';
import { eventLifecycleSchema } from '@/lib/event-workspace';
import {
  applyEventDetailsEdit,
  eventDetailsValues,
  eventEndCandidates,
  resolveEventEnd,
} from '@/lib/event-management';
import { useCachedRead } from '@/hooks/use-cached-read';
import { detailsPlaceKey, manageSavedKey, type ManageSaveFailure } from '@/lib/event-manage-values';
import { SaveButton, useAutosaveField, useSaveState, type SaveController } from '@/components/ui/save-state';
import { ValueList, ValueRow } from '@/components/ui/value-row';
import { ValueDisclosure } from './value-disclosure';
import { zoneDiffers, zoneName } from '@/lib/moment-label';
import { CampaignBrandFields } from './campaign-brand-fields';
import { ChoiceSelect, ValueChoice } from './choice-select';
import { OrganizationAccountChoices } from './organization-account-choices';
import { ReadPlaceholder } from './read-placeholder';
import { useReadCache } from './read-cache';
import type { TicketingRecord } from '@/lib/event-ticketing';
import { eventSchedule } from '@/lib/event-schedule';
import { publicEventDate, scheduleClock, zonedStartsAt } from '@/lib/event-dates';
import { eventChangeImpact } from '@/lib/event-change-impact';
import { canvasesFor } from '@/lib/canvases';
import { posterImageSource } from '@/lib/image-design';
import { publicEventLocation } from '@/lib/event-location';
import { loadLocationPicker } from './screen-modules';
import { EventSeriesTools } from './event-series-tools';
import { DateField } from './date-field';

const LocationPicker = loadLocationPicker.Screen;

/** Manage rows this screen edits; Repeat dates shows only the series tools. */
export type EventDetailsSection = 'details' | 'branding' | 'accounts' | 'series';

type Props = {
  section: EventDetailsSection;
  campaign: Campaign;
  index: WorkspaceIndex;
  accounts: SocialAccount[];
  onChange: (update: (current: Campaign) => Campaign) => void;
  onSave: () => Promise<unknown>;
  onInstancesCreated?: (campaigns: Campaign[]) => void | Promise<void>;
  instancesDisabled?: boolean;
};

/** Manage → Details, Branding, Share accounts and Repeat dates, one screen per row. */
/** The filled rarely used facts, named in the More details row. */
/** Every zone the browser knows, named by its city ("Edmonton"), with the current one included. */
function zoneChoices(current: string) {
  const zones = new Set(typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : []);
  zones.add('UTC');
  if (current) zones.add(current);
  const city = (zone: string) => {
    const parts = zone.split('/');
    const name = parts[parts.length - 1].replace(/_/g, ' ');
    return parts.length > 2 ? `${name}, ${parts[1].replace(/_/g, ' ')}` : name;
  };
  return [...zones].map((value) => ({ value, label: city(value) })).sort((a, b) => a.label.localeCompare(b.label));
}

/** The start of a long text as a row's value, cut at a word. */
function excerpt(text: string, length = 32) {
  const value = text.trim().replace(/\s+/g, ' ');
  if (value.length <= length) return value;
  const cut = value.slice(0, length);
  return cut.slice(0, cut.lastIndexOf(' ') > length / 2 ? cut.lastIndexOf(' ') : length).trimEnd() + '…';
}

function moreSummary(event: Campaign['event']) {
  const filled = (
    [
      ['title', 'Poster title'],
      ['organizer', 'Organizer'],
      ['date', 'Date wording'],
      ['time', 'Time wording'],
      ['website', 'Website'],
    ] as const
  ).filter(([field]) => event[field]?.trim());
  return filled.length > 2 ? `${filled.length} filled` : filled.map(([, label]) => label).join(', ');
}

/**
 * Saves one small personal edit through the event's native change and save, and reports it in the
 * Manage title area: "Saved.", or the reason with Retry while the host's draft stays in the field.
 */
async function saveOwnField(
  cache: ReturnType<typeof useReadCache>,
  eventId: string,
  controller: SaveController,
  onChange: Props['onChange'],
  onSave: Props['onSave'],
  update: (current: Campaign) => Campaign,
) {
  try {
    onChange(update);
    await onSave();
    cache.rememberState(manageSavedKey(eventId), Date.now());
  } catch (cause) {
    const failure: ManageSaveFailure = {
      failed: cause instanceof Error && cause.message ? cause.message : 'Could not save.',
      retry: controller.retry,
    };
    cache.rememberState(manageSavedKey(eventId), failure);
    throw cause;
  }
}

/** The place being edited in its sheet: the venue name and, when pinned, its exact spot. */
type PlaceDraft = { venue: string; location: Campaign['eventLocation'] | null };
const placeDraft = (values: Pick<Campaign, 'event' | 'eventLocation'>): PlaceDraft => ({
  venue: values.event.venue,
  location: publicEventLocation(values.eventLocation, values.event.venue) ? (values.eventLocation ?? null) : null,
});

export function EventDetailsScreen(props: Props) {
  const cache = useReadCache();
  // A save remounts the form so its next edit starts from the saved event.
  const [saves, setSaves] = useState(0);
  return (
    <EventDetailsForm
      key={props.campaign.id + ':' + props.section + ':' + saves}
      {...props}
      onSaved={() => {
        cache.rememberState(manageSavedKey(props.campaign.id), Date.now());
        setSaves((count) => count + 1);
      }}
    />
  );
}

function EventDetailsForm({
  section,
  campaign,
  index,
  accounts,
  onChange,
  onSave,
  onSaved,
  onInstancesCreated,
  instancesDisabled = false,
}: Props & { onSaved: () => void }) {
  const ticketing = useCachedRead<TicketingRecord>(
    '/api/events/' + campaign.id + '/ticketing',
    campaign.revision > 0,
  );
  const [scheduleSource, setScheduleSource] = useState(ticketing.data);
  const initialSchedule = ticketing.data
    ? eventSchedule(campaign, ticketing.data.settings)
    : {
        startsAt: campaign.lifecycle?.startsAt ?? null,
        endsAt: campaign.lifecycle?.endsAt ?? null,
        timeZone: campaign.lifecycle?.timeZone ?? null,
      };
  const [initialClock] = useState(() => scheduleClock(initialSchedule));
  const [start, setStart] = useState(initialClock.start);
  const [startOccurrence, setStartOccurrence] = useState(initialClock.startOccurrence);
  const [original] = useState(campaign);
  const [saved] = useState(() => JSON.stringify(eventDetailsValues(campaign)));
  const [edit, setEdit] = useState(() => eventDetailsValues(campaign));
  const [end, setEnd] = useState(initialClock.end);
  const [zone, setZone] = useState(
    initialSchedule.timeZone ??
      new Intl.DateTimeFormat().resolvedOptions().timeZone,
  );
  const [settlement, setSettlement] = useState<EventLifecycle['settlement']>(
    campaign.lifecycle?.settlement ?? (campaign.settled ? 'settled' : 'auto'),
  );
  const [endChanged, setEndChanged] = useState(false);
  const [occurrence, setOccurrence] = useState(initialClock.endOccurrence);
  if (ticketing.data && scheduleSource !== ticketing.data) {
    setScheduleSource(ticketing.data);
    if (!endChanged) {
      const next = eventSchedule(campaign, ticketing.data.settings);
      const clock = scheduleClock(next);
      setStart(clock.start);
      setEnd(clock.end);
      setZone(next.timeZone ?? 'UTC');
      setOccurrence(clock.endOccurrence);
      setStartOccurrence(clock.startOccurrence);
    }
  }
  const [busy, setBusy] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // A zone that reads like the host's own clock waits in More details.
  const [zoneInMore] = useState(() => !zoneDiffers(zone));
  // Start and end carry the zone's name exactly as the event page prints it, only when it differs.
  const shownZone = zoneDiffers(zone) ? zoneName(zone) : undefined;
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const locked = useRef(false);
  const cache = useReadCache();
  // "Edit date & location" asks for the place editor; the request is used once.
  const [placeAsked] = useState(() => cache.peekState<boolean>(detailsPlaceKey(campaign.id)) === true);
  useEffect(() => {
    if (placeAsked) cache.rememberState(detailsPlaceKey(campaign.id), false);
  }, [cache, campaign.id, placeAsked]);
  // The place is edited in its own sheet: one field, the map, and one Save that saves the event.
  const [place, setPlace] = useState<PlaceDraft | null>(() =>
    placeAsked ? placeDraft(eventDetailsValues(campaign)) : null,
  );
  // The name and description are small personal edits: each saves itself when it loses focus and
  // shows "Saved." beside the title. Everything else here changes what guests see and keeps Save.
  const autosave = useSaveState();
  const nameField = useAutosaveField(
    campaign.name,
    (name) => {
      if (!name) return Promise.reject(new Error('Give the event a name.'));
      return saveOwnField(cache, campaign.id, autosave, onChange, onSave, (current) => ({ ...current, name }));
    },
    autosave,
  );
  const descriptionField = useAutosaveField(
    campaign.event.description,
    (description) =>
      saveOwnField(cache, campaign.id, autosave, onChange, onSave, (current) => ({
        ...current,
        event: { ...current.event, description },
      })),
    autosave,
    { multiline: true },
  );
  const organization = index.campaigns.find(
    (group) => group.id === edit.campaignId,
  );
  const defaults = useCachedRead<OrganizationDefaults>(
    '/api/organization-defaults?organizationId=' +
      encodeURIComponent(edit.campaignId ?? ''),
    !!edit.campaignId && section === 'accounts',
  );
  const brandOverrides =
    edit.organizationOverrides.brandKit !== undefined ||
    edit.organizationOverrides.brandBrief !== undefined;
  const accountOverrides =
    edit.organizationOverrides.connectedAccountIds !== undefined;
  const currentIds =
    edit.organizationOverrides.connectedAccountIds ??
    defaults.data?.connectedAccountIds ??
    [];
  let candidates: string[] = [],
    timeError = '';
  if (end) {
    try {
      candidates = eventEndCandidates(end, zone);
      if (!candidates.length)
        timeError =
          'This time does not exist in that time zone because the clocks change.';
    } catch (cause) {
      timeError = (cause as Error).message;
    }
  }
  let startCandidates: string[] = [],
    startError = '';
  if (start) {
    try {
      startCandidates = eventEndCandidates(start, zone);
      if (!startCandidates.length)
        startError =
          'This start time does not exist because the clocks change.';
    } catch (cause) {
      startError =
        cause instanceof Error ? cause.message : 'Choose a valid start time.';
    }
  }
  function preparedEdit() {
      const lifecycle = endChanged
        ? eventLifecycleSchema.parse({
            settlement,
            startsAt: start
              ? zonedStartsAt(resolveEventEnd(start, zone, startOccurrence), zone)
              : null,
            ...(start || end ? { timeZone: zone.trim() } : {}),
            ...(end
              ? {
                  endsAt: zonedStartsAt(resolveEventEnd(end, zone, occurrence), zone),
                }
              : {}),
          })
        : edit.lifecycle;
      return {
        ...edit,
        name: edit.name.trim(),
        lifecycle,
        event: {
          ...edit.event,
          ...(endChanged && lifecycle?.startsAt && lifecycle.timeZone
            ? publicEventDate(lifecycle.startsAt, lifecycle.timeZone)
            : {}),
        },
      };
  }
  const impact = (() => {
    try { return eventChangeImpact(original, preparedEdit()); } catch { return []; }
  })();
  const posterCount = canvasesFor(original).filter((canvas) => !!posterImageSource(canvas.document, canvas.format)).length;
  async function save(placeEdit?: PlaceDraft) {
    if (locked.current || uploading) return;
    locked.current = true;
    setBusy(true);
    setError('');
    try {
      if (!organization)
        throw new Error('Choose an organization for this event.');
      if (organization.archived && organization.id !== original.campaignId)
        throw new Error('Choose an active organization.');
      if (
        edit.teamId &&
        !(index.teams ?? []).some(
          (team) =>
            team.id === edit.teamId && team.organizationId === edit.campaignId,
        )
      )
        throw new Error('Choose a team in this organization.');
      if (endChanged && campaign.revision > 0 && !ticketing.data)
        throw new Error(
          'Load the saved schedule before changing it. Go back and reopen Details to retry.',
        );
      const prepared = preparedEdit();
      const next = placeEdit
        ? {
            ...prepared,
            event: { ...prepared.event, venue: placeEdit.venue.trim() },
            eventLocation: placeEdit.location,
          }
        : prepared;
      // Native change/save handles revision conflicts, event reconciliation and history.
      onChange((current) => applyEventDetailsEdit(current, original, next));
      await onSave();
      onSaved();
      if (placeEdit && placeAsked) window.history.back();
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  if (section === 'series')
    return (
      <div className="event-management-form event-details-screen">
        <EventSeriesTools
          campaign={campaign}
          disabled={instancesDisabled || !ticketing.data || !!organization?.archived}
          onCreated={onInstancesCreated}
        />
      </div>
    );
  return (
    <form
      className="event-management-form event-details-screen"
      onSubmit={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        void save();
      }}
    >
      {section === 'details' && (
          <div className="event-management-form">
            {/* The event in one list of rows: the name edits in place, Description and Place open
                their fields under their row. */}
            <section className="event-management-section" aria-label="Event">
              <ValueList>
                <ValueRow
                  label={<Label htmlFor="event-name">Name</Label>}
                  control={
                    <Input
                      id="event-name"
                      className="v2m-row-text"
                      aria-label="Event name"
                      required
                      maxLength={200}
                      disabled={busy}
                      {...nameField}
                    />
                  }
                />
                <ValueDisclosure
                  label="Description"
                  value={excerpt(descriptionField.value)}
                >
                  <Label htmlFor="event-description" className="sr-only">Description</Label>
                  <Textarea id="event-description" maxLength={3000} disabled={busy} {...descriptionField} />
                </ValueDisclosure>
                <ValueRow
                  id="event-place"
                  label="Place"
                  value={edit.event.venue.trim() || 'Add'}
                  disabled={busy}
                  onClick={() => setPlace(placeDraft(edit))}
                />
              </ValueList>
              <Dialog
                open={!!place}
                onOpenChange={(open) => {
                  if (open || busy) return;
                  // Opened from a place action on the event page: closing returns there.
                  if (placeAsked) window.history.back();
                  else setPlace(null);
                }}
              >
                <DialogContent
                  className="event-product-dialog ds-flow-sheet event-place-sheet"
                  initialFocus={() =>
                    document.querySelector<HTMLInputElement>('.event-place-sheet input[aria-label="Place"]') ?? true
                  }
                >
                  <DialogTitle>Place</DialogTitle>
                  {place && (
                    <Suspense fallback={<ReadPlaceholder label="Opening location" />}>
                      <LocationPicker
                        key={edit.campaignId ?? 'unassigned'}
                        organizationId={edit.campaignId ?? ''}
                        teamId={edit.teamId}
                        teams={index.teams ?? []}
                        disabled={busy || !edit.campaignId}
                        focusField
                        value={place.location ?? null}
                        venue={place.venue}
                        onPlace={(venue, location) =>
                          setPlace({
                            venue: venue.slice(0, 300),
                            location: location
                              ? { address: location.address, lat: location.lat, lng: location.lng }
                              : null,
                          })
                        }
                      />
                    </Suspense>
                  )}
                  {error && place && (
                    <p className="event-management-error" role="alert">
                      {error}
                    </p>
                  )}
                  <footer className="ds-sheet-footer">
                    <Button
                      type="button"
                      disabled={
                        busy ||
                        !place ||
                        JSON.stringify(place) === JSON.stringify(placeDraft(edit))
                      }
                      onClick={() => place && void save(place)}
                    >
                      Save
                    </Button>
                  </footer>
                </DialogContent>
              </Dialog>
            </section>
            <section className="event-management-section" aria-labelledby="event-schedule-heading">
              <h2 id="event-schedule-heading">Schedule</h2>
              {ticketing.error && (
                <p className="event-management-error" role="alert">
                  The saved calendar could not be loaded. Close and reopen Event
                  details to retry.
                </p>
              )}
              <ValueList>
                <DateField
                  mode="datetime"
                  row="Starts"
                  zone={shownZone}
                  label="Start date and time"
                  optional
                  id="event-starts-at"
                  value={start}
                  disabled={busy}
                  invalid={!!startError}
                  onValueChange={(value) => {
                    setStart(value);
                    setEndChanged(true);
                    setStartOccurrence('');
                  }}
                />
                <DateField
                  mode="datetime"
                  row="Ends"
                  zone={shownZone}
                  label="End date and time"
                  optional
                  id="event-ends-at"
                  value={end}
                  disabled={busy}
                  invalid={!!timeError}
                  onValueChange={(value) => {
                    setEnd(value);
                    setEndChanged(true);
                    setOccurrence('');
                  }}
                />
                {!zoneInMore && (
                  <ValueChoice
                    id="event-timezone"
                    label="Time zone"
                    value={zone}
                    disabled={busy}
                    onValueChange={(value) => {
                      setZone(value);
                      setEndChanged(true);
                      setOccurrence('');
                      setStartOccurrence('');
                    }}
                    items={zoneChoices(zone)}
                  />
                )}
                <ValueChoice
                  id="event-settlement"
                  label="Status"
                  value={settlement}
                  disabled={busy}
                  onValueChange={(value) => {
                    setSettlement(value as EventLifecycle['settlement']);
                    setEndChanged(true);
                  }}
                  items={[
                    { value: 'auto', label: 'Ends automatically' },
                    { value: 'active', label: 'Keep active' },
                    { value: 'settled', label: 'Ended' },
                  ]}
                />
              </ValueList>
              {startError && (
                <p role="alert" className="event-management-error">
                  {startError}
                </p>
              )}
              {startCandidates.length > 1 && (
                <div className="event-management-field">
                  <Label htmlFor="event-start-occurrence">
                    This start time occurs twice
                  </Label>
                  <ChoiceSelect
                    id="event-start-occurrence"
                    value={startOccurrence}
                    onValueChange={(value) => {
                      setStartOccurrence(value);
                      setEndChanged(true);
                    }}
                    items={[
                      { value: '', label: 'Choose an occurrence' },
                      ...startCandidates.map((value, index) => ({
                        value,
                        label: `${index === 0 ? 'First' : 'Second'} occurrence · ${new Date(value).toLocaleTimeString([], { timeZone: zone, timeZoneName: 'short' })}`,
                      })),
                    ]}
                    disabled={busy}
                  />
                </div>
              )}
              {timeError && (
                <p role="alert" className="event-management-error">
                  {timeError}
                </p>
              )}
              {candidates.length > 1 && (
                <div className="event-management-field">
                  <Label htmlFor="event-end-occurrence">
                    This time occurs twice
                  </Label>
                  <ChoiceSelect
                    id="event-end-occurrence"
                    value={occurrence}
                    onValueChange={(value) => {
                      setOccurrence(value);
                      setEndChanged(true);
                    }}
                    items={[
                      { value: '', label: 'Choose an occurrence' },
                      ...candidates.map((value, index) => ({
                        value,
                        label: `${index === 0 ? 'First' : 'Second'} occurrence · ${new Date(value).toLocaleTimeString([], { timeZone: zone, timeZoneName: 'short' })}`,
                      })),
                    ]}
                    disabled={busy}
                  />
                </div>
              )}
            </section>
            <section className="event-management-section" aria-label="Organization">
              <ValueList>
                <ValueChoice
                  id="event-organization"
                  label="Organization"
                  value={edit.campaignId ?? ''}
                  disabled={busy}
                  items={index.campaigns
                    .filter((group) => !group.archived || group.id === edit.campaignId)
                    .map((group) => ({
                      value: group.id,
                      label: group.name + (group.archived ? ' · Archived' : ''),
                    }))}
                  onValueChange={(id) => setEdit((value) => ({ ...value, campaignId: id, teamId: null }))}
                />
                <ValueChoice
                  id="event-team"
                  label="Team"
                  value={edit.teamId ?? ''}
                  disabled={busy}
                  items={[
                    { value: '', label: 'No team' },
                    ...(index.teams ?? [])
                      .filter((team) => team.organizationId === edit.campaignId)
                      .map((team) => ({ value: team.id, label: team.name })),
                  ]}
                  onValueChange={(id) => setEdit((value) => ({ ...value, teamId: id || null }))}
                />
              </ValueList>
            </section>
            <div className="v2m-disclosure event-management-more">
              <button
                type="button"
                className="ds-value-row"
                aria-expanded={moreOpen}
                aria-controls="event-more-details"
                onClick={() => setMoreOpen(!moreOpen)}
              >
                <span>More details</span>
                <span className="ds-value-row-value">
                  {moreSummary(edit.event)}
                </span>
                {moreOpen ? <ChevronDown aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
              </button>
              {moreOpen && (
                <div id="event-more-details">
                  {zoneInMore && (
                    <ValueList>
                      <ValueChoice
                        id="event-timezone"
                        label="Time zone"
                        value={zone}
                        disabled={busy}
                        onValueChange={(value) => {
                          setZone(value);
                          setEndChanged(true);
                          setOccurrence('');
                          setStartOccurrence('');
                        }}
                        items={zoneChoices(zone)}
                      />
                    </ValueList>
                  )}
                  <div className="event-management-grid">
                    {(
                      [
                        'title',
                        'organizer',
                        'date',
                        'time',
                        'website',
                      ] as const
                    ).map((field) => (
                      <div key={field} className="event-management-field">
                        <Label htmlFor={'event-fact-' + field}>
                          {
                            {
                              title: 'Poster title',
                              organizer: 'Organizer',
                              date: 'Date wording',
                              time: 'Time wording',
                              website: 'Website',
                            }[field]
                          }
                        </Label>
                        <Input
                          id={'event-fact-' + field}
                          value={edit.event[field]}
                          maxLength={500}
                          disabled={busy}
                          onChange={(event) =>
                            setEdit((value) => ({
                              ...value,
                              event: { ...value.event, [field]: event.target.value },
                            }))
                          }
                        />
                </div>
              ))}
            </div>
                </div>
              )}
            </div>
          </div>
      )}
      {section === 'branding' && (
          <div className="event-management-form">
            <label
              className="event-management-switch"
              htmlFor="event-inherit-brand"
            >
              <span>Use organization branding</span>
              <Switch
                id="event-inherit-brand"
                checked={!brandOverrides}
                disabled={busy || uploading}
                onCheckedChange={(inherit) =>
                  setEdit((value) => ({
                    ...value,
                    organizationOverrides: inherit
                      ? value.organizationOverrides.connectedAccountIds !==
                        undefined
                        ? {
                            connectedAccountIds:
                              value.organizationOverrides.connectedAccountIds,
                          }
                        : {}
                      : {
                          ...value.organizationOverrides,
                          brandBrief: organization?.brandBrief ?? '',
                          brandKit: readBrandKit(organization?.brandKit),
                        },
                  }))
                }
              />
            </label>
            {brandOverrides ? (
              <>
                <div className="event-management-field">
                  <Label htmlFor="event-brand-brief">
                    Brand direction for this event
                  </Label>
                  <Textarea
                    id="event-brand-brief"
                    maxLength={3000}
                    value={
                      edit.organizationOverrides.brandBrief ??
                      organization?.brandBrief ??
                      ''
                    }
                    disabled={busy}
                    onChange={(event) =>
                      setEdit((value) => ({
                        ...value,
                        organizationOverrides: {
                          ...value.organizationOverrides,
                          brandBrief: event.target.value,
                        },
                      }))
                    }
                  />
                </div>
                <CampaignBrandFields
                  value={
                    edit.organizationOverrides.brandKit ??
                    readBrandKit(organization?.brandKit)
                  }
                  disabled={busy}
                  onUploading={setUploading}
                  onChange={(action) =>
                    setEdit((value) => {
                      const previous =
                        value.organizationOverrides.brandKit ??
                        readBrandKit(organization?.brandKit);
                      return {
                        ...value,
                        organizationOverrides: {
                          ...value.organizationOverrides,
                          brandKit:
                            typeof action === 'function'
                              ? action(previous)
                              : action,
                        },
                      };
                    })
                  }
                />
              </>
            ) : (
              <p className="event-management-note">
                Branding follows {organization?.name ?? 'the organization'}.
              </p>
            )}
          </div>
      )}
      {section === 'accounts' && (
          <div className="event-management-form">
            <label
              className="event-management-switch"
              htmlFor="event-inherit-accounts"
            >
              <span>Use organization account defaults</span>
              <Switch
                id="event-inherit-accounts"
                checked={!accountOverrides}
                disabled={busy || (!accountOverrides && !defaults.data)}
                onCheckedChange={(inherit) =>
                  setEdit((value) => {
                    const overrides = { ...value.organizationOverrides };
                    if (inherit) delete overrides.connectedAccountIds;
                    else
                      overrides.connectedAccountIds = [
                        ...(defaults.data?.connectedAccountIds ?? []),
                      ];
                    return { ...value, organizationOverrides: overrides };
                  })
                }
              />
            </label>
            {defaults.error && (
              <p className="event-management-error" role="alert">
                {defaults.error}
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => void defaults.load(true)}
                >
                  Try again
                </Button>
              </p>
            )}
            {!accountOverrides && !defaults.data && defaults.busy ? (
              <ReadPlaceholder label="Opening account defaults" />
            ) : (
              <OrganizationAccountChoices
                accounts={accounts}
                value={currentIds}
                disabled={!accountOverrides || busy}
                onChange={(ids) =>
                  setEdit((value) => ({
                    ...value,
                    organizationOverrides: {
                      ...value.organizationOverrides,
                      connectedAccountIds: ids,
                    },
                  }))
                }
              />
            )}
            {accountOverrides && !currentIds.length && (
              <p className="event-management-note">
                No default accounts selected for this event.
              </p>
            )}
          </div>
      )}
      {impact.length > 0 && (
        <details className="event-management-section">
          <summary>Review {impact.length} {impact.length === 1 ? 'change' : 'changes'}</summary>
          <dl className="event-change-facts">
            {impact.map((change) => <div key={change.field}>
              <dt>{change.field}</dt>
              <dd><span>{change.before}</span><span aria-label="changes to"> → </span><span>{change.after}</span></dd>
            </div>)}
          </dl>
          <p className="event-management-note">Save updates the private event details. Review and publish the page in Guests to change the public information.</p>
          {posterCount > 0 && <p className="event-management-note">{posterCount} saved {posterCount === 1 ? 'poster keeps' : 'posters keep'} the current artwork and wording. Request any artwork change explicitly in Chat.</p>}
          <p className="event-management-note">Review affected captions in Share. Saving these details does not notify attendees.</p>
        </details>
      )}
      {error && (
        <p className="event-management-error" role="alert">
          {error}
        </p>
      )}
      <div className="event-management-actions">
        <SaveButton
          type="submit"
          dirty={endChanged || JSON.stringify(edit) !== saved}
          pending={busy}
          disabled={uploading || !edit.name.trim() || !!timeError}
        >
          Save changes
        </SaveButton>
      </div>
    </form>
  );
}

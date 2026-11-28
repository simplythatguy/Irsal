'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, ListFilter, Plus, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { DesignRow, WorkspaceIndex } from '@/lib/workspace';
import {
  homeEvents,
  homeGroups,
  homeLeadStatus,
  homeLeadWhen,
  type HomeRow,
} from '@/lib/studio-home';
import { prefetchDesign } from '@/lib/design-cache';
import { LoadingIndicator } from '@/components/loading-indicator';
import { useReadCache, useSessionImage } from './read-cache';
import { ClimbingCount, DrawnTick, ProgressTrack } from './climbing-count';
import { DateText } from '@/components/ui/date-text';

type Scope = { organizationId: string | null; teamId: string | null };

/** "8:30 PM · The Annex · Riverside Community Club" on desktop; phones give the owner its own line. */
function OwnedLine({ line, owner }: { line: string; owner: string }) {
  return (
    <>
      {line}
      {line && owner && (
        <span className="studio-home-owner-dot" aria-hidden="true">
          {' · '}
        </span>
      )}
      {owner && <span className="studio-home-owner">{owner}</span>}
    </>
  );
}

function HomeEvent({ item, owner }: { item: HomeRow; owner: string }) {
  const cache = useReadCache();
  const source = useSessionImage(item.row.thumbnail ?? undefined);
  const warm = () => prefetchDesign(cache, item.row.id, item.row.revision);
  return (
    <a
      className="studio-home-row"
      href={'#event/' + encodeURIComponent(item.row.id)}
      onPointerEnter={warm}
      onFocus={warm}
    >
      <span className="studio-home-thumb" aria-hidden="true">
        {/* oxlint-disable-next-line next/no-img-element */}
        {source && <img src={source} alt="" loading="lazy" decoding="async" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }} />}
      </span>
      <span className="studio-home-text">
        <strong>{item.row.name}</strong>
        {(item.line || owner) && (
          <span>
            <OwnedLine line={item.line} owner={owner} />
          </span>
        )}
      </span>
      <span
        className="studio-home-trailing"
        data-tone={item.trailing.tone}
      >
        {item.trailing.text}
      </span>
    </a>
  );
}

/** The next upcoming event leads Home: its poster, a large count and a track. */
function HomeLead({ item, now, owner }: { item: HomeRow; now: number; owner: string }) {
  const cache = useReadCache();
  const source = useSessionImage(item.row.thumbnail ?? undefined);
  const warm = () => prefetchDesign(cache, item.row.id, item.row.revision);
  const status = homeLeadStatus(item.row, now);
  const when = homeLeadWhen(item.row, now);
  const whenShort = homeLeadWhen(item.row, now, { short: true });
  const href = '#event/' + encodeURIComponent(item.row.id);
  return (
    <article className="studio-home-lead" aria-label={item.row.name}>
      <a className="studio-home-lead-poster ds-poster-glow" href={href} onPointerEnter={warm} onFocus={warm} tabIndex={-1} aria-hidden="true">
        {source && (
          <>
            {/* oxlint-disable-next-line next/no-img-element */}
            <img className="ds-poster-glow-light" src={source} alt="" decoding="async" />
            {/* oxlint-disable-next-line next/no-img-element */}
            <img src={source} alt="" decoding="async" />
          </>
        )}
      </a>
      <div className="studio-home-lead-body">
        <a className="studio-home-lead-title" href={href} onPointerEnter={warm} onFocus={warm}>
          <h2>{item.row.name}</h2>
        </a>
        {when && (
          <p className="studio-home-lead-when">
            <span data-width="wide">
              <DateText>{when}</DateText>
            </span>
            <span data-width="narrow">
              <DateText>{whenShort}</DateText>
            </span>
          </p>
        )}
        {(item.row.venue?.trim() || owner) && (
          <p className="studio-home-lead-place">
            <OwnedLine line={item.row.venue?.trim() ?? ''} owner={owner} />
          </p>
        )}
        {item.trailing.tone === 'attention' && (
          <p className="studio-home-lead-attention">{item.trailing.text}</p>
        )}
        {status.kind === 'draft' ? (
          <p className="studio-home-lead-draft">Draft · not public</p>
        ) : (
          <div className="studio-home-lead-count">
            {/* The same count and reward line as the event page: "3 of 3 in", then "Everyone's in."
                at the line's end, or on a line of its own when the column is narrow. */}
            <p>
              <span className="studio-home-lead-stat">
                <ClimbingCount
                  id={(status.kind === 'day' ? 'in:' : 'going:') + item.row.id}
                  value={status.count}
                  phrase={status.phrase}
                  className="studio-home-lead-number"
                />
                <span aria-hidden="true">
                  {status.kind === 'day'
                    ? `of ${status.of} in`
                    : status.capacity === null
                      ? 'going'
                      : `going · ${Math.max(0, status.capacity - status.count)} left`}
                </span>
              </span>
              {status.kind === 'day' && status.of > 0 && status.count >= status.of && (
                <span className="studio-home-lead-moment">
                  <DrawnTick size={16} draw />
                  Everyone’s in.
                </span>
              )}
            </p>
            {(status.kind === 'day' ? status.of > 0 : status.capacity !== null) && (
              <ProgressTrack
                value={status.count}
                max={status.kind === 'day' ? status.of : (status.capacity ?? 0)}
              />
            )}
          </div>
        )}
        {/* The moment's next step, as the event page leads with it: Check in on the day, Share while
            guests can still register. */}
        {status.kind === 'day' ? (
          <a className="ds-button studio-home-lead-action" data-variant="primary" href={href + '/guests?mode=scan'}>
            Check in
          </a>
        ) : (
          status.kind === 'going' && (
            <a className="ds-button studio-home-lead-action" data-variant="outline" href={href + '/share'} data-prefetch-href={href + '/share'}>
              Share
            </a>
          )
        )}
      </div>
    </article>
  );
}

/** Home: one list of every hosted event, grouped by day, with Past collapsed at the bottom. */
export function StudioHome({
  index,
  loading,
  error,
  onRetry,
  onNew,
  failures,
}: {
  index: WorkspaceIndex;
  loading: boolean;
  error: string;
  onRetry: () => void;
  onNew: () => void;
  failures: ReadonlyMap<string, number>;
}) {
  const cache = useReadCache();
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [scope, setScope] = useState<Scope>(
    () => cache.peekState<Scope>('home-scope') ?? { organizationId: null, teamId: null },
  );
  const [pastOpen, setPastOpen] = useState(false);
  const pastId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, 60_000);
    window.addEventListener('focus', tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', tick);
    };
  }, []);
  useEffect(() => {
    if (searching) field.current?.focus();
  }, [searching]);
  const organizations = index.campaigns.filter((group) => !group.archived);
  const organization = organizations.find((group) => group.id === scope.organizationId);
  const teams = (index.teams ?? []).filter((team) => team.organizationId === organization?.id);
  const team = teams.find((value) => value.id === scope.teamId);
  // Each row names whose event it is when the list could mix them: its organization while every
  // organization is listed, its team inside one organization, nothing inside one team.
  const ownerOf = (row: DesignRow) =>
    !organization
      ? organizations.length > 1
        ? (organizations.find((group) => group.id === row.campaignId)?.name ?? '')
        : ''
      : team
        ? ''
        : (teams.find((value) => value.id === row.teamId)?.name ?? '');
  const scopeName = team?.name ?? organization?.name ?? 'All organizations';
  const openFilter = () => {
    setSearching(true);
    field.current?.focus();
  };
  const closeFilter = () => {
    setQuery('');
    setSearching(false);
  };
  const choose = (next: Scope) => {
    setScope(next);
    cache.rememberState('home-scope', next);
  };
  const { days, past } = homeGroups(
    homeEvents(index, { search: query, organizationId: organization?.id ?? null, teamId: team?.id ?? null }),
    now,
    failures,
  );
  const empty = !days.length && !past.length;
  // The next dated event leads; the list below holds everything else.
  const leadDay = query ? undefined : days.find((day) => day.key !== 'undated');
  const lead = leadDay?.rows[0];
  const listed = lead
    ? days
        .map((day) => (day === leadDay ? { ...day, rows: day.rows.slice(1) } : day))
        .filter((day) => day.rows.length)
    : days;
  const eventDay = !!lead && homeLeadStatus(lead.row, now).kind === 'day';
  return (
    <section className="studio-home ds-screen" aria-labelledby="studio-home-title">
      <header className="studio-home-heading ds-screen-head">
        <h1 id="studio-home-title">Events</h1>
        <div className="studio-home-tools">
          {/* One filter control: the organization menu ends with the name filter; with one
              organization the name filter stands alone. */}
          {organizations.length > 1 ? (
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button variant="ghost" size="sm" className="studio-home-scope" />}
                aria-label={'Filter events, ' + scopeName}
              >
                <span>{scopeName}</span>
                <ChevronDown size={15} aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="studio-menu">
                <DropdownMenuItem onClick={() => choose({ organizationId: null, teamId: null })}>
                  <span>All organizations</span>
                  {!organization && <Check size={15} />}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {organizations.map((group) => (
                  <DropdownMenuItem key={group.id} onClick={() => choose({ organizationId: group.id, teamId: null })}>
                    <span>{group.name}</span>
                    {group.id === organization?.id && !team && <Check size={15} />}
                  </DropdownMenuItem>
                ))}
                {!!teams.length && <DropdownMenuSeparator />}
                {teams.map((value) => (
                  <DropdownMenuItem key={value.id} onClick={() => choose({ organizationId: organization!.id, teamId: value.id })}>
                    <span>{value.name}</span>
                    {team?.id === value.id && <Check size={15} />}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={openFilter}>
                  <ListFilter size={15} aria-hidden="true" />
                  <span>Filter by name</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Filter events"
              title="Filter events"
              aria-expanded={searching}
              onClick={searching ? closeFilter : openFilter}
            >
              <ListFilter size={18} />
            </Button>
          )}
          <Button className="studio-home-new" variant={eventDay ? 'outline' : 'default'} onClick={onNew}>
            <Plus size={16} aria-hidden="true" />
            New event
          </Button>
        </div>
      </header>
      {searching && (
        <div className="studio-home-search">
          <ListFilter size={15} aria-hidden="true" />
          <Input
            ref={field}
            id="event-search"
            aria-label="Filter events"
            placeholder="Filter events"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') closeFilter();
            }}
          />
          <Button variant="ghost" size="icon-sm" aria-label="Close filter" title="Close filter" onClick={closeFilter}>
            <X size={16} />
          </Button>
        </div>
      )}
      {loading && empty ? (
        <LoadingIndicator label="Loading events" />
      ) : error && empty ? (
        <div className="studio-home-status" role="alert">
          <p>{error}</p>
          <Button variant="outline" size="sm" onClick={onRetry}>
            Try again
          </Button>
        </div>
      ) : empty ? (
        query ? (
          <p className="studio-home-status">No matching events</p>
        ) : (
          <div className="studio-home-empty">
            <span className="studio-home-thumb" aria-hidden="true" />
            <span className="studio-home-ghost" aria-hidden="true">
              <i />
              <i />
            </span>
            <p>No events yet</p>
          </div>
        )
      ) : (
        <div className="studio-home-list">
          {lead && <HomeLead key={lead.row.id} item={lead} now={now} owner={ownerOf(lead.row)} />}
          {listed.map((day) => (
            <section key={day.key} className="studio-home-day" aria-label={(day.title + ' ' + day.weekday).trim()}>
              <h2>
                {day.title}
                {day.weekday && <span>{day.weekday}</span>}
              </h2>
              {day.rows.map((item) => (
                <HomeEvent key={item.row.id} item={item} owner={ownerOf(item.row)} />
              ))}
            </section>
          ))}
          {!!past.length && (
            <section className="studio-home-past" aria-label="Past events">
              <Button
                variant="ghost"
                className="studio-home-past-toggle"
                aria-expanded={pastOpen}
                aria-controls={pastId}
                onClick={() => setPastOpen((value) => !value)}
              >
                <span>Past ({past.length})</span>
                <span className="studio-home-divider" aria-hidden="true" />
                {pastOpen ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
              </Button>
              <div id={pastId} hidden={!pastOpen}>
                {past.map((item) => (
                  <HomeEvent key={item.row.id} item={item} owner={ownerOf(item.row)} />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </section>
  );
}

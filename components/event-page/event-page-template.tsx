'use client';
import { useState, type ReactNode } from 'react';
import { ArrowUpRight, CalendarDays, Check, ChevronRight } from 'lucide-react';
import type { StatusLine } from '@/lib/event-page-state';
import { eventLocationUrl } from '@/lib/event-location';
import { DateText } from '@/components/ui/date-text';
import { EventLocationMap } from './event-location-map';
import './event-page.css';

export type EventPagePoster = { src: string; alt: string } | null;

export type EventPageLocation = {
  venue: string;
  address?: string;
  point?: { lat: number; lng: number };
  note?: string;
} | null;

export type EventPageTemplateProps = {
  poster: EventPagePoster;
  /** Host-only: posters to choose from, side by side in the poster's place. */
  posterChoices?: ReactNode;
  /** Hosts get the poster as a button with a pencil mark. */
  onPoster?: () => void;
  title: ReactNode;
  /** "Saved." after an inline rename, at the end of the date line so nothing moves. */
  titleNote?: ReactNode;
  dateLine: string;
  placeLine: string;
  status: StatusLine;
  /** Host-only: large counts that replace the status line. */
  stats?: ReactNode;
  /** The main button followed by the controls that sit beside it. */
  actions: ReactNode;
  /** Host-only: quiet text buttons under a full-width main button on phones. */
  quietActions?: ReactNode;
  /** Host-only: the next Plan task or run-of-show row. */
  nextStep?: ReactNode;
  /** Content that belongs under the actions, such as a registration receipt. */
  afterActions?: ReactNode;
  about: string;
  location: EventPageLocation;
  hostedBy: { name: string; href?: string } | null;
  /** Host-only: the place row opens the exact-spot picker while there is no pin. */
  onAddSpot?: () => void;
  /** Further reviewed sections (series, agenda, good to know). */
  children?: ReactNode;
  /** Host-only: reserves room for the composer at the bottom. */
  composerSpace?: boolean;
};

export function EventStatus({ status }: { status: StatusLine }) {
  const progress = status.progress;
  return (
    <>
      <output className="ep-status" data-tone={status.tone}>
        {status.tone === 'confirmed' && <Check size={16} strokeWidth={2.4} aria-hidden="true" />}
        {status.text}
      </output>
      {status.quote && <blockquote className="ep-quote">{status.quote}</blockquote>}
      {progress && progress.total > 0 && (
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- The bar uses the Studio track styling; native progress cannot.
        <div role="progressbar"
          className="ep-progress"
          aria-label="Checked in"
          aria-valuemin={0}
          aria-valuemax={progress.total}
          aria-valuenow={progress.done}
        >
          <i style={{ width: Math.min(100, (progress.done / progress.total) * 100) + '%' }} />
        </div>
      )}
    </>
  );
}

/** Directions to a named place when there is no exact pin yet. */
export function placeSearchUrl(place: string) {
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(place);
}

function PlaceText({ place, detail, note }: { place: string; detail: string; note?: string }) {
  return (
    <span className="ep-place-text">
      <span>{place}</span>
      {detail && <span className="ep-muted">{detail}</span>}
      {note && <span className="ep-muted">{note}</span>}
    </span>
  );
}

export function EventPageTemplate({
  poster,
  posterChoices,
  onPoster,
  title,
  titleNote,
  dateLine,
  placeLine,
  status,
  stats,
  actions,
  quietActions,
  nextStep,
  afterActions,
  about,
  location,
  hostedBy,
  onAddSpot,
  children,
  composerSpace,
}: EventPageTemplateProps) {
  // A poster that replaces another fades in over it, then the old one is dropped.
  const [shownSrc, setShownSrc] = useState(poster?.src);
  const [previousSrc, setPreviousSrc] = useState<string | null>(null);
  if (poster?.src !== shownSrc) {
    setPreviousSrc(shownSrc && poster ? shownSrc : null);
    setShownSrc(poster?.src);
  }
  const art = poster ? (
    <>
      {previousSrc && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="ep-poster-previous" src={previousSrc} alt="" aria-hidden="true" />
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        key={poster.src}
        src={poster.src}
        alt={poster.alt}
        data-arriving={previousSrc ? '' : undefined}
        onAnimationEnd={() => setPreviousSrc(null)}
      />
    </>
  ) : (
    <span className="ep-poster-empty" aria-hidden="true">
      <CalendarDays size={36} strokeWidth={1.5} />
    </span>
  );
  const place = location && (location.venue || location.address);
  const placeSecondLine = location?.address && location.address !== place ? location.address : '';
  return (
    <div className="ep" data-composer={composerSpace || undefined}>
      <div className="ep-poster-column">
        {posterChoices ?? (
        <div className="ep-poster-frame ds-poster-glow">
          {poster && (
            // eslint-disable-next-line @next/next/no-img-element
            <img className="ds-poster-glow-light" src={poster.src} alt="" aria-hidden="true" />
          )}
          {onPoster ? (
            <button type="button" className="ep-poster" onClick={onPoster} aria-label="Open poster">
              {art}
            </button>
          ) : (
            <div className="ep-poster">{art}</div>
          )}
        </div>
        )}
      </div>
      <div className="ep-body">
        <h1 className="ep-title">{title}</h1>
        {titleNote && <div className="ep-title-note">{titleNote}</div>}
        {(dateLine || placeLine) && (
          <div className="ep-facts">
            {dateLine && (
              <p className="ep-date">
                <DateText>{dateLine}</DateText>
              </p>
            )}
            {placeLine && <p className="ep-place">{placeLine}</p>}
          </div>
        )}
        {stats ?? <EventStatus status={status} />}
        <div className="ep-actions">{actions}</div>
        {quietActions && <div className="ep-quiet-actions">{quietActions}</div>}
        {nextStep}
        {afterActions}
        {about && (
          <section className="ep-section" aria-labelledby="ep-about">
            <h2 id="ep-about" tabIndex={-1}>
              About
            </h2>
            <p className="ep-about">{about}</p>
          </section>
        )}
        {place && (
          <section className="ep-section" aria-labelledby="ep-location">
            <h2 id="ep-location">Location</h2>
            {location.point && <EventLocationMap point={location.point} label={'Map of ' + place} />}
            {/* One row: the place, then its one action, whose target covers the row. */}
            <div className="ep-place-row">
              <PlaceText place={place} detail={placeSecondLine} note={location.note} />
              {!location.point && onAddSpot ? (
                <button type="button" className="ep-place-action" onClick={onAddSpot}>
                  Add exact spot
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              ) : (
                <a
                  className="ep-place-action"
                  href={location.point ? eventLocationUrl(location.point) : placeSearchUrl(placeSecondLine ? place + ', ' + placeSecondLine : place)}
                  target="_blank"
                  rel="noreferrer"
                >
                  Directions
                  <ArrowUpRight size={16} aria-hidden="true" />
                </a>
              )}
            </div>
          </section>
        )}
        {children}
        {hostedBy?.name && (
          <section className="ep-section" aria-labelledby="ep-host">
            <h2 id="ep-host">Hosted by</h2>
            <p className="ep-host">
              <span className="ep-host-mark" aria-hidden="true">
                {hostedBy.name
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((word) => word[0]?.toUpperCase())
                  .join('')}
              </span>
              {hostedBy.href ? <a href={hostedBy.href}>{hostedBy.name}</a> : hostedBy.name}
            </p>
          </section>
        )}
      </div>
    </div>
  );
}

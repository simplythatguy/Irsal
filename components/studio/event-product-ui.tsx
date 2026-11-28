'use client';
import type { ReactNode } from 'react';
import { CalendarDays, ImageIcon, MapPin, RefreshCw } from 'lucide-react';
import Image from 'next/image';
import type { Campaign } from '@/lib/document';
import { canvasesFor } from '@/lib/canvases';
import { posterImageSource } from '@/lib/image-design';
import { Button } from '@/components/ui/button';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { LoadingIndicator } from '@/components/loading-indicator';
import { useSessionImage } from './read-cache';

export function EventPageHeader({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <header className="event-product-heading">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {children && <div className="event-heading-actions">{children}</div>}
    </header>
  );
}
export function EventSection({
  title,
  action,
  children,
  className = '',
}: {
  /** Omit when the selected tab already names the section. */
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={'event-product-section ' + className}>
      {(title || action) && (
        <header>
          {title && <h2>{title}</h2>}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}
export function EventEmpty({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="event-product-empty">
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
export function EventReadState({
  busy,
  error,
  hasData,
  retry,
}: {
  busy: boolean;
  error: string;
  hasData: boolean;
  retry: () => void;
}) {
  return error ? (
    <div className="event-product-error" role="alert">
      <span>
        {hasData
          ? 'Couldn’t refresh. Your last saved view is still here. '
          : ''}
        {error}
      </span>
      <Button variant="outline" size="sm" disabled={busy} onClick={retry}>
        Try again
      </Button>
    </div>
  ) : busy && !hasData ? (
    <LoadingIndicator label="Loading event" page />
  ) : null;
}
export function EventRefresh({
  busy,
  onClick,
}: {
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        data-slot="button"
        render={
          <Button
            variant="ghost"
            size="icon"
            disabled={busy}
            aria-label="Refresh event"
            onClick={onClick}
          />
        }
      >
        <RefreshCw size={16} className={busy ? 'animate-spin' : ''} />
      </TooltipTrigger>
      <TooltipContent role="tooltip">Refresh event</TooltipContent>
    </Tooltip>
  );
}
export function EventArtwork({
  campaign,
  className = '',
  canvasId,
}: {
  campaign: Campaign;
  className?: string;
  canvasId?: string | null;
}) {
  const posters = canvasesFor(campaign).filter(
    (canvas) => !!posterImageSource(canvas.document, canvas.format),
  );
  const poster =
    canvasId === undefined
      ? posters.at(-1)
      : posters.find((canvas) => canvas.id === canvasId);
  const source = useSessionImage(
    poster ? posterImageSource(poster.document, poster.format) : undefined,
  );
  return (
    <div className={'event-product-artwork ' + className}>
      {source ? (
        <Image
          src={source}
          alt={poster?.name ?? 'Event poster'}
          fill
          unoptimized
          sizes="320px"
        />
      ) : (
        <div className="event-artwork-placeholder" aria-hidden="true">
          <ImageIcon size={32} strokeWidth={1.25} />
        </div>
      )}
    </div>
  );
}
export function EventFacts({ campaign }: { campaign: Campaign }) {
  return (
    <div className="event-product-facts">
      <span>
        <CalendarDays size={15} />
        {[campaign.event.date, campaign.event.time]
          .filter(Boolean)
          .join(' · ') || 'Date to be decided'}
      </span>
      <span>
        <MapPin size={15} />
        {campaign.event.venue || 'Location to be decided'}
      </span>
    </div>
  );
}
export function downloadEventFile(
  contents: string,
  name: string,
  type = 'text/plain;charset=utf-8',
) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

'use client';
// Prepared private uploads must be displayed byte-for-byte, without image optimization.
/* eslint-disable next/no-img-element */

import { useState } from 'react';
import { LoaderCircle, Maximize2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { PLATFORM_NAMES } from '@/lib/social-platforms';
import {
  studioReviewEvidence,
  studioReviewMediaKey,
  studioReviewMediaKeys,
  studioReviewMediaUrl,
  type StudioMediaReviewEvidence,
  type StudioShareReview,
} from '@/lib/studio-native-review';
import styles from './studio-share-confirmation.module.css';

const labels = {
  publish: 'Publish',
  schedule: 'Schedule',
  retry_failed: 'Retry failed delivery',
  cancel_schedule: 'Cancel scheduled delivery',
};

export function StudioShareConfirmation({
  review,
  eventId,
  revision,
  onConfirm,
  onDecline,
}: {
  review: StudioShareReview;
  eventId: string;
  revision: number;
  onConfirm?: (id: string, evidence?: StudioMediaReviewEvidence) => void;
  onDecline?: (id: string) => void;
}) {
  const [loaded, setLoaded] = useState<Record<string, 'loaded' | 'failed'>>({});
  const [attempt, setAttempt] = useState(0);
  const [expanded, setExpanded] = useState<{
    destination: number;
    index: number;
  } | null>(null);
  const keys = studioReviewMediaKeys(review);
  const evidence = studioReviewEvidence(
    review,
    keys.filter((key) => loaded[key] === 'loaded'),
  );
  const failed = keys.some((key) => loaded[key] === 'failed');
  const stale = eventId !== review.eventId || revision !== review.revision;
  const expandedMedia = expanded
    ? review.destinations[expanded.destination].media[expanded.index]
    : null;
  function record(key: string, status: 'loaded' | 'failed') {
    setLoaded((prior) => ({ ...prior, [key]: status }));
  }
  return (
    <section className={styles.review} aria-label="Review sharing action">
      <h2>{labels[review.action]}</h2>
      {review.recovery && (
        <p className={styles.muted}>
          Check the saved request with its original content and timing.
        </p>
      )}
      {review.destinations.map((destination, di) => (
        <section
          className={styles.destination}
          key={`${destination.id}:${di}`}
          aria-label={`${destination.account.name} · ${destination.postType}`}
        >
          <header>
            <h3>{destination.account.name}</h3>
            <p>
              {PLATFORM_NAMES[destination.account.platform]} ·{' '}
              {destination.postType}
            </p>
            {destination.account.username && (
              <p>{destination.account.username}</p>
            )}
            {destination.account.connectionName && (
              <p>{destination.account.connectionName}</p>
            )}
          </header>
          {destination.recipient && (
            <p>
              {destination.recipient.kind === 'conversation'
                ? 'Recipient'
                : 'Channel'}
              : {destination.recipient.name}
            </p>
          )}
          <p className={styles.timing}>
            {destination.timing.at ? (
              <>
                <time dateTime={destination.timing.at}>
                  {new Intl.DateTimeFormat('en', {
                    dateStyle: 'full',
                    timeStyle: 'long',
                    timeZone: destination.timing.timeZone ?? 'UTC',
                  }).format(new Date(destination.timing.at))}
                </time>
                <small>
                  {destination.timing.timeZone ?? 'UTC'} ·{' '}
                  {destination.timing.at}
                </small>
                <small>{destination.timing.label}</small>
              </>
            ) : (
              'Publish now'
            )}
          </p>
          <ol
            className={styles.images}
            aria-label="Prepared images in publishing order"
          >
            {destination.media.map((media, mi) => {
              const key = studioReviewMediaKey(review, di, mi);
              return (
                <li key={key}>
                  <figure data-canvas-id={media.canvasId}>
                    <div className={styles.frame} aria-busy={!loaded[key]}>
                      <img
                        key={attempt}
                        src={studioReviewMediaUrl(media)}
                        width={media.width}
                        height={media.height}
                        alt={`Poster ${mi + 1} of ${destination.media.length}: ${media.name}, prepared for ${destination.account.name} ${destination.postType}`}
                        className={
                          loaded[key] === 'loaded'
                            ? styles.visible
                            : styles.loadingImage
                        }
                        onLoad={(event) => {
                          const image = event.currentTarget;
                          record(
                            key,
                            image.naturalWidth === media.width &&
                              image.naturalHeight === media.height &&
                              image.getAttribute('src') ===
                                studioReviewMediaUrl(media)
                              ? 'loaded'
                              : 'failed',
                          );
                        }}
                        onError={() => record(key, 'failed')}
                      />
                      {!loaded[key] && (
                        <output className={styles.imageStatus}>
                          <LoaderCircle
                            className="animate-spin"
                            size={18}
                            aria-hidden="true"
                          />
                          <span className="sr-only">
                            Loading image {mi + 1}
                          </span>
                        </output>
                      )}
                      {loaded[key] === 'failed' && (
                        <span className={styles.imageStatus} role="alert">
                          Image {mi + 1} couldn’t load.
                        </span>
                      )}
                    </div>
                    <figcaption>
                      <span>
                        {mi + 1}. {media.name}
                        <small>
                          {media.width} × {media.height}
                        </small>
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={loaded[key] !== 'loaded'}
                        aria-label={`Enlarge image ${mi + 1} for ${destination.account.name}`}
                        onClick={() =>
                          setExpanded({ destination: di, index: mi })
                        }
                      >
                        <Maximize2 size={16} />
                      </Button>
                    </figcaption>
                  </figure>
                </li>
              );
            })}
          </ol>
          <div className={styles.caption}>
            <span className={styles.muted}>Caption</span>
            <p>{destination.caption || 'No caption'}</p>
          </div>
          {!!destination.details.length && (
            <dl className={styles.details}>
              {destination.details.map((detail) => (
                <div key={detail.label}>
                  <dt>{detail.label}</dt>
                  <dd>{detail.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {destination.account.platform === 'tiktok' &&
            review.action !== 'cancel_schedule' && (
              <p className={styles.muted}>
                Confirming gives TikTok permission to publish this caption and
                these images.
              </p>
            )}
        </section>
      ))}
      {stale ? (
        <p role="alert">
          The Event changed. Cancel and review the latest draft.
        </p>
      ) : failed ? (
        <p role="alert">
          Every prepared image must load before you can confirm.
        </p>
      ) : !evidence ? (
        <output className={styles.muted}>Loading prepared images…</output>
      ) : null}
      <footer className={styles.actions}>
        <Button
          disabled={stale || !evidence || !onConfirm}
          onClick={() => {
            if (!stale && evidence) onConfirm?.(review.operationId, evidence);
          }}
        >
          {review.recovery ? 'Check saved request' : labels[review.action]}
        </Button>
        <Button
          variant="outline"
          onClick={() => onDecline?.(review.operationId)}
        >
          Cancel
        </Button>
        {failed && !stale && (
          <Button
            variant="ghost"
            onClick={() => {
              setLoaded({});
              setAttempt((n) => n + 1);
            }}
          >
            Retry images
          </Button>
        )}
      </footer>
      <Dialog
        open={!!expandedMedia}
        onOpenChange={(open) => {
          if (!open) setExpanded(null);
        }}
      >
        <DialogContent className={styles.dialog} aria-describedby={undefined}>
          <DialogTitle>{expandedMedia?.name}</DialogTitle>
          {expandedMedia && (
            <img
              src={studioReviewMediaUrl(expandedMedia)}
              width={expandedMedia.width}
              height={expandedMedia.height}
              alt={`Prepared poster ${(expanded?.index ?? 0) + 1}: ${expandedMedia.name}`}
              onError={() => {
                if (expanded)
                  record(
                    studioReviewMediaKey(
                      review,
                      expanded.destination,
                      expanded.index,
                    ),
                    'failed',
                  );
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}

'use client';
/* oxlint-disable jsx-a11y/prefer-tag-over-role -- This custom media slider contains complete poster images rather than a native range thumb. */
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import useEmblaCarousel from 'embla-carousel-react';
import { ChevronLeft, ChevronRight, ImagePlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { LoadingIndicator } from '@/components/loading-indicator';
import type { SocialMedia } from '@/lib/social-contract';
import { SocialVideo } from './social-video';
import { useSessionImageState } from './read-cache';
import styles from './poster-image-recovery.module.css';

function PreviewImage({
  item,
  alt,
  fallback,
}: {
  item: SocialMedia;
  alt: string;
  fallback?: ReactNode;
}) {
  const image = useSessionImageState('/api/assets/' + item.id);
  const source = image.url;
  const [loaded, setLoaded] = useState('');
  const [failed, setFailed] = useState('');
  // Failed private reads have no direct URL fallback. Keep their error distinct
  // from a pending image, including when another consumer retries this source.
  const error = image.status === 'error' || (!!source && failed === source);
  const ready =
    !error && !!source && (source.startsWith('blob:') || loaded === source);
  return (
    <div
      className="share-preview-image"
      aria-busy={(!ready && !error) || undefined}
      style={{ '--preview-ratio': item.width / item.height } as CSSProperties}
    >
      {/* oxlint-disable-next-line next/no-img-element */}
      <img
        src={source}
        alt={alt}
        width={item.width}
        height={item.height}
        draggable={false}
        style={{ visibility: ready ? 'visible' : 'hidden' }}
        onLoad={(event) => {
          const image = event.currentTarget;
          void image.decode().then(
            () => setLoaded(source ?? ''),
            () => setFailed(source ?? ''),
          );
        }}
        onError={() => setFailed(source ?? '')}
      />
      {!ready && (
        <div className="share-preview-image-placeholder">
          {error || image.retrying ? (
            <div className={styles.recovery}>
              {image.retrying ? (
                <LoadingIndicator label="Retrying preview image" />
              ) : (
                <p role="alert">Preview unavailable</p>
              )}
              {image.retry && (
                <Button
                  variant="outline"
                  aria-label="Retry preview image"
                  disabled={image.retrying}
                  onClick={() => void image.retry?.()}
                >
                  Retry
                </Button>
              )}
            </div>
          ) : (
            (fallback ?? <span className="sr-only">Loading preview…</span>)
          )}
        </div>
      )}
    </div>
  );
}

/** Browse the actual posting order without changing the selected upload. */
export function SharePreview({
  media,
  fallback,
  label = 'Post preview',
}: {
  media: SocialMedia[];
  fallback?: ReactNode;
  label?: string;
}) {
  const [viewport, carousel] = useEmblaCarousel({
    loop: true,
    align: 'center',
    duration: 28,
    breakpoints: { '(prefers-reduced-motion: reduce)': { duration: 0 } },
  });
  const [position, setPosition] = useState(0);
  const index = position % Math.max(1, media.length);
  const multiple = media.length > 1 && media.every((m) => m.kind === 'image');
  // Two full-width slides need a longer track to loop at every viewport size.
  const slides = multiple && media.length === 2 ? [...media, ...media] : media;
  useEffect(() => {
    if (!carousel) return;
    const update = () => setPosition(carousel.selectedScrollSnap());
    update();
    carousel.on('select', update).on('reInit', update);
    return () => {
      carousel.off('select', update).off('reInit', update);
    };
  }, [carousel, media.length]);
  return (
    <section
      className="share-preview"
      aria-label={label}
      aria-roledescription={multiple ? 'carousel' : undefined}
    >
      {media[0]?.kind === 'video' ? (
        <div className="share-preview-art">
          <SocialVideo
            src={'/api/assets/' + media[0].id}
            preload="metadata"
            aria-label={label}
          />
        </div>
      ) : media.length ? (
        <div
          className="share-preview-viewport"
          ref={viewport}
          tabIndex={multiple ? 0 : -1}
          role="slider"
          aria-label="Preview image"
          aria-valuemin={1}
          aria-valuemax={media.length}
          aria-valuenow={index + 1}
          aria-valuetext={`Image ${index + 1} of ${media.length}`}
          onKeyDown={(event) => {
            if (!multiple) return;
            if (
              ['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)
            ) {
              event.preventDefault();
              if (event.key === 'Home') carousel?.scrollTo(0);
              else if (event.key === 'End')
                carousel?.scrollTo(media.length - 1);
              else if (event.key === 'ArrowRight') carousel?.scrollNext();
              else carousel?.scrollPrev();
            }
          }}
        >
          <div className="share-preview-track">
            {slides.map((item, at) => (
              <div
                className="share-preview-slide"
                key={item.id + ':' + at}
                data-current={at === position || undefined}
                aria-hidden={at !== position}
              >
                <div className="share-preview-art">
                  <PreviewImage
                    item={item}
                    fallback={at === 0 ? fallback : undefined}
                    alt={
                      label +
                      (multiple ? `, image ${(at % media.length) + 1}` : '')
                    }
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="share-preview-art">
          {fallback ?? (
            <div className="share-preview-empty">
              <ImagePlus size={32} strokeWidth={1.3} />
              <span>Choose a poster</span>
            </div>
          )}
        </div>
      )}
      {multiple && (
        <div className="share-preview-navigation">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Previous image"
            onClick={() => carousel?.scrollPrev()}
          >
            <ChevronLeft size={16} />
          </Button>
          <span aria-live="polite">
            {index + 1} of {media.length}
          </span>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Next image"
            onClick={() => carousel?.scrollNext()}
          >
            <ChevronRight size={16} />
          </Button>
        </div>
      )}
    </section>
  );
}

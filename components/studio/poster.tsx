'use client';
import { createContext, useContext, useEffect, useId, useState } from 'react';
import {
  FORMATS,
  dimensions,
  layersForFormat,
  visibleLayers,
  type Format,
  type PosterDocument,
} from '@/lib/document';
import { layerSvg } from '@/lib/svg';
import { browserTextMeasurer } from '@/lib/typography';
import { loadPosterImages, imageSize } from '@/lib/image-metrics';
import { posterImageSource } from '@/lib/image-design';
import { Button } from '@/components/ui/button';
import { LoadingIndicator } from '@/components/loading-indicator';
import { useSessionImageState } from './read-cache';
import styles from './poster-image-recovery.module.css';

/** Only standalone frames opt in; a thumbnail may already be inside a button. */
export const PosterImageRecovery = createContext(false);

export type PosterProps = {
  document: PosterDocument;
  format: Format;
  idPrefix?: string;
};
/** Image-only interaction lives in ImageComments; legacy layers are readable, never editable. */
export function Poster({
  document: doc,
  format,
  idPrefix = 'poster',
}: PosterProps) {
  const instance = useId();
  const recoverImage = useContext(PosterImageRecovery);
  const completeImage = posterImageSource(doc, format);
  const image = useSessionImageState(completeImage);
  const imageUrl = image.url;
  const imageMissing = !!completeImage && !imageUrl;
  const imageFailed = imageMissing && image.status === 'error';
  const imagePending = imageMissing && !imageFailed;
  const [ready, setReady] = useState(0);
  useEffect(() => {
    // Native SVG already fits complete images. Measuring them separately
    // would fetch the same private asset twice, before and during rendering.
    if (completeImage) return;
    let live = true;
    void loadPosterImages(doc)
      .then(() => {
        if (live) setReady((value) => value + 1);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [doc, completeImage]);
  const { width, height } = dimensions(doc, format);
  const measure = ready ? browserTextMeasurer() : undefined;
  const poster = (
    <svg
      className="poster-svg"
      viewBox={`0 0 ${width} ${height}`}
      xmlns="http://www.w3.org/2000/svg"
      aria-label={`${FORMATS[format].label} poster${imageFailed ? ' unavailable' : ''}`}
      aria-busy={imagePending || undefined}
    >
      <defs>
        <clipPath id={`${instance}-paper`}>
          <rect width={width} height={height} />
        </clipPath>
      </defs>
      <rect
        width={width}
        height={height}
        fill={
          imageMissing
            ? imageFailed
              ? 'var(--muted)'
              : '#eae7e3'
            : doc.background
        }
      />
      {visibleLayers(layersForFormat(doc, format, measure)).map(
        (layer, index) => (
          <g
            key={layer.id}
            opacity={layer.opacity ?? 1}
            clipPath={`url(#${instance}-paper)`}
            dangerouslySetInnerHTML={{
              __html: layerSvg(
                layer,
                width,
                height,
                `${instance}-${idPrefix}-${index}`,
                measure,
                completeImage
                  ? (imageUrl ??
                      'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=')
                  : layer.src,
                completeImage ? undefined : imageSize(layer.src),
              ),
            }}
          />
        ),
      )}
      {imageFailed && !recoverImage && (
        <text
          x={width / 2}
          y={height / 2}
          textAnchor="middle"
          dominantBaseline="middle"
          fill="var(--foreground)"
          fontSize={width / 20}
        >
          Poster unavailable
        </text>
      )}
    </svg>
  );
  return (
    <>
      {poster}
      {recoverImage && (imageFailed || image.retrying) && (
        <div
          className={styles.recovery}
          data-comment-controls
          data-board-controls
        >
          {image.retrying ? (
            <LoadingIndicator label="Retrying poster image" />
          ) : (
            <p role="alert">Poster unavailable</p>
          )}
          {image.retry && (
            <Button
              variant="outline"
              aria-label="Retry poster image"
              disabled={image.retrying}
              onClick={() => void image.retry?.()}
            >
              Retry
            </Button>
          )}
        </div>
      )}
    </>
  );
}

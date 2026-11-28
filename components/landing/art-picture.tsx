import assets from './artwork-assets.json';

/** Fingerprints per name in `build:landing-images`, one per width. */
const widths = [320, 640, 1080];

export type ArtFormat = 'portrait' | 'story' | 'square' | 'landscape';

/** One responsive marketing image: AVIF sources with the WebP export behind. */
export function ArtPicture({
  id,
  alt,
  eager = false,
  preload = false,
  format = 'portrait',
  sizes = '(max-width: 700px) 46vw, (max-width: 1000px) 31vw, 24vw',
}: {
  id: string;
  alt: string;
  eager?: boolean;
  /** Loads at low priority even while hidden, for images revealed later. */
  preload?: boolean;
  format?: ArtFormat;
  sizes?: string;
}) {
  const file = format === 'portrait' ? id : `${id}-${format}`;
  const optimized = (assets as Record<string, string[]>)[file];
  return (
    <picture>
      {optimized && (
        <source
          type="image/avif"
          sizes={sizes}
          srcSet={optimized
            .map(
              (hash, index) =>
                `/landing/optimized/${file}-${widths[index]}-${hash}.avif ${widths[index]}w`,
            )
            .join(', ')}
        />
      )}
      {/* Static marketing exports have no runtime image-service dependency. */}
      {/* oxlint-disable-next-line next/no-img-element */}
      <img
        src={`/landing/${file}.webp`}
        srcSet={`/landing/${file}-640.webp 640w, /landing/${file}.webp 1080w`}
        sizes={sizes}
        width={1080}
        height={
          format === 'story'
            ? 1920
            : format === 'square'
              ? 1080
              : format === 'landscape'
                ? 608
                : 1350
        }
        alt={`${alt}${format === 'portrait' ? '' : ` ${format[0].toUpperCase() + format.slice(1)} campaign adaptation.`}`}
        loading={eager || preload ? 'eager' : 'lazy'}
        fetchPriority={eager ? 'high' : 'low'}
        decoding="async"
      />
    </picture>
  );
}

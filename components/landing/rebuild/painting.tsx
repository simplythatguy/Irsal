/**
 * Public-domain landscape paintings behind the product windows. Fingerprints
 * follow the widths below; provenance is recorded in docs/LANDING-PAGE.md.
 */
const widths = [800, 1400, 2000];
const paintings = {
  seine: ['079404472af4', 'c542f1ad8447', '6f2b957dfdc9'],
  arques: ['936a1bf80a77', '80ce8b8e40a0', 'd3a3c5d85c2b'],
  trouville: ['d4dc4bc528a4', '26ef51e947b6', 'e7f4e492af84'],
  plenty: ['b69e09ff2867', '539d62b8e687', '4ed2de756d7f'],
  wheat: ['f8db3b22b5e0', '68fa79670067', 'b0d47279ae4b'],
  winter: ['c9f2940de826', 'df5ab59eac78', 'a49916b358b5'],
} as const;

export type PaintingName = keyof typeof paintings;

export function Painting({
  name,
  className,
  sizes = '(max-width: 700px) 100vw, 840px',
  eager = false,
}: {
  name: PaintingName;
  className?: string;
  sizes?: string;
  eager?: boolean;
}) {
  return (
    <picture className={className}>
      <source
        type="image/avif"
        sizes={sizes}
        srcSet={paintings[name]
          .map(
            (hash, index) =>
              `/landing/optimized/painting-${name}-${widths[index]}-${hash}.avif ${widths[index]}w`,
          )
          .join(', ')}
      />
      {/* oxlint-disable-next-line next/no-img-element */}
      <img
        src={`/landing/paintings/painting-${name}.webp`}
        alt=""
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={eager ? 'high' : 'low'}
        decoding="async"
        draggable={false}
      />
    </picture>
  );
}

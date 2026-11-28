import jpeg from 'jpeg-js';
import type { GeminiImage } from './gemini';

export type ArtworkAlignment = {
  status: 'aligned' | 'shifted' | 'inconclusive';
  xPercent?: number;
  yPercent?: number;
  originalCorrelation?: number;
  bestCorrelation?: number;
  reason?: string;
};
type EdgeMap = { width: number; height: number; edges: Float32Array };

function imageEdges(image: GeminiImage): EdgeMap {
  if (image.mimeType !== 'image/jpeg')
    throw Error('JPEG geometry check unavailable');
  const pixels = jpeg.decode(
    Uint8Array.from(atob(image.data), (c) => c.charCodeAt(0)),
    {
      useTArray: true,
      formatAsRGBA: false,
      tolerantDecoding: false,
      maxResolutionInMP: 9,
      maxMemoryUsageInMB: 64,
    },
  );
  const scale = Math.min(192 / pixels.width, 240 / pixels.height, 1);
  const width = Math.round(pixels.width * scale);
  const height = Math.round(pixels.height * scale);
  const gray = new Float32Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let total = 0;
      for (const dy of [0.25, 0.75])
        for (const dx of [0.25, 0.75]) {
          const sx = Math.min(
            pixels.width - 1,
            Math.floor(((x + dx) * pixels.width) / width),
          );
          const sy = Math.min(
            pixels.height - 1,
            Math.floor(((y + dy) * pixels.height) / height),
          );
          const p = (sy * pixels.width + sx) * 3;
          total +=
            pixels.data[p] * 0.299 +
            pixels.data[p + 1] * 0.587 +
            pixels.data[p + 2] * 0.114;
        }
      gray[y * width + x] = total / 4;
    }
  const edges = new Float32Array(width * height);
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      const p = y * width + x;
      edges[p] =
        Math.abs(gray[p + 1] - gray[p - 1]) +
        Math.abs(gray[p + width] - gray[p - width]);
    }
  return { width, height, edges };
}

/** Detect strong global translation evidence; this does not certify local fidelity. */
export function compareArtworkEdges(
  source: EdgeMap,
  target: EdgeMap,
): ArtworkAlignment {
  const { width, height } = source;
  if (
    width !== target.width ||
    height !== target.height ||
    width < 48 ||
    height < 48
  )
    return {
      status: 'inconclusive',
      reason: 'Different aspect ratios or insufficient pixels',
    };
  const maxX = Math.ceil(width * 0.04),
    maxY = Math.ceil(height * 0.04);
  function correlation(dx: number, dy: number) {
    let n = 0,
      a = 0,
      b = 0,
      aa = 0,
      bb = 0,
      ab = 0;
    for (let y = maxY + 2; y < height - maxY - 2; y += 2)
      for (let x = maxX + 2; x < width - maxX - 2; x += 2) {
        const s = source.edges[y * width + x];
        const t = target.edges[(y + dy) * width + x + dx];
        n++;
        a += s;
        b += t;
        aa += s * s;
        bb += t * t;
        ab += s * t;
      }
    const denominator = Math.sqrt((n * aa - a * a) * (n * bb - b * b));
    return denominator > 1e-6 ? (n * ab - a * b) / denominator : 0;
  }
  const originalCorrelation = correlation(0, 0);
  let bestCorrelation = originalCorrelation,
    bestX = 0,
    bestY = 0;
  for (let dy = -maxY; dy <= maxY; dy++)
    for (let dx = -maxX; dx <= maxX; dx++) {
      const score = correlation(dx, dy);
      if (score > bestCorrelation) {
        bestCorrelation = score;
        bestX = dx;
        bestY = dy;
      }
    }
  const displaced =
    Math.abs(bestX / width) >= 0.0125 || Math.abs(bestY / height) >= 0.0125;
  return {
    // Removed type lowers whole-image correlation; require both substantial
    // matching structure and a large improvement over the original placement.
    status:
      bestCorrelation < 0.4
        ? 'inconclusive'
        : displaced && bestCorrelation - originalCorrelation >= 0.15
          ? 'shifted'
          : 'aligned',
    xPercent: (100 * bestX) / width,
    yPercent: (100 * bestY) / height,
    originalCorrelation,
    bestCorrelation,
  };
}

/** Decode the original once per request; unsupported formats retain visual review. */
export function artworkAlignmentCheck(original: GeminiImage) {
  let source: EdgeMap;
  try {
    source = imageEdges(original);
  } catch {
    return (_candidate: GeminiImage): ArtworkAlignment => ({
      status: 'inconclusive',
      reason:
        'JPEG geometry check unavailable or image exceeds bounded decode limits',
    });
  }
  return (candidate: GeminiImage): ArtworkAlignment => {
    try {
      return compareArtworkEdges(source, imageEdges(candidate));
    } catch {
      return {
        status: 'inconclusive',
        reason:
          'JPEG geometry check unavailable or image exceeds bounded decode limits',
      };
    }
  };
}

export function alignmentCorrection(alignment: ArtworkAlignment) {
  return `Restore the original artwork placement and crop. Pixel matching found the image shifted ${alignment.xPercent?.toFixed(1)}% horizontally and ${alignment.yPercent?.toFixed(1)}% vertically. Match original subject positions, edge crops and panel boundaries; do not recenter or translate the scene.`;
}

/** Strong measured drift is a rejection even when the model approves. */
export function withArtworkAlignment<
  R extends { preservesArtwork: boolean; evidence: string; correction: string },
>(review: R, alignment: ArtworkAlignment) {
  if (alignment.status !== 'shifted') return { ...review, alignment };
  const correction = alignmentCorrection(alignment);
  return {
    ...review,
    alignment,
    preservesArtwork: false,
    evidence: `${review.evidence} ${correction}`,
    correction: `${review.correction} ${correction}`.trim(),
  };
}

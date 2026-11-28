import test from 'node:test';
import assert from 'node:assert/strict';
import jpeg from 'jpeg-js';
import {
  compareArtworkEdges,
  artworkAlignmentCheck,
  withArtworkAlignment,
} from '../lib/artwork-alignment.ts';
import { cleanupAccepted } from '../lib/artwork-cleanup.ts';

function pattern(width = 128, height = 160) {
  let seed = 937;
  const edges = Float32Array.from({ length: width * height }, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed >>> 24;
  });
  return { width, height, edges };
}
function shifted(source, dx, dy) {
  const { width, height } = source,
    edges = new Float32Array(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      if (x + dx >= 0 && x + dx < width && y + dy >= 0 && y + dy < height)
        edges[(y + dy) * width + x + dx] = source.edges[y * width + x];
    }
  return { width, height, edges };
}
function pixels(source) {
  const data = new Uint8Array(source.width * source.height * 4);
  source.edges.forEach((value, index) => {
    data.set([value, value, value, 255], index * 4);
  });
  return {
    mimeType: 'image/jpeg',
    data: Buffer.from(
      jpeg.encode({ width: source.width, height: source.height, data }, 95)
        .data,
    ).toString('base64'),
  };
}

test('strong translation is detected on both axes while unchanged geometry remains aligned', () => {
  const original = pattern();
  assert.equal(compareArtworkEdges(original, original).status, 'aligned');
  for (const [dx, dy] of [
    [3, -4],
    [-3, 4],
    [0, -4],
  ]) {
    const result = compareArtworkEdges(original, shifted(original, dx, dy));
    assert.equal(result.status, 'shifted');
    assert.equal(result.xPercent, (dx / original.width) * 100);
    assert.equal(result.yPercent, (dy / original.height) * 100);
  }
});

test('bounded JPEG path detects displacement in decoded pixels', () => {
  const original = pattern();
  const check = artworkAlignmentCheck(pixels(original));
  assert.equal(check(pixels(original)).status, 'aligned');
  assert.equal(check(pixels(shifted(original, 0, -4))).status, 'shifted');
});

test('low-information, incompatible and unsupported images remain explicitly inconclusive', () => {
  const original = pattern();
  const blank = { ...original, edges: new Float32Array(original.edges.length) };
  assert.equal(compareArtworkEdges(blank, blank).status, 'inconclusive');
  assert.equal(
    compareArtworkEdges(original, pattern(100, 100)).status,
    'inconclusive',
  );
  assert.equal(
    artworkAlignmentCheck({ mimeType: 'image/png', data: '' })(pixels(original))
      .status,
    'inconclusive',
  );
  assert.equal(
    artworkAlignmentCheck(pixels(original))({
      mimeType: 'image/jpeg',
      data: 'broken',
    }).status,
    'inconclusive',
  );
});

test('measured drift vetoes a model approval; an inconclusive check never overrides a model rejection', () => {
  const approval = {
    preservesArtwork: true,
    containsLettering: false,
    containsFunctionalMarks: false,
    evidence: 'Looks preserved.',
    correction: '',
  };
  const forced = withArtworkAlignment(approval, {
    status: 'shifted',
    xPercent: 0,
    yPercent: -2.5,
  });
  assert.equal(cleanupAccepted(forced), false);
  assert.match(forced.correction, /original artwork placement/);
  assert.equal(approval.preservesArtwork, true);
  for (const status of ['aligned', 'inconclusive']) {
    const rejected = withArtworkAlignment(
      { ...approval, containsLettering: true },
      { status },
    );
    assert.equal(cleanupAccepted(rejected), false);
  }
});

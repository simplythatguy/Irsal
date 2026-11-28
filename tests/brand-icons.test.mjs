import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import sharp from 'sharp';

// Irsal's mark is blue #5266EB (owner, 31 October). Every icon a browser or home screen shows
// must be blue, including each frame inside favicon.ico, which a recolour of the PNGs can miss.
const publicDir = new URL('../public/', import.meta.url);
const icons = readdirSync(publicDir).filter((name) =>
  /^(favicon.*|apple-touch-icon.*|irsal-icon.*|irsal-mark.*)\.(png|ico|svg)$/.test(name),
);
const OLD_ORANGE_TEXT = /#(ff4500|d93800|c43200|b83200|ff956f|ff8f66|d9280b)\b|rgb\(\s*255[ ,]+69[ ,]+0\b/i;

/** The old orange family: strong red, middling green, little blue. Blue on white never lands here. */
function orangePixels({ data, info }) {
  let count = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    const [r, g, b, a = 255] = data.subarray(i, i + info.channels);
    if (a > 128 && r >= 200 && g >= 30 && g <= 150 && b <= 80) count++;
  }
  return count;
}

/** Each image inside an .ico, as PNG bytes (Irsal's .ico stores PNG frames). */
function icoFrames(bytes) {
  const count = bytes.readUInt16LE(4);
  return Array.from({ length: count }, (_, index) => {
    const entry = 6 + 16 * index;
    const size = bytes.readUInt32LE(entry + 8);
    const offset = bytes.readUInt32LE(entry + 12);
    return bytes.subarray(offset, offset + size);
  });
}

test('the public icons are found', () => {
  for (const name of ['favicon.ico', 'favicon.svg', 'apple-touch-icon.png', 'irsal-icon.png'])
    assert.ok(icons.includes(name), name);
});

for (const name of icons)
  test(`${name} carries no old orange`, async () => {
    const bytes = readFileSync(new URL(name, publicDir));
    if (name.endsWith('.svg')) {
      assert.doesNotMatch(bytes.toString('utf8'), OLD_ORANGE_TEXT);
      return;
    }
    const frames = name.endsWith('.ico') ? icoFrames(bytes) : [bytes];
    assert.ok(frames.length > 0);
    for (const [index, frame] of frames.entries()) {
      assert.deepEqual([...frame.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47], `${name} frame ${index} is a PNG`);
      const pixels = await sharp(frame).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      assert.equal(orangePixels(pixels), 0, `${name} frame ${index} (${pixels.info.width}px) has orange pixels`);
    }
  });

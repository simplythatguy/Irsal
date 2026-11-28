import test from 'node:test';
import assert from 'node:assert/strict';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs/browser.js';
import { generateRunwareImage } from '../lib/runware-image.ts';
import { RUNWARE_SUNBURST_MODEL } from '../lib/image-provider.ts';
import { handleRunware } from '../lib/dev-offline/runware.ts';

const local = (url, init) =>
  handleRunware(new Request(url, init), { delayMs: 0 });
const config = (size, references) => ({
  apiKey: 'local-preview',
  model: RUNWARE_SUNBURST_MODEL,
  size,
  references,
});
const decode = (result) =>
  jpeg.decode(Buffer.from(result.data, 'base64'), { useTArray: true });
const pixel = (image, x, y) => {
  const offset = (Math.floor(y) * image.width + Math.floor(x)) * 4;
  return [...image.data.subarray(offset, offset + 3)];
};
const distance = (a, b) =>
  Math.max(...a.map((value, i) => Math.abs(value - b[i])));

test('a new poster prompt returns a full-size JPEG with its headline lettered', async () => {
  const prompt = `Design a poster.\nFINAL LETTERING CONTRACT\nThe complete selected wording to print is this JSON list:\n${JSON.stringify(['Hack Night', 'Friday 7 PM'])}\nRender every entry.`;
  const result = await generateRunwareImage(prompt, config('1824x2288'), local);
  assert.equal(result.mimeType, 'image/jpeg');
  const image = decode(result);
  assert.equal(image.width, 1824);
  assert.equal(image.height, 2288);
  const background = pixel(image, 4, 4);
  let lettered = 0;
  for (let y = 0; y < image.height * 0.6; y += 8)
    for (let x = 0; x < image.width; x += 8)
      if (distance(pixel(image, x, y), background) > 80) lettered++;
  assert.ok(lettered > 500, 'headline pixels stand out from the field');
});

test('a size adaptation fits the PNG reference into the requested size', async () => {
  const width = 400;
  const height = 500;
  const pixels = new Uint8Array(width * height * 4);
  for (let offset = 0; offset < pixels.length; offset += 4)
    pixels.set([20, 40, 160, 255], offset);
  for (let y = 200; y < 300; y++)
    for (let x = 100; x < 300; x++)
      pixels.set([255, 200, 40, 255], (y * width + x) * 4);
  const png = Buffer.from(PNG.sync.write({ width, height, data: pixels }));
  const result = await generateRunwareImage(
    'Adapt the FIRST reference, the complete approved poster, to 5:4 proportions.',
    config('1280x1024', [
      { mimeType: 'image/png', data: png.toString('base64') },
    ]),
    local,
  );
  const image = decode(result);
  assert.equal(image.width, 1280);
  assert.equal(image.height, 1024);
  const background = pixel(image, 4, 4);
  assert.ok(distance(background, [20, 40, 160]) < 12, 'unchanged colors');
  assert.ok(distance(pixel(image, 640, 512), [255, 200, 40]) < 12);
  assert.ok(distance(pixel(image, 640, 512), background) > 80);
});

test('an edit recolors its source and malformed requests get a Runware error', async () => {
  const source = await generateRunwareImage(
    'Edit the border',
    config('1024x1024', [
      {
        mimeType: 'image/jpeg',
        data: Buffer.from(
          jpeg.encode({
            width: 256,
            height: 256,
            data: new Uint8Array(256 * 256 * 4).map((_, i) =>
              i % 4 === 0 ? 200 : i % 4 === 3 ? 255 : 30,
            ),
          }).data,
        ).toString('base64'),
      },
    ]),
    local,
  );
  assert.ok(distance(pixel(decode(source), 512, 512), [200, 30, 30]) > 60);

  const rejected = await handleRunware(
    new Request('https://api.runware.ai/v1', { method: 'POST', body: '{' }),
    { delayMs: 0 },
  );
  assert.equal(rejected.status, 400);
  assert.ok((await rejected.json()).errors[0].code);
});

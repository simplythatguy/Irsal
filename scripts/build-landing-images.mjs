import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';

// Only public marketing exports are resized. Private posters and downloads
// retain their originals. Fingerprinted outputs can be cached indefinitely.
const directory = new URL('../public/landing/', import.meta.url);
const output = new URL('optimized/', directory);
await mkdir(output, { recursive: true });
const files = (await readdir(directory))
  .filter((file) => file.endsWith('.webp') && !file.endsWith('-640.webp'))
  .sort();
// Only the fingerprints are stored, in width order; CreativeImage rebuilds each
// URL from the name, which keeps the browser bundle small.
const widths = [320, 640, 1080];
const images = {};
for (const file of files) {
  const name = file.slice(0, -5);
  const original = await readFile(new URL(file, directory));
  images[name] = [];
  for (const width of widths) {
    const bytes = await sharp(original)
      .resize({ width, withoutEnlargement: true })
      .avif({ quality: 60, effort: 5, chromaSubsampling: '4:4:4' })
      .toBuffer();
    const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
    const filename = `${name}-${width}-${hash}.avif`;
    await writeFile(new URL(filename, output), bytes);
    images[name].push(hash);
  }
}
await writeFile(
  new URL('../components/landing/artwork-assets.json', import.meta.url),
  JSON.stringify(images) + '\n',
);
console.log(`Prepared ${files.length * 3} responsive marketing images.`);

#!/usr/bin/env node
// Renders public/og.jpg, the link preview shown when irsal.ai is shared.
// Usage: node scripts/build-share-image.mjs
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import sharp from 'sharp';

const root = fileURLToPath(new URL('..', import.meta.url));
const WIDTH = 1200;
const HEIGHT = 630;
const SCALE = 2;

const dataUri = async (path, type) =>
  `data:${type};base64,${(await readFile(root + path)).toString('base64')}`;

// A wall of posters in five unseen columns. Each column starts at its own
// height and keeps one gap between its posters, so no rows form; the three
// middle columns leave the slot behind the wordmark empty. At least one
// poster in each outer column sits whole, and a poster cut at the top keeps
// its title low.
const W = 216;
const H = (W * 4) / 3;
const GAP = 36;
const columns = [
  { x: -12, y: -200, posters: ['esports', 'f1-watch-night', 'charity-run'] },
  { x: 240, y: -130, posters: ['basketball', null, 'welcome-back'] },
  { x: 492, y: -170, posters: ['gala', null, 'game-night'] },
  { x: 744, y: -110, posters: ['hackathon-sunday', null, 'speaker-series'] },
  { x: 996, y: -10, posters: ['club-fair', 'roller'] },
];
const slots = await Promise.all(
  columns.flatMap((column) =>
    column.posters.flatMap((id, i) =>
      id
        ? [
            dataUri(`public/landing/${id}-640.webp`, 'image/webp').then(
              (src) => ({ x: column.x, y: column.y + i * (H + GAP), src }),
            ),
          ]
        : [],
    ),
  ),
);
const mark = await dataUri('public/landing/irsal-mark.png', 'image/png');
const inter = await dataUri(
  'node_modules/@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2',
  'font/woff2',
);

const html = `<!doctype html>
<meta charset="utf-8">
<style>
  @font-face { font-family: Inter; src: url(${inter}) format('woff2'); font-weight: 100 900; }
  * { margin: 0; box-sizing: border-box; }
  body {
    width: ${WIDTH}px; height: ${HEIGHT}px; overflow: hidden; position: relative;
    background: #F7F7F4; color: #1A1915;
    font-family: Inter, sans-serif; -webkit-font-smoothing: antialiased;
  }
  .poster {
    position: absolute; width: ${W}px; height: ${H}px; object-fit: cover;
    border-radius: 6px; box-shadow: 0 0 0 1px rgb(26 25 21 / 0.08), 0 10px 28px -12px rgb(26 25 21 / 0.28);
  }
  .centre {
    position: absolute; left: 0; right: 0; top: 0; bottom: 0;
    display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 22px;
    text-align: center;
  }
  .brand { display: flex; align-items: center; gap: 18px; }
  .brand img { width: 84px; height: auto; }
  .brand span { font-size: 84px; font-weight: 650; letter-spacing: -0.045em; line-height: 1; }
  .brand b { color: #5266EB; font-weight: inherit; }
  p {
    font-size: 30px; line-height: 1.3; letter-spacing: -0.015em; color: #4A4943;
    font-variation-settings: 'opsz' 30; white-space: nowrap;
  }
</style>
${slots
  .map(
    (s) =>
      `<img class="poster" src="${s.src}" style="left:${s.x}px;top:${s.y}px" alt="">`,
  )
  .join('')}
<div class="centre">
  <div class="brand"><img src="${mark}" alt=""><span>irsal<b>.</b></span></div>
  <p>Describe your event. Irsal does the rest.</p>
</div>`;

const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: WIDTH, height: HEIGHT },
  deviceScaleFactor: SCALE,
});
await page.setContent(html, { waitUntil: 'load' });
await page.evaluate(() => document.fonts.ready);
const shot = await page.screenshot({ type: 'png' });
await browser.close();

const out = root + 'public/og.jpg';
await sharp(shot)
  .resize(WIDTH, HEIGHT, { kernel: 'lanczos3' })
  .jpeg({ quality: 90, mozjpeg: true })
  .toFile(out);
console.log(`wrote ${out}`);

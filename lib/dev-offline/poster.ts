import jpeg from 'jpeg-js';
import { PNG } from 'pngjs/browser.js';

type Rgb = readonly [number, number, number];
type Glyph = { width: number; rows: string[] };

const GLYPH_ROWS = 8;
const CAP_ROWS = 7;
const LINE_ROWS = 10;
const WORD_SPACE = 3;

// Each block is a header of characters followed by eight rows: seven for the
// capital height and one for descenders. Glyphs are five columns wide with one
// space between them; empty columns are trimmed for proportional spacing.
const FONT_BLOCKS = [
  [
    'A     B     C     D     E     F     G     H     I',
    '.###. ####. .###. ####. ##### ##### .###. #...# .###.',
    '#...# #...# #...# #...# #.... #.... #...# #...# ..#..',
    '#...# #...# #.... #...# #.... #.... #.... #...# ..#..',
    '##### ####. #.... #...# ####. ####. #.### ##### ..#..',
    '#...# #...# #.... #...# #.... #.... #...# #...# ..#..',
    '#...# #...# #...# #...# #.... #.... #...# #...# ..#..',
    '#...# ####. .###. ####. ##### #.... .#### #...# .###.',
    '..... ..... ..... ..... ..... ..... ..... ..... .....',
  ],
  [
    'J     K     L     M     N     O     P     Q     R',
    '..### #...# #.... #...# #...# .###. ####. .###. ####.',
    '...#. #..#. #.... ##.## #...# #...# #...# #...# #...#',
    '...#. #.#.. #.... #.#.# ##..# #...# #...# #...# #...#',
    '...#. ##... #.... #.#.# #.#.# #...# ####. #...# ####.',
    '...#. #.#.. #.... #...# #..## #...# #.... #.#.# #.#..',
    '#..#. #..#. #.... #...# #...# #...# #.... #..#. #..#.',
    '.##.. #...# ##### #...# #...# .###. #.... .##.# #...#',
    '..... ..... ..... ..... ..... ..... ..... ..... .....',
  ],
  [
    'S     T     U     V     W     X     Y     Z',
    '.#### ##### #...# #...# #...# #...# #...# #####',
    '#.... ..#.. #...# #...# #...# #...# #...# ....#',
    '#.... ..#.. #...# #...# #...# .#.#. .#.#. ...#.',
    '.###. ..#.. #...# #...# #.#.# ..#.. ..#.. ..#..',
    '....# ..#.. #...# #...# #.#.# .#.#. ..#.. .#...',
    '....# ..#.. #...# .#.#. #.#.# #...# ..#.. #....',
    '####. ..#.. .###. ..#.. .#.#. #...# ..#.. #####',
    '..... ..... ..... ..... ..... ..... ..... .....',
  ],
  [
    '0     1     2     3     4     5     6     7     8     9',
    '.###. ..#.. .###. ##### ...#. ##### ..##. ##### .###. .###.',
    '#...# .##.. #...# ...#. ..##. #.... .#... ....# #...# #...#',
    '#..## ..#.. ....# ..#.. .#.#. ####. #.... ...#. #...# #...#',
    '#.#.# ..#.. ...#. ...#. #..#. ....# ####. ..#.. .###. .####',
    '##..# ..#.. ..#.. ....# ##### ....# #...# .#... #...# ....#',
    '#...# ..#.. .#... #...# ...#. #...# #...# .#... #...# ...#.',
    '.###. .###. ##### .###. ...#. .###. .###. .#... .###. .##..',
    '..... ..... ..... ..... ..... ..... ..... ..... ..... .....',
  ],
  [
    ".     ,     :     ;     -     '     &     !     ?     /",
    '..... ..... ..... ..... ..... .##.. .##.. .##.. .###. ....#',
    '..... ..... .##.. .##.. ..... .##.. #..#. .##.. #...# ....#',
    '..... ..... .##.. .##.. ..... ##... #.#.. .##.. ....# ...#.',
    '..... ..... ..... ..... ####. ..... .#... .##.. ...#. ..#..',
    '..... ..... ..... ..... ..... ..... #.#.# .##.. ..#.. .#...',
    '.##.. .##.. .##.. .##.. ..... ..... #..#. ..... ..... #....',
    '.##.. .##.. .##.. .##.. ..... ..... .##.# .##.. ..#.. #....',
    '..... ##... ..... ##... ..... ..... ..... ..... ..... .....',
  ],
  [
    '@     #     +     (     )     "     $     %',
    '.###. .#.#. ..... ...#. .#... #.#.. ..#.. ##..#',
    '#...# .#.#. ..#.. ..#.. ..#.. #.#.. .#### ##..#',
    '#.### ##### ..#.. .#... ...#. #.#.. #.#.. ...#.',
    '#.#.# .#.#. ##### .#... ...#. ..... .###. ..#..',
    '#.### ##### ..#.. .#... ...#. ..... ..#.# .#...',
    '#.... .#.#. ..#.. ..#.. ..#.. ..... ####. #..##',
    '.#### .#.#. ..... ...#. .#... ..... ..#.. #..##',
    '..... ..... ..... ..... ..... ..... ..... .....',
  ],
];

const FONT = new Map<string, Glyph>(
  FONT_BLOCKS.flatMap(([header, ...rows]) =>
    header.split(/ +/).map((char, index) => {
      const cells = rows.map((row) => row.slice(index * 6, index * 6 + 5));
      const used = [0, 1, 2, 3, 4].filter((column) =>
        cells.some((row) => row[column] === '#'),
      );
      const first = used[0];
      const last = used[used.length - 1];
      return [
        char,
        {
          width: last - first + 1,
          rows: cells.map((row) => row.slice(first, last + 1)),
        },
      ] as const;
    }),
  ),
);

const ALIASES: Record<string, string> = {
  '’': "'",
  '‘': "'",
  '“': '"',
  '”': '"',
  '–': '-',
  '—': '-',
};

const PALETTE: readonly Rgb[] = [
  [27, 42, 74],
  [24, 61, 46],
  [94, 27, 36],
  [58, 32, 74],
  [14, 62, 66],
  [36, 38, 46],
  [112, 46, 18],
  [26, 54, 102],
];
const INK: Rgb = [246, 239, 226];

/** The stand-in commission's concept colours, deep enough for the light lettering, so posters
 * made from different concepts are told apart at a glance. */
const CONCEPT_PALETTE: readonly [RegExp, Rgb][] = [
  [/tomato red/i, [150, 36, 30]],
  [/forest green/i, [22, 84, 52]],
  [/violet/i, [86, 44, 140]],
  [/sunflower yellow/i, [150, 104, 8]],
  [/deep navy/i, [27, 42, 74]],
  [/dark teal/i, [14, 72, 76]],
  [/plum/i, [74, 30, 66]],
  [/burnt orange/i, [140, 58, 16]],
];

/** The background a prompt's concept names, if it names one. */
export function conceptBackground(prompt: string): Rgb | undefined {
  return CONCEPT_PALETTE.find(([name]) => name.test(prompt))?.[1];
}

export function seedNumber(seed: string) {
  let value = 0x811c9dc5;
  for (let index = 0; index < seed.length; index++) {
    value ^= seed.charCodeAt(index);
    value = Math.imul(value, 0x01000193);
  }
  return value >>> 0;
}

function normalize(text: string) {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .split('')
    .map((char) => ALIASES[char] ?? (/\s/.test(char) ? ' ' : char))
    .filter((char) => char === ' ' || FONT.has(char))
    .join('')
    .replace(/ +/g, ' ')
    .trim();
}

function wordUnits(word: string, tracking: number) {
  let units = 0;
  for (const char of word) units += FONT.get(char)!.width + tracking;
  return units - tracking;
}

/** Greedy word wrap in font units; undefined when a single word is too wide. */
function greedyWrap(text: string, maxUnits: number, tracking = 1) {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (wordUnits(word, tracking) > maxUnits) return undefined;
    const joined = line ? `${line} ${word}` : word;
    if (line && lineUnits(joined, tracking) > maxUnits) {
      lines.push(line);
      line = word;
    } else line = joined;
  }
  if (line) lines.push(line);
  return lines;
}

/** Narrows the measure while the line count holds, avoiding one-word orphans. */
function wrap(text: string, maxUnits: number) {
  const lines = greedyWrap(text, maxUnits);
  if (!lines || lines.length < 2) return lines;
  let low = 1;
  let high = maxUnits;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (greedyWrap(text, middle)?.length === lines.length) high = middle;
    else low = middle + 1;
  }
  return greedyWrap(text, high);
}

function lineUnits(line: string, tracking: number) {
  const words = line.split(' ');
  return (
    words.reduce((total, word) => total + wordUnits(word, tracking), 0) +
    (words.length - 1) * (WORD_SPACE + tracking * 2)
  );
}

class Canvas {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
  constructor(width: number, height: number, background: Rgb) {
    this.width = width;
    this.height = height;
    this.data = new Uint8ClampedArray(width * height * 4);
    for (let offset = 0; offset < this.data.length; offset += 4) {
      this.data[offset] = background[0];
      this.data[offset + 1] = background[1];
      this.data[offset + 2] = background[2];
      this.data[offset + 3] = 255;
    }
  }

  rect(x: number, y: number, size: number, color: Rgb) {
    const left = Math.max(0, x);
    const right = Math.min(this.width, x + size);
    const bottom = Math.min(this.height, y + size);
    for (let row = Math.max(0, y); row < bottom; row++)
      for (let column = left; column < right; column++) {
        const offset = (row * this.width + column) * 4;
        this.data[offset] = color[0];
        this.data[offset + 1] = color[1];
        this.data[offset + 2] = color[2];
      }
  }

  /** Draws one line centred on the canvas, with its cap top at `top`. */
  text(line: string, top: number, scale: number, color: Rgb, tracking = 1) {
    let x = Math.round((this.width - lineUnits(line, tracking) * scale) / 2);
    for (const char of line) {
      if (char === ' ') {
        x += (WORD_SPACE + tracking) * scale;
        continue;
      }
      const glyph = FONT.get(char)!;
      for (let row = 0; row < GLYPH_ROWS; row++)
        for (let column = 0; column < glyph.width; column++)
          if (glyph.rows[row][column] === '#')
            this.rect(x + column * scale, top + row * scale, scale, color);
      x += (glyph.width + tracking) * scale;
    }
  }

  jpeg() {
    return new Uint8Array(
      jpeg.encode(
        { width: this.width, height: this.height, data: this.data },
        90,
      ).data,
    );
  }
}

const PARAGRAPH_ROWS = 5;

/** Height of wrapped paragraphs from the first cap top to the last baseline. */
const blockHeight = (groups: string[][], scale: number) =>
  groups.length
    ? (groups.flat().length * LINE_ROWS -
        (LINE_ROWS - CAP_ROWS) +
        (groups.length - 1) * PARAGRAPH_ROWS) *
      scale
    : 0;

/** Largest scale at or below `maxScale` whose wrapped text fits the box. */
function fit(
  texts: string[],
  maxScale: number,
  maxWidth: number,
  maxHeight: number,
) {
  for (let scale = Math.max(1, maxScale); scale >= 1; scale--) {
    const groups = texts.map((text) =>
      wrap(text, Math.floor(maxWidth / scale)),
    );
    if (groups.some((lines) => !lines)) continue;
    if (blockHeight(groups as string[][], scale) <= maxHeight || scale === 1)
      return { scale, groups: groups as string[][] };
  }
  return { scale: 1, groups: texts.map((text) => [text]) };
}

const mix = (from: Rgb, to: Rgb, amount: number): Rgb =>
  from.map((value, index) =>
    Math.round(value + (to[index] - value) * amount),
  ) as unknown as Rgb;

/** A plain local stand-in poster: never presented as generated artwork. */
export function renderPoster(input: {
  lines: string[];
  width: number;
  height: number;
  seed: string;
  background?: Rgb;
}) {
  const { width, height } = input;
  const background = input.background ?? PALETTE[seedNumber(input.seed) % PALETTE.length]!;
  const canvas = new Canvas(width, height, background);
  const short = Math.min(width, height);
  const maxWidth = Math.floor(width * 0.8);

  const markScale = Math.max(2, Math.round(short / 460));
  const markTop = height - Math.round(height * 0.05) - CAP_ROWS * markScale;
  canvas.text(
    'LOCAL PREVIEW',
    markTop,
    markScale,
    mix(background, INK, 0.45),
    2,
  );

  const [headline, ...supporting] = input.lines.map(normalize).filter(Boolean);
  if (!headline) return canvas.jpeg();

  const top = Math.round(height * 0.08);
  const available = markTop - Math.round(height * 0.04) - top;
  const head = fit(
    [headline],
    Math.floor(short / 46),
    maxWidth,
    available * (supporting.length ? 0.6 : 0.9),
  );
  const rest = fit(
    supporting,
    Math.round(head.scale * 0.42),
    maxWidth,
    available * 0.3,
  );
  const gap = supporting.length ? head.scale * 6 : 0;
  const total =
    blockHeight(head.groups, head.scale) +
    gap +
    blockHeight(rest.groups, rest.scale);
  let y = top + Math.max(0, Math.round((available - total) / 2.2));
  for (const line of head.groups[0]) {
    canvas.text(line, y, head.scale, INK);
    y += LINE_ROWS * head.scale;
  }
  y += gap - (LINE_ROWS - CAP_ROWS) * head.scale;
  const supportingInk = mix(background, INK, 0.82);
  for (const group of rest.groups) {
    for (const line of group) {
      canvas.text(line, y, rest.scale, supportingInk);
      y += LINE_ROWS * rest.scale;
    }
    y += PARAGRAPH_ROWS * rest.scale;
  }
  return canvas.jpeg();
}

function decode(source: Uint8Array) {
  if (source[0] === 0x89 && source[1] === 0x50 && source[2] === 0x4e)
    return PNG.sync.read(
      Buffer.from(source.buffer, source.byteOffset, source.byteLength),
    );
  if (source[0] === 0xff && source[1] === 0xd8)
    return jpeg.decode(source, {
      useTArray: true,
      formatAsRGBA: true,
      maxResolutionInMP: 40,
    });
  throw new Error('Only PNG and JPEG sources can be adapted locally.');
}

function hueRotation(degrees: number) {
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return [
    0.213 + cos * 0.787 - sin * 0.213,
    0.715 - cos * 0.715 - sin * 0.715,
    0.072 - cos * 0.072 + sin * 0.928,
    0.213 - cos * 0.213 + sin * 0.143,
    0.715 + cos * 0.285 + sin * 0.14,
    0.072 - cos * 0.072 - sin * 0.283,
    0.213 - cos * 0.213 - sin * 0.787,
    0.715 - cos * 0.715 + sin * 0.715,
    0.072 + cos * 0.928 + sin * 0.072,
  ];
}

/** Fits a source poster into a new size; `recolor` makes local edits visible. */
export function adaptPoster(input: {
  source: Uint8Array;
  width: number;
  height: number;
  seed: string;
  recolor: boolean;
}) {
  const source = decode(input.source);
  const { width, height } = input;
  const corners = [
    0,
    source.width - 1,
    (source.height - 1) * source.width,
    source.height * source.width - 1,
  ];
  const background = [0, 1, 2].map((channel) =>
    Math.round(
      corners.reduce(
        (sum, pixel) => sum + source.data[pixel * 4 + channel],
        0,
      ) / 4,
    ),
  ) as unknown as Rgb;
  const canvas = new Canvas(width, height, background);
  const scale = Math.min(width / source.width, height / source.height);
  const fittedWidth = Math.round(source.width * scale);
  const fittedHeight = Math.round(source.height * scale);
  const left = Math.floor((width - fittedWidth) / 2);
  const top = Math.floor((height - fittedHeight) / 2);
  const pixels = source.data;
  const out = canvas.data;
  for (let y = 0; y < fittedHeight; y++) {
    const sy = Math.min(
      source.height - 1,
      Math.max(0, (y + 0.5) / scale - 0.5),
    );
    const y0 = Math.floor(sy);
    const y1 = Math.min(source.height - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < fittedWidth; x++) {
      const sx = Math.min(
        source.width - 1,
        Math.max(0, (x + 0.5) / scale - 0.5),
      );
      const x0 = Math.floor(sx);
      const x1 = Math.min(source.width - 1, x0 + 1);
      const fx = sx - x0;
      const a = (y0 * source.width + x0) * 4;
      const b = (y0 * source.width + x1) * 4;
      const c = (y1 * source.width + x0) * 4;
      const d = (y1 * source.width + x1) * 4;
      const sample = (channel: number) =>
        (pixels[a + channel] * (1 - fx) + pixels[b + channel] * fx) * (1 - fy) +
        (pixels[c + channel] * (1 - fx) + pixels[d + channel] * fx) * fy;
      const alpha = sample(3) / 255;
      const offset = ((y + top) * width + x + left) * 4;
      for (let channel = 0; channel < 3; channel++)
        out[offset + channel] = Math.round(
          sample(channel) * alpha + background[channel] * (1 - alpha),
        );
    }
  }
  if (input.recolor) {
    const m = hueRotation(90 + (seedNumber(input.seed) % 181));
    for (let offset = 0; offset < out.length; offset += 4) {
      const r = out[offset];
      const g = out[offset + 1];
      const b = out[offset + 2];
      out[offset] = m[0] * r + m[1] * g + m[2] * b;
      out[offset + 1] = m[3] * r + m[4] * g + m[5] * b;
      out[offset + 2] = m[6] * r + m[7] * g + m[8] * b;
    }
  }
  return canvas.jpeg();
}

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// docs/DESIGN-SYSTEM.md, "No AI clichés": no sparkle, star or magic-wand glyphs, and no blue or
// violet gradients or glows. The poster glow blurs the poster's own pixels, so it carries no hue.
const root = fileURLToPath(new URL('..', import.meta.url));
const scanned = ['app', 'components', 'hooks', 'lib'];

function files(dir, extensions) {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return files(path, extensions);
    return extensions.some((extension) => entry.name.endsWith(extension)) ? [path] : [];
  });
}
const sources = (extensions) => scanned.flatMap((dir) => files(dir, extensions)).map((path) => [relative(root, join(root, path)), readFileSync(join(root, path), 'utf8')]);

const BANNED_ICON = /^(?:Sparkles?|WandSparkles|Wand2?|MagicWand|Stars?|BadgeSparkles)(?:Icon)?$/;

test('no sparkle, star or magic-wand icon is imported', () => {
  const found = [];
  for (const [path, text] of sources(['.ts', '.tsx'])) {
    for (const match of text.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"](?:lucide-react|@tabler\/icons-react|@radix-ui\/react-icons|react-icons[^'"]*)['"]/g))
      for (const name of match[1].split(',').map((part) => part.trim().split(/\s+as\s+/)[0]))
        if (BANNED_ICON.test(name)) found.push(`${path}: ${name}`);
  }
  assert.deepEqual(found, []);
});

/** Each `*-gradient(…)` call with its balanced arguments. */
function gradients(text) {
  const calls = [];
  for (const match of text.matchAll(/(?:repeating-)?(?:linear|radial|conic)-gradient\(/g)) {
    let depth = 0;
    for (let index = match.index + match[0].length - 1; index < text.length; index++) {
      if (text[index] === '(') depth++;
      else if (text[index] === ')' && --depth === 0) {
        calls.push(text.slice(match.index, index + 1));
        break;
      }
    }
  }
  return calls;
}

const BRAND_TOKEN = /var\(--(?:studio-brand|brand|ds-brand|ui-accent)[\w-]*/;

function hue(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  if (max - min < 0.1) return null;
  const saturation = (max - min) / (1 - Math.abs(2 * lightness - 1));
  if (saturation < 0.25) return null;
  const degrees =
    max === r ? ((g - b) / (max - min)) % 6 : max === g ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4;
  return (degrees * 60 + 360) % 360;
}

/** Whether a CSS value names Irsal's blue or any blue or violet colour. */
function bluish(value) {
  if (BRAND_TOKEN.test(value)) return true;
  for (const [, hex] of value.matchAll(/#([0-9a-f]{3,8})\b/gi)) {
    const full = hex.length <= 4 ? hex.slice(0, 3).replace(/./g, (digit) => digit + digit) : hex.slice(0, 6);
    const [r, g, b] = [0, 2, 4].map((offset) => parseInt(full.slice(offset, offset + 2), 16) / 255);
    const h = hue(r, g, b);
    if (h !== null && h >= 200 && h <= 300) return true;
  }
  for (const [, r, g, b] of value.matchAll(/rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/g)) {
    const h = hue(r / 255, g / 255, b / 255);
    if (h !== null && h >= 200 && h <= 300) return true;
  }
  return false;
}

test('no gradient is blue or violet', () => {
  const found = [];
  for (const [path, text] of sources(['.css', '.tsx']))
    for (const call of gradients(text)) if (bluish(call)) found.push(`${path}: ${call.replace(/\s+/g, ' ').slice(0, 120)}`);
  assert.deepEqual(found, []);
});

test('no blue or violet glow', () => {
  const found = [];
  for (const [path, text] of sources(['.css'])) {
    for (const [declaration, value] of text.matchAll(/(?:box-shadow|text-shadow|filter)\s*:\s*([^;{}]+);/g)) {
      const shadows = value.split(/,(?![^(]*\))/);
      for (const shadow of shadows) {
        if (!bluish(shadow)) continue;
        const lengths = [...shadow.replace(/var\([^)]*\)|rgba?\([^)]*\)|#[0-9a-f]+/gi, '').matchAll(/(-?\d*\.?\d+)(px|rem|em)?/g)].map((match) => Number(match[1]));
        if (lengths[2] > 0) found.push(`${path}: ${declaration.replace(/\s+/g, ' ').slice(0, 120)}`);
      }
    }
  }
  assert.deepEqual(found, []);
});

test('the guard recognises what it bans', () => {
  assert.ok(BANNED_ICON.test('WandSparkles') && BANNED_ICON.test('Sparkles') && BANNED_ICON.test('Stars') && !BANNED_ICON.test('Star' + 't'));
  assert.ok(bluish('radial-gradient(#8fa0ff, var(--studio-brand) 55%)'));
  assert.ok(bluish('linear-gradient(#7c3aed, #a855f7)'));
  assert.ok(!bluish('linear-gradient(to bottom, transparent, var(--ds-surface))'));
  assert.ok(!bluish('linear-gradient(90deg, #212121 50%, #fff 50%)'));
});

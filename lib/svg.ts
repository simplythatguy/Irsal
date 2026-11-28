import {
  FONT_FAMILIES,
  textLayout,
  type Layer,
  type TextMeasurer,
} from './document.ts';
import { isRtlText, fontStyle, fontWeight, textTracking } from './fonts.ts';
import { imagePlacement } from './image-placement.ts';

export const escapeXml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

export function layerSvg(
  l: Layer,
  w: number,
  h: number,
  prefix: string,
  measure?: TextMeasurer,
  imageHref = l.src,
  imageSize?: { width: number; height: number },
) {
  const x = l.x * w,
    y = l.y * h,
    width = l.width * w,
    height = l.height * h;
  const id = prefix.replace(/[^a-zA-Z0-9_-]/g, '_');
  let defs = '',
    fill = escapeXml(l.color);
  if (l.gradient) {
    const a = (l.gradient.angle * Math.PI) / 180;
    defs = `<defs><linearGradient id="${id}-gradient" x1="${50 - Math.cos(a) * 50}%" y1="${50 - Math.sin(a) * 50}%" x2="${50 + Math.cos(a) * 50}%" y2="${50 + Math.sin(a) * 50}%"><stop stop-color="${escapeXml(l.gradient.from)}"/><stop offset="1" stop-color="${escapeXml(l.gradient.to)}"/></linearGradient></defs>`;
    fill = `url(#${id}-gradient)`;
  }
  if (l.fillMode === 'none' && ['path', 'rect', 'ellipse'].includes(l.type))
    fill = 'none';
  const stroke = l.stroke
    ? ` stroke="${escapeXml(l.stroke)}" stroke-width="${(l.strokeWidth ?? 0.002) * w}"`
    : '';
  const radius = (l.radius ?? 0) * w;
  let node = '';
  if (l.type === 'rect')
    node = `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}" fill="${fill}"${stroke}/>`;
  if (l.type === 'ellipse')
    node = `<ellipse cx="${x + width / 2}" cy="${y + height / 2}" rx="${width / 2}" ry="${height / 2}" fill="${fill}"${stroke}/>`;
  if (l.type === 'path')
    node = `<svg x="${x}" y="${y}" width="${width}" height="${height}" viewBox="0 0 1000 1000" preserveAspectRatio="none" overflow="visible"><path d="${escapeXml(l.path ?? '')}" fill="${fill}"${l.stroke ? ` stroke="${escapeXml(l.stroke)}" stroke-width="${(l.strokeWidth ?? 0.002) * 1000}" stroke-linecap="${l.strokeLinecap ?? 'butt'}" stroke-linejoin="${l.strokeLinecap === 'round' ? 'round' : 'miter'}"` : ''}/></svg>`;
  if (l.type === 'image' || l.type === 'qr') {
    const align = (position: number) =>
      position < 33 ? 'Min' : position > 66 ? 'Max' : 'Mid';
    const placement = imagePlacement(
      l,
      { width: w, height: h },
      imageSize ?? { width, height },
    );
    const { width: iw, height: ih, x: ix, y: iy } = placement;
    node = `<defs><clipPath id="${id}-clip"><rect x="${x}" y="${y}" width="${width}" height="${height}" rx="${radius}"/></clipPath></defs><g clip-path="url(#${id}-clip)"><image href="${escapeXml(imageHref ?? '')}" x="${ix}" y="${iy}" width="${iw}" height="${ih}" preserveAspectRatio="${imageSize ? 'none' : l.fit === 'contain' ? 'xMidYMid meet' : `x${align(l.focalX ?? 50)}Y${align(l.focalY ?? 50)} slice`}"/></g>`;
  }
  if (l.type === 'text') {
    const fitted = textLayout(l, w, h, measure);
    const fs = fitted.fontSize * w;
    const tx =
      x + (l.align === 'center' ? width / 2 : l.align === 'right' ? width : 0);
    // Physical alignment stays consistent for both LTR and RTL SVG text.
    const anchor =
      l.align === 'center'
        ? 'middle'
        : (l.align === 'right') !== isRtlText(l.text)
          ? 'end'
          : 'start';
    node = `<text fill="${fill}" font-family="${escapeXml(FONT_FAMILIES[l.font ?? 'modern'])}" font-size="${fs}" font-weight="${fontWeight(l.font ?? 'modern', l.weight ?? 400)}" font-style="${fontStyle(l.font ?? 'modern', l.italic)}" letter-spacing="${textTracking(l.text, l.tracking)}" text-anchor="${anchor}"${isRtlText(l.text) ? ' direction="rtl"' : ''}>${fitted.lines.map((line, i) => `<tspan x="${tx}" y="${y + fitted.ascent + i * fs * (l.lineHeight ?? 1.1)}">${escapeXml(line)}</tspan>`).join('')}</text>`;
  }
  return `${defs}<g${l.rotation ? ` transform="rotate(${l.rotation} ${x + width / 2} ${y + height / 2})"` : ''}>${node}</g>`;
}

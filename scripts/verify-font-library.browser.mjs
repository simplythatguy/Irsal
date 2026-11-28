import {
  FONT_IDS,
  FONT_CATALOG,
  FONT_FAMILIES,
  fontWeight,
} from '../lib/fonts.ts';
import { exportSvg, exportPng } from '../lib/export.ts';
import { loadPosterFonts, browserTextMeasurer } from '../lib/typography.ts';
import { blankCampaign } from '../lib/document.ts';

// Local artifact-only check. It neither calls a model nor saves library designs.
export async function verifyFontLibrary(round) {
  if (!Number.isInteger(round) || round < 1) throw Error('Invalid round');
  const host = `http://127.0.0.1:3001/artifacts/round-${round}/font-library/`;
  const result = {
    families: FONT_IDS.length,
    arabicCapable: 0,
    results: [],
    pages: [],
    startedAt: new Date().toISOString(),
  };
  const put = async (name, body) => {
    const response = await fetch(host + name, { method: 'POST', body });
    if (!response.ok) throw Error(await response.text());
  };
  for (let start = 0; start < FONT_IDS.length; start += 12) {
    const ids = FONT_IDS.slice(start, start + 12);
    const doc = blankCampaign().document;
    doc.background = '#ffffff';
    doc.layers = ids.flatMap((id, row) => {
      const info = FONT_CATALOG[id];
      const arabic =
        info.category === 'Arabic' ||
        info.faces.some((face) => face.file.includes('arabic'));
      const y = (48 + row * 106) / 1350;
      const common = {
        type: 'text',
        color: '#111827',
        x: 0.055,
        width: 0.89,
        weight: 400,
        lineHeight: 1.2,
        align: 'left',
      };
      return [
        {
          ...common,
          id: 'label-' + id,
          name: info.label,
          role: 'details',
          y,
          height: 0.025,
          text: info.label + ' · ' + info.category,
          font: 'inter',
          fontSize: 0.015,
          color: '#5c626d',
        },
        {
          ...common,
          id: 'sample-' + id,
          name: info.label,
          role: 'title',
          y: y + 0.027,
          height: 0.052,
          text: arabic ? 'نصنع لحظات لا تُنسى ٢٠٢٦' : 'Make it happen. 012345',
          font: id,
          fontSize: 0.041,
          weight: fontWeight(id, 400),
          align: arabic ? 'right' : 'left',
        },
      ];
    });
    await loadPosterFonts(doc);
    for (const id of ids) {
      const layer = doc.layers.find((item) => item.id === 'sample-' + id);
      const info = FONT_CATALOG[id];
      const arabic = /\p{Script=Arabic}/u.test(layer.text);
      const metrics = browserTextMeasurer()(layer.text, layer, 44.28);
      result.results.push({
        id,
        family: info.family,
        weight: layer.weight,
        arabic,
        validFamilyCss: CSS.supports('font-family', FONT_FAMILIES[id]),
        loaded: document.fonts.check(
          layer.weight + ' 44px ' + JSON.stringify(info.family),
          layer.text,
        ),
        measuredWidth: metrics.width,
        ascent: metrics.ascent,
        descent: metrics.descent,
      });
      if (arabic) result.arabicCapable++;
    }
    const name = 'page-' + String(start / 12 + 1).padStart(2, '0');
    // Export PNG first to exercise first-use embedded font decoding.
    const png = await exportPng(doc, 'portrait');
    const svg = await exportSvg(doc, 'portrait');
    const bitmap = await createImageBitmap(png);
    result.pages.push({
      name,
      families: ids,
      width: bitmap.width,
      height: bitmap.height,
      pngBytes: png.size,
      svgBytes: svg.length,
    });
    bitmap.close();
    await put(name + '.svg', svg);
    await put(name + '.png', png);
  }
  result.finishedAt = new Date().toISOString();
  result.allLoaded = result.results.every(
    (face) =>
      face.loaded &&
      face.validFamilyCss &&
      face.measuredWidth > 0 &&
      face.ascent > 0,
  );
  await put('verification.json', JSON.stringify(result, null, 2));
  if (!result.allLoaded)
    throw Error(
      'A font failed loading, CSS parsing or measurement. See verification.json.',
    );
  return {
    families: result.families,
    arabicCapable: result.arabicCapable,
    pages: result.pages.length,
    allLoaded: result.allLoaded,
  };
}

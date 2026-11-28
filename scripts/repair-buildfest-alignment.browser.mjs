import { assembleReferenceComposition } from '/lib/reference-reconstruction.ts';
import { loadPosterFonts, browserTextMeasurer } from '/lib/typography.ts';
import { fitTextFrames } from '/lib/design-audit.ts';
import { designPreview } from '/lib/design-pipeline.ts';
import { exportSvg } from '/lib/export.ts';
import {
  layersForFormat,
  textLayout,
  dimensions,
  editLayer,
} from '/lib/document.ts';
import { validateDesign, assetSet } from '/lib/design-engine.ts';
const host = 'http://127.0.0.1:3001';
const folder = '/artifacts/round-75/tech-buildfest';
const get = async (path) => {
  const r = await fetch(host + path);
  if (!r.ok) throw Error(path);
  return r.json();
};
const put = async (path, body) => {
  const r = await fetch(host + folder + path, {
    method: 'POST',
    body:
      typeof body === 'string' || body instanceof Blob
        ? body
        : JSON.stringify(body),
  });
  if (!r.ok) throw Error(await r.text());
};
window.repairBuildfestAlignment = async () => {
  const [saved, clean] = await Promise.all([
    get('/artifacts/round-74/tech-buildfest/result.json'),
    get(folder + '/cleanup-evaluation.json'),
  ]);
  const text = saved.document.layers.filter((l) => l.type === 'text');
  const typography = Object.fromEntries(text.map((l) => [l.id, { ...l }]));
  Object.assign(typography.invitation, {
    x: 0.062,
    y: 0.415,
    width: 0.34,
    fontSize: 0.0375,
    minFontSize: 0.0375,
    height: 0.08,
    lineBreaks: [2],
  });
  Object.assign(typography.date, { x: 0.104, y: 0.53 });
  Object.assign(typography.venue, {
    x: 0.104,
    y: 0.577,
    width: 0.43,
    lineBreaks: [3],
  });
  Object.assign(typography['grand-prize'], { x: 0.104, y: 0.65 });
  Object.assign(typography.attendance, {
    x: 0.104,
    y: 0.7,
    width: 0.44,
    lineBreaks: [2],
    height: 0.075,
  });
  Object.assign(typography.cta, {
    x: 0.565,
    y: 0.053,
    width: 0.395,
    height: 0.09,
    lineBreaks: [2],
  });
  const annotations = [
    {
      textId: 'invitation',
      kind: 'highlight',
      color: '#D8F66F',
      paddingX: 0.2,
      paddingY: 0.16,
    },
    ...[
      ['date', 'calendar'],
      ['venue', 'location'],
      ['grand-prize', 'trophy'],
      ['attendance', 'people'],
      ['cta', 'arrow'],
    ].map(([textId, icon]) => ({
      textId,
      kind: 'icon',
      icon,
      color: '#FFFFFF',
      side: 'left',
      scale: 1.04,
      gap: 0.48,
    })),
  ];
  const composition = assembleReferenceComposition(
    text,
    { typography, annotations },
    clean.asset.url,
    saved.document.background,
  );
  let doc = {
    ...saved.document,
    ...composition,
    overrides: {},
    artDirection: {
      ...saved.document.artDirection,
      artworkUrl: clean.asset.url,
    },
  };
  await loadPosterFonts(doc);
  const measure = browserTextMeasurer();
  doc = fitTextFrames(doc, ['portrait'], measure);
  validateDesign(doc, assetSet(doc));
  const result = {
    ...saved,
    document: doc,
    reviewed: [],
    selectionIssues: [],
    reflow: false,
  };
  const preview = await designPreview(doc, 'portrait', 800);
  await put('/final.jpg', await fetch(preview.image).then((r) => r.blob()));
  await put('/final.svg', await exportSvg(doc, 'portrait'));
  await put('/result.json', result);
  const checks = [];
  for (const [name, changed, format] of [
    ['original', doc, 'portrait'],
    [
      'text-moved',
      editLayer(
        doc,
        'portrait',
        'invitation',
        { x: 0.1, y: 0.45 },
        false,
        measure,
      ),
      'portrait',
    ],
    [
      'font-changed',
      editLayer(
        doc,
        'portrait',
        'invitation',
        { font: 'outfit', fontSize: 0.04 },
        false,
        measure,
      ),
      'portrait',
    ],
    ['square-fallback', doc, 'square'],
    ['story-fallback', doc, 'story'],
    ['landscape-fallback', doc, 'landscape'],
    ['print-fallback', doc, 'print'],
  ]) {
    await loadPosterFonts(changed);
    const { width, height } = dimensions(changed, format);
    const layers = layersForFormat(changed, format, measure);
    const icons = layers
      .filter((l) => l.attachment?.kind === 'icon')
      .map((l) => {
        const target = layers.find((t) => t.id === l.attachment.textId);
        const layout = textLayout(target, width, height, measure),
          fs = layout.fontSize * width;
        const first = measure(layout.lines[0], target, fs);
        const error = Math.abs(
          (l.y + l.height / 2) * height -
            (target.y * height +
              layout.ascent +
              (first.descent - first.ascent) / 2),
        );
        return {
          id: l.id,
          target: target.id,
          centerErrorPixels: error,
          squareErrorPixels: Math.abs(l.width * width - l.height * height),
        };
      });
    checks.push({
      name,
      icons,
      pass: icons.every(
        (i) => i.centerErrorPixels < 0.01 && i.squareErrorPixels < 0.01,
      ),
    });
  }
  await put('/evaluation.json', {
    sourceRound: 74,
    mode: 'Localized annotation repair; native linked icons and glyph-fitting highlight. Copy and photograph retained.',
    metrics: preview.metrics,
    issues: preview.issues,
    alignmentChecks: checks,
    visuallyReviewed: false,
  });
  window.alignmentResult = result;
  const image = new Image();
  image.src = preview.image;
  image.style.width = 'min(90vw,640px)';
  document.querySelector('#gallery').replaceChildren(image);
  return {
    issues: preview.issues,
    checks,
    text: doc.layers
      .filter((l) => l.type === 'text')
      .map((l) => ({
        id: l.id,
        x: l.x,
        y: l.y,
        width: l.width,
        height: l.height,
      })),
  };
};

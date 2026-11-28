import { dimensions } from '/lib/document.ts';
import { browserTextMeasurer, loadPosterFonts } from '/lib/typography.ts';
import { fitTextFrames } from '/lib/design-audit.ts';
import { fitIntendedTextFrame } from '/lib/intended-text-frame.ts';
import { designPreview } from '/lib/design-pipeline.ts';
import { exportSvg } from '/lib/export.ts';

export async function replayFrameFit(round, sources) {
  const host = 'http://127.0.0.1:3001';
  const files = await fetch(host + '/files').then(r => r.json());
  if (files.some(path => path.replaceAll('\\', '/').startsWith('round-' + round + '/'))) throw Error('Use a fresh round.');
  const put = (path, value) => fetch(host + path, { method: 'POST', headers: { 'content-type': typeof value === 'string' ? 'text/plain' : 'application/json' }, body: typeof value === 'string' ? value : JSON.stringify(value) }).then(r => { if (!r.ok) throw Error('Artifact save failed.'); });
  const saved = [];
  for (const { sourceRound, id } of sources) {
    const folder = '/artifacts/round-' + round + '/' + id;
    const source = await fetch(host + '/artifacts/round-' + sourceRound + '/' + id + '/generation.json').then(r => r.json());
    const original = source.candidates?.[0] ?? source.document;
    await loadPosterFonts(original); const measure = browserTextMeasurer();
    const prepared = { ...original, layers: original.layers.map(l => fitIntendedTextFrame(l, dimensions(original, 'portrait'), 'portrait', measure)) };
    const result = { id, sourceRound, mode: 'Free matched renderer experiment; original first candidate, no new API calls', variants: [] };
    for (const [index, input] of [original, prepared].entries()) {
      const doc = fitTextFrames(input, ['portrait'], measure);
      const preview = await designPreview(doc, 'portrait', 640);
      const bytes = Uint8Array.from(atob(preview.image.split(',')[1]), c => c.charCodeAt(0));
      const response = await fetch(host + folder + '/candidate-' + index + '.jpg', { method: 'POST', body: bytes });
      if (!response.ok) throw Error('Image save failed');
      await put(folder + '/candidate-' + index + '.svg', await exportSvg(doc, 'portrait'));
      await put(folder + '/candidate-' + index + '.json', doc);
      result.variants.push({ index, frameFitFirst: !!index, issues: preview.issues, metrics: preview.metrics, artwork: preview.artwork });
    }
    await put(folder + '/evaluation.json', result); saved.push(result);
  }
  await put('/artifacts/round-' + round + '/common/complete.json', { results: saved.map(({ id }) => id) });
  return saved;
}

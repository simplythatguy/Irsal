// Run from the local quality-lab browser. Uses saved artwork only: no model calls.
import { dimensions, layersForFormat } from '/lib/document.ts';
import { designPreview } from '/lib/design-pipeline.ts';
const host = 'http://127.0.0.1:3001';
const formats = ['portrait', 'story', 'square', 'landscape', 'print'];
async function read(path) { const r = await fetch(host + path); return r.ok ? r.json() : null; }
async function put(path, body) {
  const r = await fetch(host + path, { method: 'POST', body: body instanceof Blob ? body : JSON.stringify(body) });
  if (!r.ok) throw Error(await r.text());
}
export async function verifySavedRatios(sourceRound, outputRound) {
  if ((await read('/files')).some(path => path === 'round-' + outputRound || path.replaceAll('\\', '/').startsWith('round-' + outputRound + '/'))) throw Error('Choose a fresh evidence folder');
  const dataset = await read('/cases');
  const state = { status: 'running', completed: 0, rendered: 0, missing: [], errors: [] };
  window.ratioReplay = state;
  for (const entry of dataset.cases) {
    const source = `/artifacts/round-${sourceRound}/${entry.id}`;
    const evaluation = await read(source + '/evaluation.json');
    if (!evaluation) continue;
    const saved = await read(source + '/result.json') ?? await read(source + '/candidate-' + evaluation.choice?.index + '.json');
    if (!saved?.document) { state.missing.push(entry.id); continue; }
    const doc = saved.document;
    const folder = `/artifacts/round-${outputRound}/${entry.id}`;
    const report = { sourceRound, mode: 'proportion-preserving fallback; no AI recomposition', formats: {} };
    const master = layersForFormat(doc, 'portrait');
    for (const format of formats) {
      try {
        const started = performance.now();
        const preview = await designPreview(doc, format, 640);
        const layout = layersForFormat(doc, format), size = dimensions(doc, format);
        const contentChanged = master.some(before => {
          const after = layout.find(l => l.id === before.id);
          return !after || after.type !== before.type || after.text !== before.text || after.src !== before.src || after.hidden !== before.hidden;
        });
        const distorted = master.filter(before => {
          const after = layout.find(l => l.id === before.id);
          return !after || Math.abs(after.width * size.width / (after.height * size.height) - before.width * 1080 / (before.height * 1350)) > 1e-6;
        }).map(l => l.id);
        report.formats[format] = { contentChanged, distorted, issues: preview.issues, renderMs: Math.round(performance.now() - started) };
        await put(folder + '/format-' + format + '.jpg', await fetch(preview.image).then(r => r.blob()));
        state.rendered++;
      } catch (error) { report.formats[format] = { error: error.message }; state.errors.push(entry.id + '/' + format + ': ' + error.message); }
    }
    await put(folder + '/ratio-evaluation.json', report); state.completed++;
  }
  state.status = 'complete';
  await put(`/artifacts/round-${outputRound}/summary/evaluation.json`, state);
  return state;
}

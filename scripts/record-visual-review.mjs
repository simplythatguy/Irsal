import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

// Explicit human/agent observations only; never derive approval from model status.
const [round, id, verdict, reason] = process.argv.slice(2);
if (!/^\d+$/.test(round ?? '') || !/^[a-z0-9-]+$/.test(id ?? '') || !['accept', 'repair', 'reject'].includes(verdict) || !reason) {
  throw Error('Use ROUND CASE_ID accept|repair|reject REASON after inspecting the actual render.');
}
const path = resolve('work/benchmark', 'round-' + round, id, 'evaluation.json');
const evaluation = JSON.parse(await readFile(path, 'utf8'));
evaluation.agent_review = { verdict, reason, reviewedAt: new Date().toISOString(), method: 'Agent visual inspection of actual rendered artifact; subjective, not an independent designer study' };
await writeFile(path, JSON.stringify(evaluation, null, 2));

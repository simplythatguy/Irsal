import { readFile } from 'node:fs/promises';

const path = process.argv[2];
if (!path)
  throw Error('Pass a private JSONL log file; no network requests are made.');
const groups = new Map();
let ignored = 0;
function add(value) {
  if (typeof value === 'string') {
    try {
      add(JSON.parse(value));
    } catch {
      ignored++;
    }
    return;
  }
  if (Array.isArray(value?.logs)) {
    for (const log of value.logs)
      for (const message of log.message ?? []) add(message);
    return;
  }
  if (
    value?.kind !== 'irsal.request-performance' ||
    typeof value.route !== 'string' ||
    !value.route.startsWith('/api/') ||
    !Number.isFinite(value.ms) ||
    value.ms < 0 ||
    !Number.isInteger(value.status)
  ) {
    ignored++;
    return;
  }
  const key = `${value.method} ${value.route}`;
  const group = groups.get(key) ?? { durations: [], failures: 0, stages: {} };
  group.durations.push(value.ms);
  if (value.status >= 400) group.failures++;
  for (const name of ['auth', 'sql', 'sql_transaction', 'json', 'assets']) {
    const stage = value.stages?.[name];
    if (!stage || !Number.isFinite(stage.ms) || stage.ms < 0) continue;
    const metrics = (group.stages[name] ??= {
      durations: [],
      calls: 0,
      units: 0,
      failures: 0,
    });
    metrics.durations.push(stage.ms);
    for (const metric of ['calls', 'units', 'failures'])
      if (Number.isInteger(stage[metric]) && stage[metric] >= 0)
        metrics[metric] += stage[metric];
  }
  groups.set(key, group);
}
for (const line of (await readFile(path, 'utf8')).split(/\r?\n/)) {
  if (!line.trim()) continue;
  add(line);
}
function summarize(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  return {
    samples: n,
    minMs: sorted[0],
    medianMs: (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2,
    p95Ms: n >= 100 ? sorted[Math.ceil(n * 0.95) - 1] : null,
    maxMs: sorted.at(-1),
  };
}
console.log(
  JSON.stringify(
    {
      note: 'Sampled Worker wall times. Nested stages overlap; SQL includes transport and execution. p95 withheld below 100 samples. These are not browser or provider latency measurements.',
      ignored,
      routes: [...groups].map(([route, group]) => ({
        route,
        ...summarize(group.durations),
        failures: group.failures,
        stages: Object.fromEntries(
          Object.entries(group.stages).map(([name, stage]) => [
            name,
            {
              ...summarize(stage.durations),
              calls: stage.calls,
              units: stage.units,
              failures: stage.failures,
            },
          ]),
        ),
      })),
    },
    null,
    2,
  ),
);

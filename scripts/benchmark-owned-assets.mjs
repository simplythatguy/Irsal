import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { cpus, loadavg, platform } from 'node:os';
import { dirname, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import {
  ApiError,
  installOwnedAssetTransport,
  state,
} from '../tests/fixtures/owned-assets-transport.mjs';

installOwnedAssetTransport();
const { validateOwnedAssets, requireReadyAssets, assertAssetOwner } =
  await import('../lib/owned-assets.ts');
const { runAsUser } = await import('../lib/request-user.ts');
const owner = {
  id: 'benchmark-owner',
  email: 'benchmark@example.test',
  workosId: 'mock-workos',
};
const output = resolve(
  process.argv.find((argument) => argument.startsWith('--out='))?.slice(6) ??
    'work/performance-implementation-2026-10-12/owned-assets-benchmark.json',
);
const sampleCount = 7;
const counts = [0, 1, 4, 12, 48];
const registryDelayMs = 2;

// The previous loop, using the candidate's unchanged registry and owner guards.
async function serialValidation(value) {
  const ids = new Set();
  function collect(item) {
    if (typeof item === 'string') {
      const match = /^\/api\/assets\/([a-f0-9-]{36})$/.exec(item);
      if (match) ids.add(match[1]);
    } else if (Array.isArray(item)) item.forEach(collect);
    else if (item && typeof item === 'object')
      Object.values(item).forEach(collect);
  }
  collect(value);
  await requireReadyAssets([...ids]);
  for (const key of ids) {
    const object = await state.head(key);
    if (!object) throw new ApiError('Image not found.', 404);
    assertAssetOwner(object);
  }
}

async function sample(validator, count, diagnostic = false) {
  const keys = Array.from(
    { length: count },
    (_, index) =>
      `a0000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
  );
  const payload = {
    posters: keys.map((key) => ({ imageUrl: `/api/assets/${key}` })),
    recovery: keys.map((key) => ({ preview: [`/api/assets/${key}`] })),
  };
  const headCalls = [];
  const verifiedOwners = [];
  const registryCalls = [];
  let active = 0;
  let maximumActive = 0;
  let aggregateHeadMs = 0;
  let aggregateRegistryMs = 0;
  let errors = 0;
  state.registry = async (call) => {
    registryCalls.push(call);
    const start = performance.now();
    await delay(registryDelayMs);
    if (diagnostic) aggregateRegistryMs += performance.now() - start;
    return { results: keys.map((key) => ({ key })) };
  };
  state.head = async (key) => {
    assert.equal(registryCalls.length, 1);
    headCalls.push(key);
    active += 1;
    maximumActive = Math.max(maximumActive, active);
    const start = performance.now();
    try {
      const index = keys.indexOf(key);
      assert.ok(index >= 0);
      await delay(6 + (index % 3) * 2);
      return {
        get customMetadata() {
          verifiedOwners.push(key);
          return { ownerId: owner.id };
        },
      };
    } finally {
      active -= 1;
      if (diagnostic) aggregateHeadMs += performance.now() - start;
    }
  };
  const cpuStart = process.cpuUsage();
  const utilizationStart = performance.eventLoopUtilization();
  const started = performance.now();
  try {
    await runAsUser(owner, () => validator(payload));
  } catch {
    errors += 1;
  }
  const elapsedMs = performance.now() - started;
  const cpu = process.cpuUsage(cpuStart);
  const utilization = performance.eventLoopUtilization(utilizationStart);
  assert.equal(errors, 0, 'timed validation must succeed');
  assert.equal(active, 0, 'timed validation must drain every started read');
  assert.deepEqual(headCalls, keys);
  const compareKeys = (left, right) => left.localeCompare(right);
  assert.deepEqual(verifiedOwners.sort(compareKeys), [...keys].sort(compareKeys));
  assert.deepEqual(
    registryCalls.map(({ ids, ownerId }) => ({ ids, ownerId })),
    count ? [{ ids: keys, ownerId: owner.id }] : [],
  );
  assert.ok(maximumActive <= (validator === serialValidation ? 1 : 4));
  return {
    elapsedMs,
    registryCalls: registryCalls.length,
    headCalls: headCalls.length,
    ownerChecks: verifiedOwners.length,
    maximumActive,
    errors,
    ...(diagnostic
      ? {
          aggregateHeadMs,
          aggregateRegistryMs,
          cpuMs: (cpu.user + cpu.system) / 1000,
          eventLoopActiveMs: utilization.active,
          eventLoopIdleMs: utilization.idle,
        }
      : {}),
  };
}

function summary(samples) {
  const elapsed = samples.map(({ elapsedMs }) => elapsedMs).sort((a, b) => a - b);
  return {
    medianMs: elapsed[Math.floor(elapsed.length / 2)],
    minimumMs: elapsed[0],
    maximumMs: elapsed.at(-1),
    errors: samples.reduce((sum, sample) => sum + sample.errors, 0),
    samples,
  };
}

const report = {
  checkedAt: new Date().toISOString(),
  claim: 'Four-read batching overlaps simulated R2 latency in owned-asset validation.',
  scope: 'Isolated validator only. Registry and R2 responses are stubs. No real database, WorkOS verification, R2 network, API save, browser journey or production gain is measured.',
  node: process.version,
  platform: platform(),
  cores: cpus().length,
  loadAverageBefore: loadavg(),
  sampleCount,
  order: 'serial, candidate, repeated seven times per count',
  delays: { registryMs: registryDelayMs, perHeadMs: [6, 8, 10] },
  candidateSha256: createHash('sha256')
    .update(await readFile(new URL('../lib/owned-assets.ts', import.meta.url)))
    .digest('hex'),
  benchmarkSha256: createHash('sha256')
    .update(await readFile(new URL(import.meta.url)))
    .digest('hex'),
  transportSha256: createHash('sha256')
    .update(await readFile(new URL('../tests/fixtures/owned-assets-transport.mjs', import.meta.url)))
    .digest('hex'),
  serialSha256: createHash('sha256').update(serialValidation.toString()).digest('hex'),
  diagnostics: {},
  scenarios: [],
};

// Instrumented diagnostic runs are separate from the reported samples.
report.diagnostics.serial = await sample(serialValidation, 48, true);
report.diagnostics.candidate = await sample(validateOwnedAssets, 48, true);
for (const count of counts) {
  await sample(serialValidation, count);
  await sample(validateOwnedAssets, count);
  const serial = [];
  const candidate = [];
  for (let index = 0; index < sampleCount; index += 1) {
    serial.push(await sample(serialValidation, count));
    candidate.push(await sample(validateOwnedAssets, count));
  }
  const result = {
    count,
    serial: summary(serial),
    candidate: summary(candidate),
  };
  result.medianRatio = result.serial.medianMs / result.candidate.medianMs;
  report.scenarios.push(result);
  console.log(
    JSON.stringify({
      count,
      samplesPerSide: sampleCount,
      serialMedianMs: result.serial.medianMs,
      serialRangeMs: [result.serial.minimumMs, result.serial.maximumMs],
      candidateMedianMs: result.candidate.medianMs,
      candidateRangeMs: [result.candidate.minimumMs, result.candidate.maximumMs],
      medianRatio: result.medianRatio,
      errors: result.serial.errors + result.candidate.errors,
    }),
  );
}
report.loadAverageAfter = loadavg();
await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify(report, null, 2) + '\n');
console.log(`Isolated stub-I/O evidence saved to ${output}`);

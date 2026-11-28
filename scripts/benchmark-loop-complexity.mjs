import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { cpus, loadavg, platform, release, totalmem } from 'node:os';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { compileFunction } from 'node:vm';
import {
  Worker,
  isMainThread,
  parentPort,
  workerData,
} from 'node:worker_threads';
import ts from 'typescript';

const root = new URL('..', import.meta.url);
const script = fileURLToPath(import.meta.url);
const libraryCases = [
  {
    id: 'latestMetrics',
    name: 'Latest metric snapshot',
    file: 'lib/social-state.ts',
    oldComplexity: 'O(n log n)',
    newComplexity: 'O(n)',
    note: 'n snapshots in one shuffled post; valid timestamps exercise the linear path. The API normally returns at most 365 snapshots per post.',
  },
  {
    id: 'monitoringMetric',
    name: 'Monitoring metric',
    file: 'lib/event-monitoring.ts',
    oldComplexity: 'O(n log n)',
    newComplexity: 'O(n)',
    note: 'n snapshots in one shuffled published post; valid timestamps. The API normally returns at most 365 snapshots per post.',
  },
  {
    id: 'previousMonitoringPost',
    name: 'Previous compatible post',
    file: 'lib/event-monitoring.ts',
    oldComplexity: 'O(n log n)',
    newComplexity: 'O(n)',
    note: 'n shuffled compatible predecessor candidates. The API pages 200 posts; loaded pages can accumulate.',
  },
  {
    id: 'nextEventTask',
    name: 'Next event task',
    file: 'lib/event-planning.ts',
    oldComplexity: 'O(n log n)',
    newComplexity: 'O(n)',
    note: 'n shuffled tasks with a unique oldest unfinished task. Sizes above 200 are algorithm stress tests above the saved-plan limit.',
  },
  {
    id: 'agendaOverlaps',
    name: 'Agenda overlaps',
    file: 'lib/event-planning.ts',
    oldComplexity: 'O(n²)',
    newComplexity: 'O(n log n)',
    note: 'n shuffled, positive-duration nonoverlapping intervals exercise the old full pair scan. Sizes above 100 are algorithm stress tests above the saved-plan limit.',
  },
];

function shuffled(items, initialSeed) {
  let seed = initialSeed;
  for (let index = items.length - 1; index > 0; index--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const other = seed % (index + 1);
    [items[index], items[other]] = [items[other], items[index]];
  }
  return items;
}

function sourceIO(baselineCommit) {
  const sources = new Map(),
    modules = new Map(),
    fingerprints = new Map();
  const definitions = {
    'lib/social-state.ts': ['latestMetrics'],
    'lib/event-monitoring.ts': ['monitoringMetric', 'previousMonitoringPost'],
    'lib/event-planning.ts': ['nextEventTask', 'agendaStart', 'agendaOverlaps'],
    'lib/event-operations.ts': ['eventTaskStatus'],
  };
  function getSource(file, side) {
    assert.ok(side === 'before' || side === 'after', 'Unknown source side');
    const key = side + ':' + file;
    if (!sources.has(key)) {
      const source =
        side === 'before'
          ? execFileSync('git', ['show', `${baselineCommit}:${file}`], {
              cwd: root,
              maxBuffer: 32 * 1024 * 1024,
            }).toString()
          : readFileSync(new URL(file, root), 'utf8');
      sources.set(key, source);
      fingerprints.set(key, {
        file,
        side,
        sha256: createHash('sha256').update(source).digest('hex'),
      });
    }
    return sources.get(key);
  }
  async function getModule(file, side) {
    const key = side + ':' + file;
    if (!modules.has(key))
      modules.set(
        key,
        (async () => {
          if (!(file in definitions))
            throw Error(
              `No isolated actual-source module loader for ${file}; extract the required calculation from io.getSource instead.`,
            );
          const source = getSource(file, side);
          const parsed = ts.createSourceFile(
            file,
            source,
            ts.ScriptTarget.Latest,
            true,
          );
          const selected = definitions[file]
            .map((name) => {
              const declaration = parsed.statements.find(
                (node) =>
                  ts.isFunctionDeclaration(node) && node.name?.text === name,
              );
              assert.ok(
                declaration,
                `Missing source function ${name} in ${file} (${side})`,
              );
              return declaration.getText(parsed);
            })
            .join('\n');
          const dependencies = {};
          if (file === 'lib/event-monitoring.ts')
            dependencies.latestMetrics = (
              await getModule('lib/social-state.ts', side)
            ).latestMetrics;
          if (file === 'lib/event-planning.ts')
            dependencies.eventTaskStatus = (
              await getModule('lib/event-operations.ts', side)
            ).eventTaskStatus;
          const output = ts.transpileModule(selected, {
            fileName: file,
            compilerOptions: {
              module: ts.ModuleKind.CommonJS,
              target: ts.ScriptTarget.ES2022,
            },
          }).outputText;
          const exported = {};
          const dependencyBindings = Object.keys(dependencies).length
            ? `const { ${Object.keys(dependencies).join(', ')} } = dependencies;\n`
            : '';
          compileFunction(
            dependencyBindings + output,
            ['dependencies', 'exports'],
            { filename: `${side}:${file}` },
          )(dependencies, exported);
          return exported;
        })(),
      );
    return modules.get(key);
  }
  return {
    getSource,
    getModule,
    fingerprints: () => [...fingerprints.values()],
  };
}

async function buildLibraryCase(id, size, io) {
  const descriptor = libraryCases.find((item) => item.id === id);
  const beforeModule = await io.getModule(descriptor.file, 'before');
  const afterModule = await io.getModule(descriptor.file, 'after');
  const seed = 421 + size;
  const base = 1700000000000;
  if (id === 'latestMetrics' || id === 'monitoringMetric') {
    const record = (index) => ({
      recordedAt: new Date(base + index * 1000).toISOString(),
      metrics: { likes: index },
      raw: {},
    });
    const records = shuffled(
      Array.from({ length: size }, (_, index) => record(index)),
      seed,
    );
    if (id === 'latestMetrics')
      return {
        before: () => beforeModule.latestMetrics(records),
        after: () => afterModule.latestMetrics(records),
        expected: record(size - 1),
      };
    const post = { status: 'published', records };
    return {
      before: () => beforeModule.monitoringMetric(post, 'likes'),
      after: () => afterModule.monitoringMetric(post, 'likes'),
      expected: size - 1,
    };
  }
  if (id === 'previousMonitoringPost') {
    const post = {
      id: 'current',
      status: 'published',
      publishedAt: '2026-10-15T12:00:00Z',
      account: { id: 'account', platform: 'instagram', provider: 'zernio' },
      format: 'post',
      sandbox: true,
      hiddenAt: null,
    };
    const candidate = (index) => ({
      ...post,
      id: 'candidate-' + index,
      publishedAt: new Date(
        Date.parse(post.publishedAt) - (index + 1) * 1000,
      ).toISOString(),
    });
    const posts = shuffled(
      Array.from({ length: size }, (_, index) => candidate(index)),
      seed,
    );
    return {
      before: () => beforeModule.previousMonitoringPost(post, posts),
      after: () => afterModule.previousMonitoringPost(post, posts),
      expected: candidate(0),
    };
  }
  if (id === 'nextEventTask') {
    const task = (index) => ({
      id: String(index),
      title: 'Task ' + index,
      phase: 'prepare',
      owner: '',
      notes: '',
      done: index === size - 1 ? false : index % 7 === 0,
      status: index % 3 === 0 ? 'in_progress' : 'todo',
      due:
        index === size - 1
          ? '2000-01-01'
          : `2026-10-${String((index % 28) + 1).padStart(2, '0')}`,
    });
    const tasks = shuffled(
      Array.from({ length: size }, (_, index) => task(index)),
      seed,
    );
    return {
      before: () => beforeModule.nextEventTask(tasks, '2026-10-15'),
      after: () => afterModule.nextEventTask(tasks, '2026-10-15'),
      expected: { task: task(size - 1), reason: 'Overdue' },
    };
  }
  if (id === 'agendaOverlaps') {
    const agenda = shuffled(
      Array.from({ length: size }, (_, index) => {
        const start = index;
        return {
          id: String(index),
          title: 'Agenda ' + index,
          owner: '',
          notes: '',
          done: false,
          dayOffset: Math.floor(start / 1440),
          time: `${String(Math.floor((start % 1440) / 60)).padStart(2, '0')}:${String(start % 60).padStart(2, '0')}`,
          duration: 1,
        };
      }),
      seed,
    );
    return {
      before: () => beforeModule.agendaOverlaps(agenda),
      after: () => afterModule.agendaOverlaps(agenda),
      expected: new Set(),
    };
  }
  throw Error('Unknown library case: ' + id);
}

async function componentModule() {
  return import('./loop-complexity-component-cases.mjs');
}

async function workerMain() {
  const io = sourceIO(workerData.baselineCommit);
  const fixture = libraryCases.some((item) => item.id === workerData.id)
    ? await buildLibraryCase(workerData.id, workerData.size, io)
    : await (
        await componentModule()
      ).buildComponentCase(workerData.id, workerData.size, io);
  assert.equal(typeof fixture.before, 'function');
  assert.equal(typeof fixture.after, 'function');
  assert.ok('expected' in fixture, 'A synthetic expected result is required');
  parentPort.postMessage({ type: 'ready', fingerprints: io.fingerprints() });
  parentPort.on('message', async (request) => {
    if (request.type !== 'run') return;
    try {
      const outputs = Array.from({ length: request.iterations });
      const memoryBefore = process.memoryUsage();
      const start = performance.now();
      for (let call = 0; call < request.iterations; call++)
        outputs[call] = fixture[request.side]();
      const elapsedMs = performance.now() - start;
      const memoryAfter = process.memoryUsage();
      parentPort.postMessage({
        type: 'timingComplete',
        requestId: request.requestId,
        elapsedMs,
      });
      for (const output of outputs) assert.deepEqual(output, fixture.expected);
      parentPort.postMessage({
        type: 'result',
        requestId: request.requestId,
        status: 'completed',
        elapsedMs,
        millisecondsPerCall: elapsedMs / request.iterations,
        completedCalls: request.iterations,
        verifiedCalls: request.iterations,
        errors: 0,
        memoryBefore,
        memoryAfter,
      });
    } catch (error) {
      parentPort.postMessage({
        type: 'result',
        requestId: request.requestId,
        status: 'error',
        errors: 1,
        error: String(error?.stack ?? error),
      });
    }
  });
}

function workerSession(data, deadlineMs) {
  const worker = new Worker(new URL(import.meta.url), {
    workerData: data,
    execArgv: [
      ...new Set([
        ...process.execArgv.filter((arg) => !arg.startsWith('--inspect')),
        '--experimental-strip-types',
      ]),
    ],
  });
  let dead = false,
    sequence = 0;
  worker.on('exit', () => {
    dead = true;
  });
  worker.on('error', () => {
    dead = true;
  });
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      dead = true;
      void worker
        .terminate()
        .then(() => reject(Error('Fixture setup exceeded 60 seconds')));
    }, 60000);
    const onMessage = (message) => {
      if (message.type !== 'ready') return;
      cleanup();
      resolve(message.fingerprints);
    };
    const onError = (error) => {
      cleanup();
      dead = true;
      reject(error);
    };
    const onExit = (code) => {
      cleanup();
      dead = true;
      reject(Error('Fixture worker exited: ' + code));
    };
    function cleanup() {
      clearTimeout(timer);
      worker.off('message', onMessage);
      worker.off('error', onError);
      worker.off('exit', onExit);
    }
    worker.on('message', onMessage);
    worker.once('error', onError);
    worker.once('exit', onExit);
  });
  async function close() {
    dead = true;
    await worker.terminate();
  }
  async function run(side, iterations) {
    assert.equal(dead, false, 'Worker already terminated');
    const requestId = ++sequence;
    return new Promise((resolve) => {
      let algorithmElapsedMs;
      let timer = setTimeout(() => finishTimeout('algorithm'), deadlineMs);
      const onMessage = (message) => {
        if (message.requestId !== requestId) return;
        if (message.type === 'timingComplete') {
          algorithmElapsedMs = message.elapsedMs;
          clearTimeout(timer);
          timer = setTimeout(() => finishTimeout('verification'), 60000);
        }
        if (message.type === 'result') {
          cleanup();
          resolve(message);
        }
      };
      const onError = (error) => {
        cleanup();
        dead = true;
        void worker
          .terminate()
          .then(() =>
            resolve({ status: 'error', errors: 1, error: String(error) }),
          );
      };
      const onExit = (code) => {
        cleanup();
        dead = true;
        resolve({
          status: 'error',
          errors: 1,
          error: 'Worker exited: ' + code,
        });
      };
      function cleanup() {
        clearTimeout(timer);
        worker.off('message', onMessage);
        worker.off('error', onError);
        worker.off('exit', onExit);
      }
      async function finishTimeout(phase) {
        cleanup();
        dead = true;
        await worker.terminate();
        resolve({
          status: 'timedOut',
          phase,
          budgetMs: phase === 'algorithm' ? deadlineMs : 60000,
          ...(algorithmElapsedMs === undefined ? {} : { algorithmElapsedMs }),
          completedCalls: 0,
          verifiedCalls: 0,
          errors: 0,
        });
      }
      worker.on('message', onMessage);
      worker.once('error', onError);
      worker.once('exit', onExit);
      worker.postMessage({ type: 'run', requestId, side, iterations });
    });
  }
  return {
    ready,
    run,
    close,
    get dead() {
      return dead;
    },
  };
}

function summarize(side) {
  const rawSamples = side.samples;
  const values = rawSamples
    .map((sample) => sample.millisecondsPerCall)
    .sort((a, b) => a - b);
  return {
    status:
      side.failure?.status ?? (values.length ? 'completed' : 'notMeasured'),
    ...(values.length
      ? {
          medianMsPerCall: values[Math.floor(values.length / 2)],
          minimumMsPerCall: values[0],
          maximumMsPerCall: values.at(-1),
        }
      : {}),
    measuredRuns: values.length,
    completedCalls: rawSamples.reduce(
      (sum, sample) => sum + sample.completedCalls,
      0,
    ),
    verifiedCalls: rawSamples.reduce(
      (sum, sample) => sum + sample.verifiedCalls,
      0,
    ),
    errors: side.failure?.errors ?? 0,
    warmup: side.warmup,
    warmups: side.warmups,
    ...(side.failure ? { failure: side.failure } : {}),
    rawSamples,
  };
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      sizes: { type: 'string', default: '10,10000,100000' },
      cases: { type: 'string' },
      'deadline-ms': { type: 'string', default: '10000' },
      'small-batch': { type: 'string', default: '100' },
      runs: { type: 'string', default: '5' },
      'library-only': { type: 'boolean', default: false },
    },
  });
  const sizes = values.sizes.split(',').map(Number);
  assert.ok(
    sizes.length &&
      sizes.every((size) => Number.isSafeInteger(size) && size > 0),
    'Sizes must be positive integers',
  );
  const deadlineMs = Number(values['deadline-ms']),
    smallBatch = Number(values['small-batch']),
    runs = Number(values.runs);
  assert.ok(
    [5000, 10000].includes(deadlineMs),
    'Per-call deadline must be 5000 or 10000 ms',
  );
  assert.ok(
    Number.isInteger(smallBatch) && smallBatch >= 1 && smallBatch <= 10000,
    'Invalid small batch',
  );
  assert.ok(
    Number.isInteger(runs) && runs >= 5 && runs <= 20,
    'Use at least five measured runs',
  );
  const baselineRef = positionals[0] ?? 'HEAD';
  assert.ok(positionals.length <= 1, 'Pass at most one baseline Git ref');
  const baselineCommit = execFileSync(
    'git',
    ['rev-parse', '--verify', baselineRef],
    { cwd: root },
  )
    .toString()
    .trim();
  let descriptors = [...libraryCases];
  if (!values['library-only'])
    descriptors.push(...(await componentModule()).componentCases);
  const requested = values.cases?.split(',');
  if (requested) {
    assert.ok(
      requested.every((id) => descriptors.some((item) => item.id === id)),
      'Unknown case ID',
    );
    descriptors = descriptors.filter((item) => requested.includes(item.id));
  }
  const startedAt = new Date().toISOString(),
    loadBefore = loadavg(),
    results = [],
    fingerprints = new Map();
  const benchmarkFiles = [script];
  if (!values['library-only'])
    benchmarkFiles.push(
      fileURLToPath(
        new URL('./loop-complexity-component-cases.mjs', import.meta.url),
      ),
    );
  const benchmarkFingerprints = benchmarkFiles.map((file) => ({
    file,
    sha256: createHash('sha256').update(readFileSync(file)).digest('hex'),
  }));
  const machine = cpus();
  for (const descriptor of descriptors)
    for (const size of sizes) {
      const iterations = size === 10 ? smallBatch : 1;
      process.stderr.write(
        `Benchmark ${descriptor.id}, n=${size}, ${iterations} calls/sample\n`,
      );
      const sides = {
        before: { samples: [], warmups: [] },
        after: { samples: [], warmups: [] },
      };
      let session,
        sessionGeneration = 0;
      async function ensureSession() {
        if (!session || session.dead) {
          sessionGeneration++;
          session = workerSession(
            { baselineCommit, id: descriptor.id, size },
            deadlineMs,
          );
          for (const entry of await session.ready) {
            const key = entry.side + ':' + entry.file;
            const previous = fingerprints.get(key);
            assert.ok(
              !previous || previous.sha256 === entry.sha256,
              `Source changed during benchmark: ${entry.file} (${entry.side})`,
            );
            fingerprints.set(key, entry);
          }
        }
        return session;
      }
      async function warmSide(side) {
        const worker = await ensureSession();
        const generation = sessionGeneration;
        const result = {
          ...(await worker.run(side, 1)),
          sessionGeneration: generation,
        };
        sides[side].warmup ??= result;
        sides[side].warmups.push(result);
        if (result.status === 'completed')
          sides[side].warmedGeneration = generation;
        else {
          sides[side].failure = { ...result, measurementPhase: 'warmup' };
          process.stderr.write(
            `  ${side}: ${result.status} during warmup${result.budgetMs ? ` (${result.budgetMs} ms budget)` : ''}\n`,
          );
        }
        return result;
      }
      try {
        for (const side of ['before', 'after']) {
          await warmSide(side);
        }
        for (let round = 0; round < runs; round++) {
          for (const side of round % 2
            ? ['after', 'before']
            : ['before', 'after']) {
            if (sides[side].failure) continue;
            await ensureSession();
            if (
              sides[side].warmedGeneration !== sessionGeneration &&
              (await warmSide(side)).status !== 'completed'
            )
              continue;
            const result = {
              ...(await session.run(side, iterations)),
              sessionGeneration,
            };
            if (result.status === 'completed')
              sides[side].samples.push({ round: round + 1, ...result });
            else {
              sides[side].failure = {
                ...result,
                measurementPhase: 'sample',
                round: round + 1,
              };
              process.stderr.write(
                `  ${side}: ${result.status}${result.budgetMs ? ` (${result.budgetMs} ms budget)` : ''}\n`,
              );
            }
          }
        }
        const before = summarize(sides.before),
          after = summarize(sides.after);
        results.push({
          ...descriptor,
          size,
          callsPerSample: iterations,
          before,
          after,
          errors: before.errors + after.errors,
          verdict:
            before.status === 'completed' && after.status === 'completed'
              ? 'measuredBoth'
              : 'incompletePair',
          loadAverageAfter: loadavg(),
        });
        process.stderr.write(
          `  ${descriptor.id} n=${size}: ${before.status}/${after.status}\n`,
        );
      } catch (error) {
        results.push({
          ...descriptor,
          size,
          status: 'setupError',
          errors: 1,
          error: String(error?.stack ?? error),
        });
        process.stderr.write(`  Setup error: ${String(error)}\n`);
      } finally {
        await session?.close();
      }
    }
  const sourceDrift = [
    ...[...fingerprints.values()]
      .filter((entry) => entry.side === 'after')
      .map((entry) => ({
        file: fileURLToPath(new URL(entry.file, root)),
        sha256: entry.sha256,
      })),
    ...benchmarkFingerprints,
  ].filter(
    (entry) =>
      createHash('sha256').update(readFileSync(entry.file)).digest('hex') !==
      entry.sha256,
  );
  process.stdout.write(
    JSON.stringify(
      {
        schemaVersion: 2,
        baselineRef,
        baselineCommit,
        startedAt,
        finishedAt: new Date().toISOString(),
        node: process.version,
        v8: process.versions.v8,
        platform: platform(),
        osRelease: release(),
        cpu: machine[0]?.model ?? 'unknown',
        logicalCpus: machine.length,
        totalMemoryBytes: totalmem(),
        loadAverageBefore: loadBefore,
        loadAverageAfter: loadavg(),
        execution: {
          workersInParallel: 1,
          measuredRunsPerCompletedSide: runs,
          warmupCallsPerSidePerWorker: 1,
          deadlineMs,
          smallSize: 10,
          callsPerSmallSample: smallBatch,
          callsPerLargeSample: 1,
          sampling:
            'Paired alternating sides per round. A timed-out side is not repeated; its other side still receives every measured round. Recreated workers receive a fresh recorded warmup for each surviving side before further samples.',
          timeoutMeaning:
            'Worker termination after the wall-clock algorithm budget. No timeout timing is extrapolated. Verification has its own 60-second deadline outside timing.',
        },
        scope:
          'Synthetic pure helper calls and extracted actual render calculations. Excludes fixture construction, imports, expected-output construction, verification, rendering, network, storage and providers. Actual algorithm allocations are timed; every completed output is verified outside timing.',
        constraints: [
          'Sizes 10, 10000 and 100000 are algorithm workloads; saved task/agenda/snapshot limits remain unchanged.',
          'For joins n applies to both input collections. Ranking snapshot counts are fixed small and recorded per case.',
          'At n=10 equal batches amortize clock overhead; the common call/output-slot loop is included on both sides.',
          'No benchmark workers run concurrently. Other machine activity is captured only by load averages, not controlled by this script.',
          'CPU profiles must be captured separately and are excluded from reported timings. These are microbenchmarks, not production/browser latency claims.',
          'Per-sample memory snapshots are outside timing. Algorithm allocations and automatic GC during each call are included; snapshots do not identify GC pauses or justify linear timing extrapolation.',
        ],
        script,
        benchmarkFingerprints,
        sourceDrift,
        sourceFingerprints: [...fingerprints.values()].sort(
          (a, b) =>
            a.file.localeCompare(b.file) || a.side.localeCompare(b.side),
        ),
        errors:
          results.reduce((sum, result) => sum + result.errors, 0) +
          sourceDrift.length,
        results,
      },
      null,
      2,
    ) + '\n',
  );
  if (sourceDrift.length || results.some((result) => result.errors))
    process.exitCode = 1;
}

if (isMainThread) await main();
else await workerMain();

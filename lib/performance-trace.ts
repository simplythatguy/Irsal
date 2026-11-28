import { AsyncLocalStorage } from 'node:async_hooks';

type Stage = 'auth' | 'sql' | 'sql_transaction' | 'json' | 'assets';
type Measurement = {
  calls: number;
  units: number;
  ms: number;
  failures: number;
};
type Trace = {
  kind: 'irsal.request-performance';
  route: string;
  method: string;
  status: number;
  ms: number;
  stages: Partial<Record<Stage, Measurement>>;
};
const traces = new AsyncLocalStorage<Trace>();

// Fixed labels keep IDs, slugs, search terms and credentials out of logs.
const routes = [
  ['/api/workspace', /^\/api\/workspace$/],
  ['/api/campaigns', /^\/api\/campaigns$/],
  ['/api/campaigns/:id', /^\/api\/campaigns\/[^/]+$/],
  ['/api/designs/:id/messages', /^\/api\/designs\/[^/]+\/messages$/],
  ['/api/generate/:id', /^\/api\/generate\/[^/]+$/],
  ['/api/events/:id/guests', /^\/api\/events\/[^/]+\/guests$/],
  ['/api/events/:id/plan', /^\/api\/events\/[^/]+\/plan$/],
] as const;

export function performanceSampleRate(value: unknown): number {
  if (typeof value !== 'string' || !value.trim()) return 0;
  const rate = Number(value);
  return Number.isFinite(rate) && rate >= 0 && rate <= 1 ? rate : 0;
}

export async function measureStage<T>(
  stage: Stage,
  operation: () => Promise<T>,
  units = 1,
): Promise<T> {
  const trace = traces.getStore();
  if (!trace) return operation();
  const measurement = (trace.stages[stage] ??= {
    calls: 0,
    units: 0,
    ms: 0,
    failures: 0,
  });
  measurement.calls++;
  measurement.units += units;
  const start = performance.now();
  try {
    return await operation();
  } catch (error) {
    measurement.failures++;
    throw error;
  } finally {
    measurement.ms += performance.now() - start;
  }
}

export async function traceRequest(
  request: Request,
  sampleRate: unknown,
  operation: () => Promise<Response>,
  emit: (trace: Trace) => void = (trace) => console.log(JSON.stringify(trace)),
): Promise<Response> {
  const rate = performanceSampleRate(sampleRate);
  if (!rate || Math.random() >= rate) return operation();
  const route = routes.find(([, pattern]) =>
    pattern.test(new URL(request.url).pathname),
  )?.[0];
  if (!route) return operation();
  const trace: Trace = {
    kind: 'irsal.request-performance',
    route,
    method: [
      'GET',
      'POST',
      'PUT',
      'PATCH',
      'DELETE',
      'HEAD',
      'OPTIONS',
    ].includes(request.method)
      ? request.method
      : 'OTHER',
    status: 500,
    ms: 0,
    stages: {},
  };
  const start = performance.now();
  return traces.run(trace, async () => {
    try {
      const response = await operation();
      trace.status = response.status;
      return response;
    } finally {
      trace.ms = Math.round((performance.now() - start) * 100) / 100;
      for (const stage of Object.values(trace.stages))
        stage.ms = Math.round(stage.ms * 100) / 100;
      // Observability must not change whether a save or read succeeds.
      try {
        emit(trace);
      } catch {
        // An unavailable log sink is not an application failure.
      }
    }
  });
}

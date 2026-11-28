# Loop complexity audit

15 October 2026. Baseline commit: `f729db84f6f41fad5c2c30798eb7e0a59eed781b`.

The audit covered first-party application code, hooks, components, tooling,
tests, inline JavaScript, and database migrations. The initial syntax census
parsed 817 tracked JavaScript and TypeScript files without parse errors.
Separate searches covered seven Python scripts, their Python test, 29 SQL
files, and the inline module in `public/quality-lab.html`.

The scanner now includes untracked source files and inline HTML scripts.
Its file counts can change while other work continues in this checkout.
It identifies syntactically repeated operations, including string methods.
Named callbacks, helper calls, SQL query plans, and runtime collection sizes
still require inspection. The scan is not a proof that every loop is optimal.

## Implemented changes

The bounds below describe worst-case collection work. Map and Set lookups
use their expected constant-time cost. String lengths remain separate from
the collection-size variables.

| Code | Input size | Before | After |
| --- | --- | --- | --- |
| [Latest metric snapshot](../lib/social-state.ts), `latestMetrics` | r snapshots | O(r log r) | O(r) for valid dates |
| [Monitoring snapshot selection](../lib/event-monitoring.ts), `monitoringMetric` | r snapshots | O(r log r) | O(r) for valid dates, through the shared helper |
| [Previous comparable post](../lib/event-monitoring.ts), `previousMonitoringPost` | p posts | O(p log p) | O(p) |
| [Metric-ranked posts](../components/studio/social-analytics.tsx) | p posts, at most r snapshots each | O(p log p × r log r) | O(pr + p log p) for valid dates |
| [Next task](../lib/event-planning.ts), `nextEventTask` | t tasks | O(t log t) | O(t) |
| [Agenda overlap IDs](../lib/event-planning.ts), `agendaOverlaps` | a agenda items | O(a²) | O(a log a) |
| [Settlement timer](../hooks/use-workspace.ts) | e events | O(e log e) | O(e) |
| [Sidebar team labels](../components/studio/event-navigation.tsx) | e events, t teams | O(et) | O(e + t) |
| [Chat activity placement](../components/studio/event-chat.tsx) | m messages, j runs | O(mj) | O(m + j) |
| [Calendar day grouping](../components/studio/social-calendar.tsx) | p posts, d days, k selected-day posts | O(dp + k log k) | O(p + d + k log k) |
| [Organization library joins and counts](../components/studio/library.tsx) | e events, g organizations | O(eg) | O(e + g) |
| [Workspace analytics grouping](../components/studio/workspace-pages.tsx) | e events, g organizations | O(eg) | O(e + g) |
| [Connection destinations](../components/studio/social-accounts.tsx) | a accounts, c connections | O(ac) | O(a + c) |
| [Organization revision merge](../components/studio/organization-manager.tsx) | g current, s locally saved organizations | O(gs) | O(g + s) |

Calendar months contain at most 31 days, so day grouping removes repeated
scans without changing the asymptotic order in p alone. The metric-ranked
posts and workspace analytics components are retained modules outside the
current `screen-modules.ts` mappings. Their changes do not establish an
improvement in an active navigation path.

Minimum and maximum selection now use constant auxiliary space. The
indexes for joins and grouping use linear extra space. Each index belongs
to its current component inputs. No private data enters a shared global cache.

Latest metrics retain the original stable-sort fallback when any timestamp
is invalid. That compatibility path remains O(r log r). First-input ties,
missing metrics, strict earlier-post comparison, local calendar dates, and
input arrays remain unchanged.

Agenda overlap detection sorts numeric intervals and tracks the farthest
end seen so far. The existing schema requires positive durations and unique
IDs. Adjacent intervals do not overlap. The returned Set retains input order.

## Measurements

The requested sizes are **10, 10,000, and 100,000 items** for every changed
calculation. Each completed value is the median milliseconds per call from
five alternating runs. At size 10, each run batches 100 calls on both sides.
For joins, n applies to both input collections. Metric ranking uses five
snapshots per post. Calendar grouping uses 31 local days.

| Calculation | Old O() | New O() | 10 items, old → new ms | 10,000 items, old → new ms | 100,000 items, old → new ms |
| --- | --- | --- | --- | --- | --- |
| Latest metric snapshot | O(n log n) | O(n) | 0.0043 → 0.0009 | 19.953 → 0.8479 | 274.414 → 19.134 |
| Monitoring metric | O(n log n) | O(n) | 0.0047 → 0.0010 | 20.011 → 0.8563 | 275.185 → 18.176 |
| Previous compatible post | O(n log n) | O(n) | 0.0054 → 0.0010 | 21.022 → 0.8472 | 293.560 → 19.113 |
| Next event task | O(n log n) | O(n) | 0.0010 → 0.0007 | 3.415 → 0.4198 | 42.324 → 9.200 |
| Agenda overlaps | O(n²) | O(n log n) | 0.0317 → 0.0014 | Timeout 10s → 3.768 | Timeout 10s → 55.903 |
| Chat run placement | O(MR) | O(M+R) | 0.0015 → 0.0009 | 277.795 → 1.580 | Timeout 10s → 36.566 |
| Calendar local-day grouping | O(DP + K log K) | O(P+D + K log K) | 0.0491 → 0.0029 | 47.103 → 1.899 | 663.220 → 29.402 |
| Metric-ranked posts | O(P log P * R log R) | O(PR + P log P) | 0.0583 → 0.0049 | 239.382 → 5.974 | 2,523.321 → 82.652 |
| Library organization joins and counts | O(EG) | O(E+G) | 0.0033 → 0.0015 | 1,212.662 → 2.268 | Timeout 10s → 79.239 |
| Workspace analytics groups | O(EG) | O(E+G) | 0.0018 → 0.0010 | 421.295 → 1.549 | Timeout 10s → 30.997 |
| Event team labels | O(ET) | O(E+T) | 0.0013 → 0.0013 | 104.992 → 0.7740 | Timeout 10s → 10.603 |
| Connection destinations | O(AC) | O(A+C) | 0.0026 → 0.0021 | 739.658 → 1.375 | Timeout 10s → 65.400 |
| Organization revision merge | O(GS) | O(G+S) | 0.0032 → 0.0014 | 81.438 → 1.379 | Timeout 10s → 18.840 |
| Next settlement timer | O(E log E) | O(E) | 0.0021 → 0.0014 | 1.449 → 0.6964 | 19.450 → 10.223 |

Timeout means one call was terminated at the 10-second wall-clock budget.
Its completion time is unknown. These values are not extrapolated.
All 8 timed-out calls belong to old implementations. The new
implementations completed at every size.

Every completed measured output was checked against an independent expected
result: **14,240 verified measured calls, zero output errors, zero source drift**.
Input construction, imports, expected-output construction, and assertions
are outside timing. Actual algorithm allocations remain inside timing.

The run uses Node v26.8.2, Apple M5 Pro, and 15 logical CPUs.
The one-minute load average was 3.23 before and
4.64 after. Other workspace tasks remained active.
Ranges and raw samples remain in the JSON, so small differences must not be
treated as established speedups.

The O() bounds come from source analysis. Runtime growth can also reflect
allocation, garbage collection, JIT compilation, and machine contention.
Calendar days and ranking snapshots are fixed in this workload, so their
full asymptotic order in post count alone remains unchanged.

Task sizes above 200, agenda sizes above 100, and snapshot counts above 365
are algorithm stress tests beyond existing application limits. No limit
changed. Component measurements execute extracted source calculations,
with React rendering and memo reuse excluded. The timer uses a fixed clock
and stubbed scheduling. Retained modules are identified in workload notes.
No result establishes page-load, production, or provider latency.

[The runner](../scripts/benchmark-loop-complexity.mjs) and
[component workloads](../scripts/loop-complexity-component-cases.mjs) reproduce
the measurements. The recorded run uses a frozen, ignored source snapshot
to avoid unrelated concurrent edits. Raw results, source hashes, and ranges
are in `work/loop-audit/requested-size-benchmark.json`. A separate CPU profile
in `work/loop-audit/helpers.cpuprofile` identifies repeated agenda parsing
and timestamp parsing in old comparators. The profiled run is excluded from
the timing table.

The repeatable commands are:

```sh
mkdir -p work/loop-audit
node scripts/audit-loop-complexity.mjs > work/loop-audit/current-census.json
node --experimental-strip-types scripts/benchmark-loop-complexity.mjs f729db84f6f41fad5c2c30798eb7e0a59eed781b > work/loop-audit/requested-size-benchmark.json
```

## Retained findings

- `lib/studio-agent-client.ts` reconstructs all journal runs on each new
  entry. Repeated recording can accumulate quadratic session work. An
  incremental reducer needs separate history, replay, and same-session tests.
- `lib/event-conversation.ts` accepts arbitrarily unsorted messages,
  incoming ID replacements, stable position ties, and bigint positions.
  A general linear merge cannot preserve that input contract. It remains sorted.
- `lib/generation-stream.ts` can rescan an incomplete accumulated line on
  each chunk. `lib/poster-taste.ts` repeats frequency scans in its legacy
  catalog path. Both belong to the protected generation subsystem and remain unchanged.
- The inventory trigger in `db/postgres/0017_event_payments.sql` recomputes
  guest and hold totals on guest updates. This requires a new migration
  with financial capacity, locking, and concurrent-admission checks.
  Existing checksummed migrations remain unchanged.
- `scripts/summarize-poster-taste.mjs` can aggregate case totals before its
  10,000 bootstrap draws. That removes repeated row scans while retaining
  case order and RNG draws. The offline calculation remains unchanged here.
- Offline annotation and evaluation queues use `shift()`. A cursor can avoid
  worst-case array relocation. Provider latency and engine behavior were not measured.
- `scripts/train-poster-preference.py` rereads test rows per family. The
  family count is currently bounded, so grouping would reduce repeated I/O.
- Near-duplicate corpus matching can produce quadratic output when every
  image matches every other image. Enumerating every pair requires that work.
  Frozen evaluation grouping remains unchanged.

Bounded retry loops, linear byte accumulation, ticket and question lookups
capped at 20, and output-proportional rendering remain unchanged.

## Verification

The focused checks passed:

- 89 Node tests across social state, monitoring, event workspace, social
  publishing, and workspace behavior. Four additional planning tests cover
  literal edge cases and 600 seeded task and agenda comparisons.
- 15 Playwright tests across Chat, voice, calendar grouping, account order,
  and organization revision handling. These run on an ignored frozen source
  snapshot with a separate Vite cache and local fixture data.
- Repository lint and both native and legacy TypeScript checks.
- Targeted lint and three benchmark-worker recovery checks. Independent
  source and benchmark reviews have no unresolved findings.

Build, browser-security, and bundle-budget checks passed for an earlier
combined checkout snapshot. The audit's application files remained stable
through final verification, but unrelated files continued to change.

Whole-repository unit and browser acceptance remains partial. An earlier
unit run encountered an event-title assertion while concurrent naming work
changed. That exact assertion passed afterward. A later focused run found
six organizer tests with an unmocked new `event-page-qr` dependency.
The broad browser run encountered missing Vite dependency files during
shared-server restarts and was interrupted. The isolated 15-test rerun passed.
These failures were not suppressed or presented as passing checks.

Logs, benchmark results, and source fingerprints are recorded in the ignored
`work/loop-audit/` artifacts. Concurrent landing, event naming, notification,
public-route, QR, and assistant work is outside this audit's implementation
and review. There was no deployment or paid provider test.

The work uses the T3 workflow router, pstack performance and benchmark
methods, Matt Pocock code review and diagnosis, repository TypeScript
guidance, Vercel React guidance, and pstack technical writing and unslop.

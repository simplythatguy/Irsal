# App recovery checkpoint — 11 October 2026

This work follows the redirection away from the concurrent landing rebuild. Its scope is Plan recovery and accurate Studio assistant guidance.

## Changes

- Plan save and saved-plan reload requests now belong to the exact event in the authenticated Studio session. Reopening Plan follows the pending request, keeps editing disabled until it settles, and adopts its returned revision before another save.
- Reloading a saved plan uses the shared destructive confirmation. Cancel keeps the draft; read failure keeps it editable. Loading and saving have distinct status labels.
- Late callbacks cannot clear a different draft, replace a newer cached revision, or repopulate a cleared session cache.
- Chat guidance recognizes the native Plan and Guests capabilities. It explicitly lacks tools to read or mutate those operational records, and cannot claim signup counts, automatic issue detection, RSVP emails or background automation. The typed tool catalog is unchanged.

## Evidence

The original component failed three focused recovery checks: editing during reload, and loss of a reopened draft following a late save or reload. Seven regressions now execute the production component callbacks and real session cache with deferred offline transport.

`node --experimental-strip-types --test tests/event-plan-recovery.test.mjs tests/event-operations.test.mjs tests/read-cache.test.mjs tests/cached-read-state.test.mjs tests/studio-agent.test.mjs tests/studio-agent-api.test.mjs` passed **43 tests**. These include isolated PostgreSQL-compatible API/store tests for ownership, revisions, public RSVP capacity, idempotency and guest records. Provider transport is mocked; the tests do not call live AI or social providers.

`npm run typecheck` and `npm run lint` passed.

An isolated Chromium fixture exercised slow save → leave Plan → reopen → next save at the returned revision; cancelled discard; slow reload across navigation; failed reload with retained notes; and explicit retry. The confirmation fits a 390px viewport in light and dark modes. The broader pre-change Plan/Guests fixture also passed budget editing, failed-save retry, CSV import/export, check-in and publication review. All browser API requests were simulated or rejected. This is browser UI evidence, not a fresh WorkOS-to-PostgreSQL integration run or live assistant behavior evaluation.

Browser reports and screenshots are retained under ignored `work/app-recovery-2026-10-11/`. The T3 preview timed out twice on snapshots, so verification used the repository's existing isolated browser workflow. One initial recovery script stopped on an ambiguous locator during dialog exit; scoped locators and waiting for dialog closure resolved that harness issue.

This task made no production migration, deployment, paid provider call or image-generation implementation change. Other sessions continue to modify the shared checkout, including app copy and generation configuration. Four of the ten generation files differ from the earlier landing-research snapshot (`poster-generation.ts`, `poster-prompt.ts` and both Wrangler configs); those files were outside this app-recovery edit scope. This checkpoint applies to the listed changes and verified source hashes in the evidence folder.

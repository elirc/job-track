# Verification record

The task-queue improvements were verified on September 8, 2026 in an isolated project copy using Node 22.16.0, npm 10.9.2, and committed server/client lockfiles. Dependencies were installed with `npm.cmd ci`. The test framework uses Node's built-in runner; no test-library dependency upgrade was required.

## Executed checks

After adding database isolation, the outbox schema, and a testable campaign router, two regression tests ran against the old business behavior. Both failed: the validation helper returned a truthy response object after HTTP 400, and campaign creation deleted local acceptance when the controlled queue was unavailable. This was not an unchanged-project baseline because the original project had no runnable test command.

The final suite passed nineteen tests with zero failures, cancellations, skips, or todo cases:

```powershell
npm.cmd test --prefix server -- --test-reporter=tap
npm.cmd run build --prefix client
```

The suite exercised real Express HTTP routes and real SQLite. Controlled queue objects modeled failure, acknowledgement loss after acceptance, and a fast worker projection. Tests covered atomic campaign acceptance, recipient normalization, failed intent staging, retryable dispatch, stable-ID reuse, preserving completed state, failure to mark dispatch after enqueue, transient versus terminal failure, atomic dead-letter intent, accepted requeue, requeue rollback, overlapping dispatch ticks, missing tracking rows, and offline dashboard visibility.

A separate persistence test wrote accepted work to a temporary SQLite file from one child process and read it from another. It verified campaign, pending tracking, and pending intent survived the process boundary. The resolved temporary path was checked before cleanup. This is stronger than an in-memory-only persistence claim, but it is not a production backup or migration test.

All server JavaScript files passed Node syntax checks. The React production build passed using Vite 6.4.1 from the lockfile and transformed 79 modules. It included the new pending-dispatch status and broker-unavailable notice. No live browser interaction was executed.

## Unavailable environment and remaining guarantees

No running Redis service was available. Docker's client was present, but its daemon connection was unavailable. Therefore actual BullMQ enqueue deduplication, retry scheduling, worker event ordering, Bull Board behavior, and full API/worker startup against Redis were not verified. The controlled queue tests are explicitly application-contract tests, not substitutes for broker integration evidence.

The processor remains a simulation and no real email was sent. Stable dispatch IDs and retained queue records do not establish exactly-once provider effects. Retained broker/outbox records need an operational cleanup policy. Worker projection failures are logged but do not yet have durable reconciliation. Repeated HTTP campaign submissions still create separate campaigns unless a future request-idempotency contract is added.

The new outbox table is created additively at startup. The delivery does not backfill old missing tracking rows, recover campaigns previously deleted by the old failure path, or migrate arbitrary historical data. API and worker must use the same database file. Authentication, tenant isolation, and protected Bull Board access remain proposed product work.

Only reviewed source, tests, environment examples, and documentation are delivered. Installed dependencies, generated assets, test databases, temporary logs, and verification caches remain outside the original project's change manifest.

## Re-check, 2026-10-06

Verified 2026-10-06 by reading the source (no install, Redis, or build in this pass): the suite still has 19 tests (`grep -c "^test(" server/test/*.cjs` gives 4 + 14 + 1). Two details the record above does not state: the `queueCalls` assertion in `server/test/campaigns.test.cjs:35` can no longer fail, because `createCampaignRouter` takes no queue (`server/src/routes/campaigns.js:6`); and the compose Redis runs without persistence (`docker-compose.yml:6`), so the "Redis loss" limit above applies to every Redis restart in local runs.

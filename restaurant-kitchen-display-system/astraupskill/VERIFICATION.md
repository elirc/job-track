# Verification record

The kitchen display improvements were verified on September 8, 2026 using an isolated copy of the project, Node 22.16.0, npm 10.9.2, and the existing server/client lockfiles. Dependencies were installed with `npm.cmd ci`. No dependency versions were added or upgraded for the tests; they use Node's built-in runner. Application databases, installed dependencies, and generated build output are excluded from the delivery manifest.

## Executed checks

After adding the application factory and explicit in-memory database option, the first regression run executed eleven tests against the existing business behavior. Three passed and eight failed. The failures reproduced explicit-false parsing, invalid boolean acceptance, partial-order aggregation, four mutation/audit rollback gaps, and the mixed global-86 aggregate case. This was not an unchanged-project baseline: the original project had no runnable test script, and the isolated test harness was added first.

After the business fixes, all eleven route/database tests passed. A separate startup test was then added to cover the actual server composition. The final run passed all twelve tests, with zero failures, cancellations, skips, or todo cases:

```powershell
npm.cmd test --prefix server -- --test-reporter=tap
npm.cmd run build --prefix client
```

The route tests used real local HTTP and real SQLite in memory. Four failure cases used a SQLite trigger to abort an audit insert, then compared table snapshots and checked that no change notification was emitted. Other cases covered correct parent readiness, global availability effects, existing creation rollback, invalid transitions, and foreign-key enforcement.

The startup test launched the real server entrypoint with a disposable memory database and an ephemeral port. It verified health and a Socket.IO polling handshake on that same server, then stopped only its child process. It did not establish a complete browser-to-server websocket user workflow.

The React production build passed with Vite 6.4.1 from the committed lockfile. It transformed 108 modules and produced the application assets. The two prompt-cancellation fixes and pending-timer cleanup were included in that build and reviewed in source. No live browser interaction or component interaction test was executed for those edits.

## Limits and follow-up evidence

The database tests do not prove normal file-database restart recovery or a schema migration on an existing user database. The delivered schema shape is unchanged; foreign-key enforcement is now explicit. Existing databases containing invalid historical relationships are not automatically repaired by this change.

The transactions protect mutation/audit consistency, but notification delivery after commit is not durable. The app has no intake idempotency key or authenticated restaurant ownership. Existing-state checks before several write transactions are not a demonstrated multi-process compare-and-set strategy. Lists remain unpaginated, and overlapping browser refreshes have further ordering scenarios to test.

The manual PowerShell and browser exercises in the trace chapter were not executed as part of this record. Proposed outbox, authentication, pagination, retry, and dialog improvements remain learner work. Use this record to distinguish a well-tested local teaching feature from a claim that every deployment and failure mode has been verified.

# Verification record

The live-chat changes were verified on September 8, 2026 in an isolated copy of the project. Verification used Node 22.16.0, npm 10.9.2, and locked server/client installs with `npm.cmd ci`. No new dependency versions were needed for the test framework; the suite uses Node's built-in runner and the application's existing Socket.IO packages.

## Executed checks

The original project had no test command. After adding the isolated database option and root integration-test command, six regression cases ran against the old socket behavior. All six failed, reproducing multi-tab presence loss, duplicate join notifications, sends without joining, identity switching on one connection, partial message writes after receipt failure, and tied-timestamp read overreach.

The final suite passed thirteen tests with zero failures, cancellations, skips, or todo cases:

```powershell
npm.cmd test -- --test-reporter=tap
npm.cmd run build --prefix client
```

The tests used real Socket.IO client/server connections over websocket transport on a local ephemeral port and a real SQLite in-memory database. They verified unique-user presence across tabs, idempotent repeat joins, connection identity consistency, room membership for events, rollback after an injected receipt-write failure, timestamp-tie ordering, malformed event handling, bounded text and attachment metadata, customer rejection from the agent notification room, successful agent subscription/reconnect, and a successful message with sender/reader receipts.

The successful-message test also checked that valid attachment metadata survived serialization and that broadcast and acknowledgement used the same committed message ID. It did not upload or read a physical file. The failure test used an actual SQLite trigger and checked both database state and absence of broadcast.

The React production build passed using Vite 6.4.1 from the committed lockfile, transforming 129 modules. The final build included stable room-ID subscriptions, reconnect handling, user-switch disconnect, typing cleanup, and joined-room guards for read/send timing. Those React effects were source-reviewed and built; no live browser interaction test or component timing test was executed.

## What remains outside this evidence

The suite hosts the actual socket module on a test HTTP server. It does not exercise the production Express entrypoint, REST session/history/search/upload routes, file persistence across process restart, upload cleanup, or a deployed environment. It does not establish cross-process presence or database migration behavior.

Connection-bound demo identity remains based on caller-controlled session data. Private-room authorization, trusted role assignment, authenticated REST access, and upload ownership are not implemented by these changes. Attachment metadata validation does not prove that the referenced file exists or is safe. Message sends still lack an idempotency key, and timestamp-only HTTP history pagination still has a boundary limitation.

The manual browser exercises, cursor redesign, idempotent sends, read-model optimization, and trusted-access capstone are learner work described in the course. They are not claimed as completed runtime features. Original delivery excludes installed dependencies, generated build output, test databases, and temporary verification artifacts; only reviewed source, tests, examples, and documentation are copied.

## Verified 2026-10-06

Source re-read against this record; the suite was not re-run (no dependencies are installed in this checkout). `grep -c "^test(" test/socket.test.cjs` now prints `14`: the thirteen above plus the read-through transaction-boundary case at `test/socket.test.cjs:196`, added by the later fix pass described in `03-WORKED-CHANGE.md`. That case cannot fail against the pre-fix handler in a single process; see the note in that chapter.

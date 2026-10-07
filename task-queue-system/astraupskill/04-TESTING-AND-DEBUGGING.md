# Test failure windows and inspect persistent state

The test suite separates local application guarantees from broker behavior. It uses actual Express routes and actual SQLite. Queue objects are controlled test implementations that can fail before acceptance, accept and then lose an acknowledgement, or simulate a fast worker. This makes the application's response to those outcomes deterministic; it does not replace a real BullMQ/Redis integration test.

## Which tests are regressions, and which are specifications

Two of the nineteen tests are true regressions: they were run against the old code and failed there (VERIFICATION): `validation failure returns null after writing the error response` and `campaign acceptance persists dispatch intent without waiting for Redis` (both in `server/test/campaigns.test.cjs`). The other seventeen were written alongside the new outbox, dispatcher and worker and describe the intended behavior; they never had an old implementation to fail against. The distinction matters for what a green test proves: a regression test proves a bug is gone; a specification test proves the code matches the author's understanding, which may share the author's blind spots. When you add a test, say which kind it is in its name or a comment.

## Run a focused scenario

```powershell
npm.cmd test --prefix server -- --test-name-pattern="validation"
npm.cmd test --prefix server -- --test-name-pattern="uncertain enqueue"
npm.cmd test --prefix server -- --test-name-pattern="fast completed"
npm.cmd test --prefix server -- --test-name-pattern="new process"
```

The [campaign tests](../server/test/campaigns.test.cjs) check helper control flow, HTTP 400 without writes, acceptance without waiting for a queue, and a dashboard response with local pending counts while Redis is unavailable. A correct response body is not enough; the tests inspect the durable rows that explain the response.

Review finding: one assertion in that file can no longer fail. `fakeQueue` only has `addBulk` (`server/test/campaigns.test.cjs:12`), and it is passed to `createCampaignRouter(fakeQueue)` (line 16), but `createCampaignRouter` takes no arguments (`server/src/routes/campaigns.js:6`) and the route never touches a queue. So `assert.equal(queueCalls, 0)` (line 35) passes whether or not the route would call Redis. It is left over from the old `addBulk` route. The row assertions on lines 36-38 carry the real proof. A test double that nothing can reach proves nothing.

## Understand the controlled queue

The test queue keeps a Map keyed by job ID. It can store an entry and then throw to model an acknowledgement lost after acceptance. On the next flush, the dispatcher must reuse the persisted ID. The Map should still contain one logical job. That checks stable-ID reuse in this application; verifying the broker's retention and duplicate-add semantics is a separate step.

Another controlled callback invokes the real worker projection functions before `add` returns. This tests whether the dispatcher can overwrite a newer completed status. It is a deterministic ordering test, not a timing lottery. There are no arbitrary sleeps in that scenario.

## Inject real database failures

SQLite triggers deliberately abort selected writes. One trigger fails a later recipient's outbox insert, so the campaign transaction must leave no parent, tracking rows, or intent. Another fails the dispatch-success mark after queue acceptance; the outbox stays pending and a later retry uses the same ID. Requeue and terminal-failure tests similarly verify rollback across their related rows.

Inspect state after the exception. If a test only expected an error, the old destructive or partial-write behavior might still pass. A useful failure test usually combines an outcome assertion, an unchanged-state assertion, and a check for any external action that should not have happened.

## Distinguish memory isolation from persistence

Most tests set `TASK_QUEUE_DB_PATH=:memory:` before importing the database. They assert that connection name before cleanup and close their own resources. The [persistence test](../server/test/persistence.test.cjs) instead creates a temporary directory, starts one child process to accept a campaign into a file database, then starts another process to read it. It verifies the campaign, pending tracking state, and outbox intent survived.

The temporary directory's resolved path is checked before cleanup. The test never points at the application's normal database. This is evidence of local file persistence across process boundaries, not evidence of production backup recovery, Redis durability, or schema migration of arbitrary old data.

## Diagnose an apparently stuck campaign

Start with the local tracking status. Pending means dispatch has not been acknowledged locally. Inspect the corresponding outbox row's attempt count, last error, and dispatched timestamp. Queued means dispatch was acknowledged while the job was still pending; active/retrying/completed/failed come from worker projection.

If Redis is unavailable, local pending work should remain visible. If Redis contains a job but SQLite is still pending, investigate the acknowledgement/dispatch-mark window. If a row is stuck at `queued` and its outbox row has `dispatched_at` set but Redis has no job with that ID, Redis probably restarted: the compose Redis has persistence off (`docker-compose.yml:6`), and the dispatcher only reads rows `WHERE dispatched_at IS NULL` (`server/src/lib/outbox.js:26`), so nothing will resend it. If the worker reports an unknown tracking row, verify that API and worker use the same absolute database file. Two memory databases or two different relative paths create unrelated state.

Finally, run the full suite and the React build after a focused change. A passing build does not verify browser polling races or user interaction. A passing controlled-queue test does not verify Redis retries or BullMQ event ordering. Report each boundary precisely and use the practice plan to choose the next integration test.

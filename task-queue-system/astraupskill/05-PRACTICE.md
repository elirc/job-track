# Practice toward independent reliability work

These are proposed learner extensions, not additional features already delivered. Use [the solution guide](06-SOLUTIONS-AND-REVIEW.md) after an initial attempt. Keep each change reviewable and state its failure behavior before implementation.

## 7. Bound the outbox and the broker history

`queue_outbox` (`server/src/lib/outbox.js`) keeps every dispatched row forever, and `stageQueueJob` sets `removeOnComplete: false, removeOnFail: false` so BullMQ keeps every job too. Add retention: delete or archive `queue_outbox` rows with `dispatched_at` older than N days, and give the queue a `removeOnComplete: { age: 24 * 3600, count: 1000 }` policy (see `server/src/queues/index.js` for the shape used elsewhere). Then argue, in writing, why an outbox row may be deleted only after the broker has acknowledged the job (`dispatched_at` set) and never before: the row *is* the retry intent, and deleting it before the ack turns a lost acknowledgement into a lost job. Test: a row with `dispatched_at = NULL` older than N days survives the cleanup; a dispatched one older than N days does not; the tracking rows are untouched.

## 1. Add an operator-facing dispatch detail view

Expose paginated pending outbox records with job ID, queue, created time, dispatch attempts, and a bounded error description. Avoid returning full email bodies or queue credentials in an operator list. Add a UI panel explaining the difference between pending dispatch and worker retrying.

Acceptance: invalid pagination is rejected, ordering has a unique tie-breaker, empty results are usable, and a controlled queue failure appears without hiding the campaign. Test the HTTP contract and one browser interaction. Explain which data is appropriate for an operator to see.

## 2. Run the real broker integration lab

Use an isolated Redis instance or namespace and a disposable SQLite file shared by API and worker. Create a campaign with `failRate: 0` and verify completion. Create another with `failRate: 1`, a small attempt budget, and short backoff; verify retrying, terminal failure, dead-letter persistence, and accepted requeue behavior.

Acceptance: correlate the same stable job ID across outbox, Redis, tracking row, and worker events. Stop and restart the API during pending dispatch and confirm recovery. Test a duplicate enqueue with the same retained ID. Record versions, commands, observed states, and cleanup. Do not flush or reuse an unrelated Redis database containing valuable work.

## 3. Add idempotent campaign creation

The current outbox makes dispatch retries stable, but two HTTP submissions still create two campaigns. Introduce a caller request key with a clearly defined scope and normalized payload comparison.

Acceptance: matching retries return the original campaign without additional recipients or intent; changed subject/body/recipients under the same key conflict; concurrent submissions cannot create duplicate accepted requests. Decide whether recipient order is meaningful and whether address case normalization is part of identity. Use a database unique constraint as the final authority.

## 4. Reconcile missed worker projections

A worker can finish processing while the later SQLite projection write fails. The current event wrapper logs that failure; it does not durably replay the projection. Design a reconciliation path that compares local nonterminal jobs with retained broker state and repairs known outcomes without inventing completion.

Acceptance: simulate a failed projection, restart the reconciler, and verify eventual agreement. Handle a job missing from Redis explicitly. Bound the scan and record its progress. Explain why an absent broker record is not automatically proof that the work never ran.

## 5. Design safe retention and cleanup

Outbox job options retain completed and failed Redis records so uncertain dispatch retries can find their stable IDs. This avoids an early-removal window but grows storage. Design a retention policy tied to acknowledged dispatch, business history needs, and the maximum supported recovery window.

Acceptance: cleanup cannot remove evidence required by a pending or uncertain dispatch; history remains available to operators; retained payloads have a justified lifetime; cleanup is observable and can be stopped safely. Test the boundary between a dispatched record eligible for cleanup and one still awaiting reconciliation. Include the effect of Redis loss in your stated guarantees.

## 6. Harden the product boundary

Add authenticated operator access to campaign creation, dashboard reads, requeue, and Bull Board. Define rate/volume limits and a trusted provider interface if you replace the simulation with a real sender. Provider-side idempotency and message-delivery semantics need their own design; the queue outbox alone does not solve them.

Acceptance: unauthorized callers cannot create work or inspect recipient data; operator actions have an audit trail; one tenant cannot see another's campaigns; a simulated provider acknowledgement loss does not silently become a claim of exactly-once delivery. Keep provider tests isolated and use explicit sandbox credentials only when authorized.

Finish with a reviewer note: accepted behavior, transaction boundaries, retry scopes, test evidence, operational cost, and remaining deployment requirements. Those are the habits this project is meant to teach beyond basic endpoint construction.

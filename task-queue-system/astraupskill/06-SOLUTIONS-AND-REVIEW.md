# Solution reasoning and review criteria

Use this chapter after attempting the practice tasks. The goal is to explain why a design survives a particular failure window, not to collect reliability terminology. A solution that says “we use an outbox” without defining its IDs, retention, and recovery behavior is unfinished.

## What "pending" actually means in the row

Before reviewing a detail view, read the dispatcher that owns the transition, `server/src/lib/outbox.js:33-41`. The tracking row moves to `queued` only `WHERE ... status = 'pending'`, which is why a worker that already reported `active` or `completed` is not overwritten by a late acknowledgement.

```js
          await queue.add(row.job_name, JSON.parse(row.payload_json), JSON.parse(row.options_json));
          db.transaction(() => {
            const now = new Date().toISOString();
            db.prepare(`UPDATE queue_outbox SET dispatched_at = ?, dispatch_attempts = dispatch_attempts + 1, last_error = NULL
              WHERE id = ? AND dispatched_at IS NULL`).run(now, row.id);
            // A fast worker may already be active/completed before add() returns.
            db.prepare(`UPDATE campaign_jobs SET status = 'queued', updated_at = ?
              WHERE queue_job_id = ? AND status = 'pending'`).run(now, row.id);
          })();
```

## Dispatch visibility

A useful detail view selects only the fields needed to diagnose pending work: stable ID, queue, job name, creation time, attempt count, and a bounded error. The payload may contain recipient addresses and message bodies; do not expose it automatically merely because it is stored in the same row.

Paginate with a stable ordering such as creation time plus ID. Show pending as acceptance awaiting dispatch acknowledgement, and distinguish it from a worker retry after execution began. Test a database-backed response with a controlled failure and verify the UI labels match the actual status rather than assuming every accepted campaign is already in Redis.

## Broker integration

Use a disposable broker environment and record exactly which queue names or namespace belong to the test. Verify normal success first, then force deterministic worker failure with the simulation's failRate. Compare one job's ID and lifecycle across SQLite, Redis, and worker logs.

For the uncertain-acknowledgement scenario, the crucial assertion is whether re-adding the same retained job ID creates another logical job. Also test what happens if the record is removed before retry. This exposes the retention assumption behind deduplication. Do not label a controlled Map-based test proof of broker semantics; it proves only that the application reuses the intended key.

## Campaign request idempotency

A campaign request key belongs to a business request scope, such as authenticated tenant plus caller key. Store the key with normalized input identity in the same transaction as campaign acceptance. Matching retries return the original campaign. A changed subject, body, recipient set, or meaningful option should produce a conflict under the same key.

Normalization needs a product decision. Recipient addresses are currently trimmed and lowercased for deduplication. If recipient ordering is irrelevant, compare a canonical ordering; if repeated addresses represent distinct intended deliveries, deduplication itself must be reconsidered. A hash is only a compact representation of your chosen canonical input, not a substitute for defining equivalence.

## Projection reconciliation

A local nonterminal job may correspond to completed, failed, still-running, or missing broker state. Reconciliation should query by the persisted job ID and apply only supported transitions. Preserve error/result evidence when available. If the broker record is missing, record an unknown or investigation-needed outcome rather than inventing failure or success.

Use bounded scans and a progress marker so a large history does not block ordinary requests. Make repeated reconciliation safe. Test interruption midway through a batch and a repeated pass over already-reconciled rows. Explain how this mechanism interacts with broker retention: deleting outcome evidence too early makes reliable repair impossible.

## Retention policy

The delivery retains queue records for stable-ID reuse and keeps dispatched outbox rows as evidence. That is understandable for a teaching project but not an unlimited production storage policy. Define a recovery window and decide which records remain necessary until every uncertain outcome has been resolved.

A cleanup job should select eligible records from explicit state, avoid pending intent, and leave enough business history for support and audit needs. Test the boundary conditions. “Older than seven days” is not automatically safe if an old pending dispatch or unresolved reconciliation still depends on the record. Include backups and Redis persistence assumptions in the design review: the bundled Redis has persistence off (`docker-compose.yml:6`), so a restart drops dispatched-but-unfinished jobs while their outbox rows already count as dispatched.

## Trusted operations and real providers

If a real sender replaces the simulation, an enqueue ID does not automatically become a provider idempotency key. A provider can accept a send while its response is lost, just as Redis can accept a job. Define the provider's supported request key, outcome lookup, retry classification, and delivery semantics.

Authentication and authorization must protect both the application endpoints and Bull Board. A hidden navigation link or CORS origin does not restrict a determined HTTP client. Scope campaign data to the trusted identity, and record who requested a requeue. Test attempts to cross that scope through every read and write path.

## Mid-level review checklist

Be ready to answer: what does acceptance mean, what commits together, which IDs survive retries, which actor may advance each status, what happens after a lost acknowledgement, how storage is bounded, and which tests support each claim? A strong review includes the unavailable environments and a concrete next verification step. It does not imply exactly-once delivery from a passing unit test or a successful local build.

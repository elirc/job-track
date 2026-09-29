# Concepts: accepting work is different from executing it

## The dual-write failure window

The old flow inserted a campaign, added jobs to Redis, and then inserted the tracking rows. If the worker ran quickly, it could update a job that had no tracking row yet. If the final database insert failed, the API deleted the campaign even though Redis might already contain jobs. An error response could therefore leave remote work with no reliable local explanation.

You cannot repair that by putting an awaited Redis call inside a synchronous SQLite transaction. The two systems have separate commit mechanisms. Holding a database lock while waiting for the network would also make availability worse without creating a distributed atomic commit.

## Persist intent before sending it

An outbox is a table containing work that must be dispatched. The campaign, tracking rows, and outbox entries commit in one local transaction. If that transaction fails, none of them are accepted. If it succeeds, the application has a durable record of what it must eventually ask Redis to do.

The dispatcher can then retry network delivery independently. Its state is:

```text
pending intent -> queue add attempted -> dispatch marked successful
       ^                 |
       |                 +-- error or uncertain result: keep intent
       +-----------------+
```

The API's 201 response means the campaign was created locally with pending dispatch. It does not promise that a worker has already started. The UI now uses that same vocabulary so a Redis outage is visible as pending work rather than a vanished campaign.

## Stable IDs handle uncertain acknowledgements

Suppose Redis accepts a job but the response is lost. The dispatcher cannot distinguish that from a failure before acceptance. Retrying with a new job ID can create duplicate logical work. Retrying with the same persisted ID lets a broker that retains that ID recognize the duplicate enqueue.

The outbox stores an opaque UUID job ID and reuses it. Per-job options retain completed and failed queue records instead of automatically removing them, because premature removal can destroy the deduplication evidence before an uncertain dispatch is reconciled. This has a storage cost and requires a deliberate cleanup policy.

This is not exactly-once email delivery. Redis loss, manual job removal, retrying a provider call after its acknowledgement is lost, and repeated campaign submissions are separate failure cases. The tests use controlled queue responses to verify stable-ID reuse; actual BullMQ/Redis behavior still needs the broker integration exercise in this environment.

## Do not overwrite a faster observer

A worker can complete between queue acceptance and the dispatcher's database update. An unconditional `status = 'queued'` would move completed work backward. The dispatcher changes only rows still pending. The test simulates a worker marking the row active and completed during `add`, then verifies the later dispatcher acknowledgement preserves completed.

This is a small conditional-write pattern with broad CRUD value. Whenever two actors update a shared state machine, ask whether a delayed result can overwrite a newer state. A status enum alone does not prevent that race.

## Separate attempts, executions, and requests

A campaign is a business request. A job ID is one execution lifecycle for one recipient. BullMQ attempts are retries within that lifecycle. Requeueing a dead letter creates another lifecycle with a new ID while preserving the original failed row. Those distinctions explain why job counts can exceed original recipient counts after requeues.

Terminal failure means the attempt budget is exhausted. The projection writes failure state, a dead-letter payload snapshot, and dispatch intent for the dead-letter queue together. An operator can inspect the SQLite record even if Redis is unavailable.

## A truthy response object is not validated data

The old validation helper returned the Express response object after writing 400. Callers checked `if (!data) return`, so the truthy response object let execution continue as though validation succeeded. The repaired helper writes the response and returns null. This is a control-flow contract: helper return values matter as much as response status codes, and the regression tests both.

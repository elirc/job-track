# Map the processes and the durable records

Start with [server.js](../server/src/server.js) and [emailWorker.js](../server/src/workers/emailWorker.js). They run in separate processes. Each process imports its own SQLite connection and Redis client. The connections can share one database file and one broker, but they do not share JavaScript objects or module caches across processes. Both processes also start an outbox dispatcher (`server/src/server.js:18`, `server/src/workers/emailWorker.js:9`). The `running` guard in `server/src/lib/outbox.js:20` is a per-process variable, so the two loops can add the same row at once; only the stable `jobId` stops that from becoming two BullMQ jobs.

## Follow a campaign through the files

| File | Responsibility | Reading question |
| --- | --- | --- |
| [Validation](../server/src/lib/validation.js) | Request schemas and response helper | Does invalid input stop execution after the 400 response? |
| [Campaign routes](../server/src/routes/campaigns.js) | HTTP creation and paginated reads | What does 201 promise now? |
| [Campaign commands](../server/src/lib/campaignCommands.js) | Atomic campaign/requeue acceptance | Which records exist before dispatch is possible? |
| [Outbox](../server/src/lib/outbox.js) | Durable dispatch intent and delivery loop | What survives an uncertain queue result? |
| [Job projection](../server/src/workers/jobProjection.js) | Worker state and terminal failure records | Which attempt becomes a dead letter? |
| [Queue configuration](../server/src/queues/index.js) | BullMQ queue names and defaults | Which per-job options override retention defaults? |
| [Dashboard routes](../server/src/routes/dashboard.js) | Local status plus bounded broker reads | Can an unavailable broker hide accepted local work? |
| [React dashboard](../client/src/App.jsx) | Campaign form and operator views | Can a user distinguish pending from queued? |

`persistCampaign` receives validated input, normalizes recipient addresses, and removes duplicate recipients. It allocates the campaign ID and one stable job ID per recipient. Inside one SQLite transaction it inserts the campaign, each pending tracking row, and each outbox record. Only after that transaction succeeds does the route return the created campaign.

## Understand the four record types

[The database schema](../server/src/db/database.js) now contains these related concepts:

| Record | Meaning |
| --- | --- |
| `campaigns` | The accepted business request and its original recipient count |
| `campaign_jobs` | A tracked execution identity with status, attempts, error, and result |
| `queue_outbox` | A durable instruction to add a specific job to a specific queue |
| `dead_letters` | A terminal failure snapshot that an operator can inspect and requeue |

A requeue creates a new execution identity. Therefore a campaign can eventually have more job rows than its original recipient count. Preserve the failed row as history instead of resetting it in place and erasing the previous attempt lifecycle.

The outbox stores job data and options before any broker call. Its dispatcher reads pending rows, calls the appropriate queue's `add`, and marks successful dispatch afterward. Marking the tracking row queued uses `WHERE status = 'pending'`: a worker may already have moved the row to active or completed while the dispatcher was awaiting the queue response.

## Follow failure and recovery

The [worker projection module](../server/src/workers/jobProjection.js) verifies that a tracking row exists before processing and records active/completed/failed outcomes. A transient failure becomes retrying. A terminal failure stores the failed status, dead-letter snapshot, and dead-letter dispatch intent in one transaction. A separate queue failure cannot erase that operator record.

`requeueDeadLetter` reads the unresolved failure inside an immediate transaction, creates a new pending tracking row and outbox intent, then marks the old dead letter resolved. Here resolved means a requeue request has been durably accepted, not that the replacement job has succeeded.

## Locate the evidence

[Campaign tests](../server/test/campaigns.test.cjs) exercise HTTP validation, offline acceptance, and local dashboard visibility. [Outbox tests](../server/test/outbox.test.cjs) use real SQLite and controlled queue behavior to test failure windows. [Persistence tests](../server/test/persistence.test.cjs) open the same temporary database from separate processes. The email simulation in [emailProcessor.js](../server/src/workers/emailProcessor.js) remains separate from those deterministic tests.

Draw the path from request to outbox to Redis to worker to projection. Mark every place where an await or process boundary occurs. Those points tell you where a database transaction stops protecting the whole operation and where retry or reconciliation rules must take over.

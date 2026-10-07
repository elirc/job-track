# Task Queue System - Architecture Deep Dive

This document explains how the BullMQ + Redis project works, why each subsystem exists, and how a junior developer can build the same system from scratch.

Read the current [durable dispatch course](astraupskill/README.md) for worked repairs, executed verification, detailed examples, and progressive exercises. The email processor remains a simulation.

## 1. Product Goal

Provide a realistic async-processing app (bulk email sender) with:
- queue-based background processing
- retries + backoff
- dead-letter handling for terminal failures
- requeue operations
- operator dashboard for queue/job state

## 2. Core Architecture

## 2.1 Runtime components
- API server (`server/src/server.js`)
  - accepts campaign requests
  - commits campaign, tracking rows and outbox intent to SQLite (no Redis call in the request path)
  - runs an outbox dispatcher loop that adds pending intents to Redis (`server/src/server.js:17-18`)
  - exposes dashboard APIs and Bull Board
- Worker (`server/src/worker.js`, `server/src/workers/emailWorker.js`)
  - consumes `email-jobs` (the only BullMQ `Worker`, `emailWorker.js:11`)
  - runs a second outbox dispatcher (`emailWorker.js:9`)
  - updates job status in SQLite via `server/src/workers/jobProjection.js`
  - records terminal failures in `dead_letters` plus a dead-letter outbox intent; nothing consumes `dead-letter-jobs`, it is an inspection queue for Bull Board
- Redis
  - stores queue internals and scheduling state
- SQLite
  - stores business-level audit trail and dashboard state
- React dashboard (`client/src/App.jsx`)
  - sends campaigns
  - monitors processing lifecycle
  - triggers dead-letter requeue

## 2.2 Why both Redis and SQLite
- Redis stores broker scheduling and execution state; durability depends on its configuration.
- SQLite is the reporting system (durable business history).

You should not depend on Redis alone for historical dashboards, because completed/failed jobs may be cleaned up or rotated.

## 3. Data Model

Tables (`server/src/db/database.js`):
- `campaigns`
  - one user action to send bulk emails
- `campaign_jobs`
  - one row per recipient/job
  - stores attempts/status/error/result
- `queue_outbox`
  - persisted job IDs, payload/options, dispatch attempts and acknowledgement state
- `dead_letters`
  - terminal failures only
  - includes payload snapshot for safe requeue

Why payload snapshot in dead letters:
- if campaign payload format changes later, requeue still has complete original context

## 4. Queue Design

Queues (`server/src/queues/index.js`):
- `email-jobs`
- `dead-letter-jobs`

Default options on email queue (`server/src/queues/index.js:12-26`):
- `attempts: 4`
- exponential backoff (2000 ms)
- retention: completed jobs 1 h / 5000, failed jobs 24 h / 5000

These defaults apply only to jobs added without their own options. Every job in this app is added by the outbox dispatcher with the options persisted by `stageQueueJob` (`server/src/lib/outbox.js:5-9`): per-campaign `attempts`/`backoff` and `removeOnComplete: false, removeOnFail: false`. Per-job options win, so the queue-level retention never runs and Redis keeps every completed and failed job until a cleanup policy is added (see `astraupskill/05-PRACTICE.md` task 7).

## 5. Campaign Creation Flow

Files: `server/src/routes/campaigns.js`, `server/src/lib/campaignCommands.js`, `server/src/lib/outbox.js`.

1. Validate the HTTP request and stop after a failed parse.
2. Normalize and deduplicate recipients.
3. Commit the campaign, pending tracking rows and outbox entries together.
4. Return 201 with pending dispatch status.
5. Background dispatch sends the persisted payload/options using the same stable job ID on retries.
6. Mark dispatch acknowledged; change only still-pending tracking rows to queued.

A queue failure preserves intent instead of deleting the campaign. If the queue accepts a job but its acknowledgement is lost, retry reuses its ID. Outbox job options retain completed/failed broker records to preserve deduplication evidence, so cleanup requires an explicit policy. This does not guarantee exactly-once provider side effects.

## 6. Worker + Retry + DLQ Flow

Files: `server/src/workers/emailWorker.js` (event wiring, lines 25-27) and `server/src/workers/jobProjection.js` (status writes, lines 9-35)

Worker event handling:
- `active` -> mark `campaign_jobs.status = active`
- `completed` -> status completed + persist result payload
- `failed` ->
  - if attempts remain: status `retrying`
  - if attempts exhausted: commit status `failed`, the `dead_letters` record and dead-letter outbox intent together; dispatch to Redis later

Important BullMQ nuance:
- `failed` event fires for each failed attempt.
- You must detect terminal failure (`attemptsMade >= maxAttempts`) before moving to DLQ.

## 7. Dead Letter Requeue

Files: `server/src/routes/dashboard.js:134-144` (HTTP) and `requeueDeadLetter` in `server/src/lib/campaignCommands.js:37-50` (transaction)

Endpoint: `POST /api/dashboard/dead-letters/:id/requeue`

Steps:
1. Load unresolved dead-letter row.
2. Parse saved payload snapshot.
3. In one immediate transaction, create a fresh pending job ID, tracking row and outbox intent.
4. Mark the dead letter resolved in that same transaction; failure rolls everything back.
5. Dispatch the new job later. Resolved means requeue accepted, not replacement execution completed.

Why new job id matters:
- preserves immutable history
- avoids reusing failed execution identity

## 8. Monitoring APIs and Views

### API summary endpoint
`GET /api/dashboard/summary`
Combines:
- DB grouped statuses including pending dispatch
- BullMQ queue counts
- campaign total
- unresolved dead-letter count

### Recent jobs / dead letters
Used to populate operator tables with actionable context.

### Bull Board
Mounted at `/admin/queues`.
Gives low-level queue internals useful for diagnosing stuck or delayed jobs.

## 9. Frontend Dashboard Design

File: `client/src/App.jsx`

Patterns:
- one polling loop (`setInterval`) every 5s
- all panels fetched together with `Promise.all`
- campaign form allows test-tuning (`failRate`, `maxAttempts`, `backoffMs`)
- dead-letter table includes per-row requeue action

Why polling was chosen:
- simpler than websocket streaming
- still good enough for operator visibility at this project scale

## 10. Build-From-Scratch Plan (Junior-Friendly)

1. Create Express server + health route.
2. Add Redis connection and BullMQ queue.
3. Add worker that logs job execution.
4. Add SQLite schema for campaigns/jobs.
5. Build campaign acceptance that commits tracking rows and outbox intent.
6. Add dispatch with stable queue job IDs and failure recovery.
7. Add worker event listeners and DB status updates.
8. Add retry/backoff options.
9. Add dead-letter queue + table and terminal-failure writes.
10. Add requeue endpoint.
11. Build dashboard read APIs.
12. Build React UI panels and form.
13. Add polling + error states.
14. Add Bull Board integration.

## 11. End-to-End Example

Campaign with 3 recipients:
1. User submits campaign.
2. API accepts 3 pending jobs/outbox entries; the dispatcher later adds them to `email-jobs`.
3. Worker processes each:
   - Recipient A succeeds immediately.
   - Recipient B fails twice then succeeds.
   - Recipient C fails 4 times -> terminal failure.
4. Recipient C gets a durable dead-letter row plus dispatch intent; the broker entry follows.
5. Operator clicks requeue.
6. New job for recipient C is created and tracked independently.

## 12. Operational Notes

- Redis must be running before queue operations.
- Health endpoint is timeout-protected so API does not hang when Redis is down.
- If Redis is down:
  - dashboard DB reads still work
  - accepted work remains pending and dispatch retries after readiness returns
  - queue-native status is explicitly unavailable while local counts remain visible
- The bundled Redis runs with persistence off (`docker-compose.yml:6`: `--save "" --appendonly no`). If it restarts after a job was dispatched but before the worker finished, the job is gone from Redis, yet its outbox row already has `dispatched_at` set and is never selected again (`server/src/lib/outbox.js:26`). The tracking row stays `queued` forever. The outbox protects the SQLite-to-Redis hop, not Redis data loss; recovering this needs reconciliation (`astraupskill/05-PRACTICE.md` task 4).
- API and worker each run a dispatcher, and the `running` guard (`server/src/lib/outbox.js:20`) is per process. Both can add the same row at the same time; only the stable `jobId` keeps that to one BullMQ job.

## 13. Common Mistakes to Avoid

- not persisting queue job ids -> impossible to correlate events
- moving to DLQ on any failed attempt (instead of terminal failure only)
- forgetting to mark dead-letter row resolved after requeue
- relying only on BullMQ storage for historical analytics

## 14. File Map to Study

Backend:
- `server/src/server.js`
- `server/src/queues/index.js`
- `server/src/routes/campaigns.js`
- `server/src/routes/dashboard.js`
- `server/src/workers/emailWorker.js`
- `server/src/workers/emailProcessor.js`
- `server/src/workers/jobProjection.js`
- `server/src/lib/campaignCommands.js`
- `server/src/lib/outbox.js`
- `server/src/lib/validation.js`
- `server/src/db/database.js`

Frontend:
- `client/src/App.jsx`
- `client/src/components/StatCard.jsx`
- `client/src/lib/api.js`
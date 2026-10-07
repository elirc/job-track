# Task Queue / Background Job System

A JavaScript teaching app that demonstrates async job processing with **BullMQ + Redis** using a simulated bulk-email workflow. No real SMTP provider is contacted.

Start the detailed [durable dispatch and CRUD upskilling course](astraupskill/README.md) for source walkthroughs, worked changes, failure tests, examples, exercises, and review guidance.

## Features
- Bulk campaign acceptance (`N` normalized recipients -> `N` pending tracking rows and dispatch intents)
- BullMQ worker with configurable concurrency
- Retry logic with exponential backoff
- Dead-letter queue for terminal failures
- Dead-letter requeue action
- Monitoring dashboard (React UI)
- Bull Board admin dashboard (`/admin/queues`)

## Stack
- Frontend: React + Vite
- Backend: Express + BullMQ + ioredis + SQLite (`better-sqlite3`)
- Queue broker: Redis

## Queue workflow
1. Create a campaign through API/UI.
2. Commit campaign, pending tracking rows and queue-outbox intent in one SQLite transaction.
3. A dispatcher adds jobs to Redis with their persisted stable IDs, then acknowledges dispatch locally.
4. The worker runs the simulated processor; failures retry according to attempts/backoff.
5. Terminal failure commits failed status, a dead-letter record and dead-letter dispatch intent together.
6. Requeue accepts a new execution/dispatch intent while preserving the original failed history.

A 201 creation response means local acceptance, not completed broker dispatch. Pending work remains visible during Redis outages. Per-outbox-job options retain broker records for uncertain-dispatch deduplication; plan cleanup and reconciliation before production use.

## Local setup
1. Run Redis on `127.0.0.1:6379`, either your own install or `npm run redis:up` (starts `redis:7-alpine` from `docker-compose.yml` with persistence disabled; `npm run redis:down` stops it).
2. Install dependencies:

```bash
npm ci
npm run install:all
```

3. Start API, worker, and frontend:

```bash
npm run dev
```

- API: `http://localhost:4100`
- Frontend: `http://localhost:5175`
- Bull Board: `http://localhost:4100/admin/queues`

## Environment
Server env file: `server/.env`

```env
PORT=4100
CLIENT_ORIGIN=http://localhost:5175
REDIS_HOST=127.0.0.1
REDIS_PORT=6379
REDIS_PASSWORD=
REDIS_DB=0
WORKER_CONCURRENCY=8
```

Client env file: `client/.env` (optional)

```env
VITE_API_URL=http://localhost:4100/api
```

## Key API routes
- `POST /api/campaigns` accept a campaign and durable dispatch intent
- `GET /api/campaigns` list campaigns with status totals
- `GET /api/campaigns/:campaignId/jobs` list jobs for one campaign
- `GET /api/dashboard/summary` queue + DB summary stats
- `GET /api/dashboard/recent-jobs` latest job activity
- `GET /api/dashboard/dead-letters` dead-letter entries
- `POST /api/dashboard/dead-letters/:id/requeue` requeue dead-letter job

## Checks and current limits

Run `npm test` after both packages are installed, then `npm run build`. The nineteen tests use real HTTP/SQLite, controlled queue responses, and a temporary SQLite file reopened in a new process. Redis was unavailable during this verification, so actual BullMQ execution and the live browser remain unverified.

API and worker must use the same SQLite file. The optional `TASK_QUEUE_DB_PATH` override should be the same absolute path in both processes. The default remains `server/data/queue-system.db`; separate in-memory connections are only for isolated tests.

The dashboard distinguishes pending dispatch from queued execution and returns local counts even when broker status is unavailable. The outbox table is added at startup without rewriting existing tables; it does not recover historical orphan work. Authentication, campaign-request idempotency, projection reconciliation, and bounded retention remain explicit course extensions.

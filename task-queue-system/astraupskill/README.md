# Task queue: reliable CRUD across a database and a broker

This project teaches a common mid-level problem: one user action must update your database and ask another system to do work. The app accepts a campaign, creates one simulated email job per normalized recipient, tracks attempts, records terminal failures, and lets an operator requeue them. SQLite stores business records; BullMQ and Redis schedule execution; React displays the result.

The processor is a simulation. It waits for an artificial delay and chooses success or failure from a configured probability. It does not contact an SMTP provider or send real email. That makes the project useful for practicing retries without affecting other people.

The central learning goal is to distinguish accepting work, dispatching it, executing it, and observing its result. Those are separate states. A database commit cannot atomically include an arbitrary Redis call, and a missing acknowledgement does not prove the remote action failed.

## Prerequisites

This is the hardest course in the job-track set. Do `restaurant-kitchen-display-system` first (single-database transactions, the outbox idea in one process), and be comfortable with `db.transaction` in better-sqlite3, HTTP status semantics (400/409/503), and React effects with cleanup. Node 22 (`.nvmrc`).

## Course route

| Chapter | Produce this evidence |
| --- | --- |
| [Codebase map](01-CODEBASE-MAP.md) | A diagram with the API process, worker process, SQLite file, and Redis |
| [Concepts](02-CONCEPTS.md) | Explain dispatch intent, stable IDs, retries, and execution history |
| [Worked repair](03-WORKED-CHANGE.md) | Describe the failure windows before and after the change |
| [Testing and debugging](04-TESTING-AND-DEBUGGING.md) | Reproduce a controlled failure and inspect durable state |
| [Practice](05-PRACTICE.md) | Implement progressive reliability and CRUD improvements |
| [Solutions and review](06-SOLUTIONS-AND-REVIEW.md) | Defend your design and identify missing guarantees |
| [Trace lab](07-TRACE-LAB.md) | Follow accepted work through pending, dispatch, execution, and requeue |
| [Verification](VERIFICATION.md) | Separate actual test evidence from proposed broker/browser checks |

## Reproduce the development setup

Use Node 22 and the committed lockfiles. From the root:

```powershell
npm.cmd ci
npm.cmd run install:all
npm.cmd test
npm.cmd run build
```

The test command does not require Redis. It uses real HTTP and SQLite with controlled queue responses, plus a temporary file database reopened by a separate process. To run the full application, start a disposable Redis service using your normal development setup, then run `npm.cmd run dev`. The root script starts API, worker, and browser processes. Defaults are API port 4100, browser port 5175, and Redis port 6379.

API and worker must point to the same SQLite file. The default path is `server/data/queue-system.db`. If you override `TASK_QUEUE_DB_PATH`, use the same absolute file path in both processes. A separate `:memory:` connection in each process would create two unrelated databases; memory mode is intended for isolated tests, not a multi-process demo.

## Running the Redis half

The tests need no Redis. The application (`npm run dev`: API, worker, client) does. Start a disposable one:

```powershell
npm run redis:up      # docker compose up -d redis  (redis:7-alpine on 6379, no persistence)
npm run redis:down
```

**No Docker on Windows?** Two realistic alternatives: Redis under WSL2 (`wsl sudo apt install redis-server && wsl redis-server --port 6379`), or [Memurai](https://www.memurai.com/) (a native Windows Redis-compatible server; the free Developer edition is enough). Either way the API and worker connect to `127.0.0.1:6379` by default.
Non-Windows shells (macOS, Linux, WSL): the same commands without the `.cmd` suffix:

```bash
npm ci
npm run install:all
npm test
npm run build
```

## What the delivery changes

Campaign acceptance now commits the campaign, tracking rows, and dispatch records together before returning 201. A background dispatcher sends pending records to Redis with stable job IDs. Queue failures leave intent available for retry. Requeues and terminal dead-letter notifications use the same pattern. A fast worker's active/completed state is not overwritten by a late dispatch acknowledgement. The dashboard shows pending dispatch separately and keeps local counts visible when broker status is unavailable.

The verification environment had no running Redis service, and Docker's daemon was unavailable. Nineteen tests, server syntax checks, and the React build were used instead; see the exact scope in verification. This is not a claim that BullMQ worker execution or a live browser was tested. The course deliberately includes a broker integration lab and operational exercises to close those remaining gaps.

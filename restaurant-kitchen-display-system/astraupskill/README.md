# Kitchen Display System: reliable CRUD with live updates

This project is a small but useful bridge from junior CRUD work to mid-level feature ownership. It accepts restaurant orders, routes individual items to stations, changes their preparation states, computes the parent order's readiness, and notifies open screens. The database is SQLite, the API is Express, live notifications use Socket.IO, and the browser is React. Unlike a simple todo list, one action can affect several related records and several visible screens.

Your learning goal is to explain and protect those relationships. By the end, you should be able to change a workflow rule, define its transaction boundary, reproduce failure cases against a real database, and explain how the UI recovers from missed notifications. Knowing the syntax of an UPDATE statement is only the first step.

## Prerequisites

SQL conditional aggregates (`COUNT(*)` and `SUM(CASE ...)` in `recomputeOrder`, `server/src/lib/kdsService.js:12-51`), React effect cleanup (the socket subscription), and Zod basics (`safeParse`, `issues`). Node 22 (`.nvmrc`).

## Start here

| Read | Then demonstrate |
| --- | --- |
| [Codebase map](01-CODEBASE-MAP.md) | Trace an order from form submission to database rows and station boards |
| [Concepts](02-CONCEPTS.md) | Explain aggregate state, transactions, query parsing, and notification delivery |
| [Worked changes](03-WORKED-CHANGE.md) | Reproduce a concrete before/after failure without guessing |
| [Testing and debugging](04-TESTING-AND-DEBUGGING.md) | Run a focused regression and inspect database state after rejection |
| [Practice](05-PRACTICE.md) | Implement increasingly independent improvements |
| [Solutions and review](06-SOLUTIONS-AND-REVIEW.md) | Compare your reasoning and identify missing guarantees |
| [Trace lab](07-TRACE-LAB.md) | Follow an actual two-item order through its lifecycle |
| [Verification](VERIFICATION.md) | Distinguish executed checks from suggested future work |

## Reproduce the setup

From the project root, use Node 22 and the committed lockfiles:

```powershell
npm.cmd ci
npm.cmd run install:all
npm.cmd test
npm.cmd run build
npm.cmd run dev
```

On macOS, Linux, or WSL, run the same commands without the `.cmd` suffix (`npm ci`, `npm run install:all`, `npm test`, `npm run build`, `npm run dev`).

The root install supplies the process runner. `install:all` now uses `npm ci` for both server and client, so it reproduces their lockfiles. The API defaults to port 4300. The client dev server runs on port 5177 (`client/package.json`: `vite --port 5177`), so the browser URL is `http://localhost:5177`, which is also the API's default allowed origin. The web HTTP and socket clients have separate base-URL settings, so keep both consistent if you change ports.

Normal server startup retains its existing `server/data/kds.db` location. Tests set `KDS_DB_PATH=:memory:` before importing the database and assert that choice before any cleanup. That prevents a test reset from touching your application data. Do not point regression tests at your normal database. The new application factory lets tests exercise the real routes without starting the production polling timer.

## What changed for you

The delivered changes make explicit false query values behave correctly, keep partly completed orders in progress, commit mutation and audit writes together, and emit change notifications after a successful commit. They add repeatable API/database tests, a real server startup/Socket.IO handshake check, JSON error responses, and an isolated database setting. In the browser, cancelling either 86 prompt now cancels the action, and effect cleanup clears the pending refresh timer.

These are improvements to a local teaching application. It still has no authenticated restaurant/station ownership model, no idempotent order-intake key, no durable event-delivery outbox, and no pagination of accumulated orders. Those are explicit practice topics rather than hidden claims about production readiness. Keep the original app's purpose: learn how a small operational workflow becomes dependable through precise contracts and evidence.

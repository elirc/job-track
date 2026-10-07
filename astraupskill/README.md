# Job Track: precise optional edits

This is a hands-on course for a junior software engineer using the root app of this repository (`client/`, `server/`, `test/`). The central skill is **null versus omission, calendar validation and repeat-safe commands**. The implementation is already present: use it as a worked example, then recreate a small variation independently.

## What you will be able to do

- Explain the purpose of the changed code and the data it owns.
- Trace an action from input through validation, state/persistence and output.
- Predict a success case and a failure case before running either.
- Read the regression tests and explain what each assertion proves.
- Implement a related change without copying the worked answer.
- Explain a limitation and a reasonable next step without overstating readiness.

## Prerequisites

Be comfortable with variables, arrays, objects, functions, conditionals and calling a function. For React projects, review props, state and event handlers. For API projects, review JSON, HTTP methods and promises, then learn the relevant SQL operations as you trace the request. You do not need to memorize the whole repository first.

## Start the project

Work in the repository root, using only its root client and server packages. The four sub-project folders (`job-tracker-next/`, `live-chat-support-platform/`, `restaurant-kitchen-display-system/`, `task-queue-system/`) are independent.

```powershell
npm install
npm run install:all
$env:JWT_SECRET = 'replace-with-a-long-local-learning-secret'
npm run dev
```

The Express API uses SQLite and the React client uses Vite. JWT_SECRET must be set for the API to start (`server/src/server.js:8-10`); instead of the environment variable you can copy `server/.env.example` to `server/.env`, which `dotenv` loads. JOB_TRACK_DATA_DIR optionally selects another data directory (`server/src/db.js:5-6`). Open the local URL printed by Vite.

```powershell
npm test
npm run build
```

The test suite creates a temporary database directory and synthetic JWT secret, registers synthetic users, and calls the real API on a random loopback port. It closes SQLite and removes only that temporary directory. The native better-sqlite3 dependency must match the Node version used to run the server; npm install normally handles that binding.

The root [README](../README.md) and [ARCHITECTURE_DEEP_DIVE.md](../ARCHITECTURE_DEEP_DIVE.md) remain the general guides. This folder teaches the implemented change and points to executable source and tests rather than replacing them.

Before installing anything you can already run the dependency-free checks in [05-PRACTICE.md](05-PRACTICE.md); they use only `node -e` and `grep` against files that import nothing from `node_modules`.

### Toolchain

`better-sqlite3` is a native module. If `npm install --prefix server` prints a build or ABI error, run `npm rebuild better-sqlite3 --prefix server` with the same Node major the project was verified with (22.16.x); switching Node versions afterwards requires the rebuild again. This is the most likely fresh-machine failure in this project.

This course was delivered and verified on **Node 22.16.0**, **npm 10**. Use the same major versions: newer patch releases are fine, older majors are untested here.

`npm test` in the `server` package (run `npm test` from the project root, which delegates to it, or from `server`) runs `node --test ../test/*.test.js`. npm runs scripts through `cmd.exe` on Windows, and `cmd.exe` does not expand the `../test/*.test.js` glob; neither does PowerShell for a native command. Node's own test runner expands the pattern (Node 21+), so `npm test` works on Node 22 - but on an older Node, or with a different runner, you will see "no test files". The shell-independent equivalent is:

```powershell
cd server
node --test ../test/applications.test.js
```

## Reading and practice order

1. [Codebase map and reading order](01-CODEBASE-MAP.md)
2. [Concepts explained from first principles](02-CONCEPTS.md)
3. [Worked implementation and examples](03-WORKED-CHANGE.md)
4. [Tests, failure cases and debugging](04-TESTING-AND-DEBUGGING.md)
5. [Guided and independent exercises](05-PRACTICE.md)
6. [Solutions, tradeoffs and review rubric](06-SOLUTIONS-AND-REVIEW.md)
7. [Detailed trace lab and independent checkpoint](07-TRACE-LAB.md)
8. [Actual verification results and limits](VERIFICATION.md)

## Your first session

1. Open the app or its tests and reproduce one normal workflow.
2. Read chapter 1 while keeping [server/src/validation.js](../server/src/validation.js) open.
3. Write a prediction for the worked example in chapter 3 before executing it.
4. Run the focused test suite and explain one assertion aloud.
5. Complete the first practice exercise, then check the solution discussion.

Keep a short learning log with four fields: prediction, observed result, explanation and next question. A mismatch is useful evidence: find the exact layer where your mental model diverged from the program. Use a disposable browser profile or local test database for failure experiments so your own records are not part of the fixture.

## Scope

Blank optional edits explicitly clear nullable fields, omitted fields remain unchanged, blank salaries remain null, and real dates are validated. IDs and sorting are deterministic; a repeated same-status transition returns the existing record without touching its timestamp. Login, registration and protected-route selectors now read stable scalar values, avoiding a Zustand render loop. This is one bounded improvement, not certification of every feature. One important limit: the three-state rule is a server API contract. The React edit form still drops blank fields before sending (`client/src/components/ApplicationFormModal.jsx:71-85`), so a user cannot clear a field from the UI yet. Exercise 2 in chapter 5 is about that gap. Read VERIFICATION.md for checks actually executed. Exercises are intentionally future practice; do not confuse them with completed implementation.

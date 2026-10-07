# Trace lab: Job Track precise optional edits

[Course index](README.md) · [Worked change](03-WORKED-CHANGE.md) · [Tests](04-TESTING-AND-DEBUGGING.md)

## Run it before you trace it

Start from the first test in [test/applications.test.js](../test/applications.test.js) (lines 44-66): it creates an application with blank salaries, then sends `PUT /api/applications/:id` with `{ notes: "", next_step_date: "" }`. Run `npm test` so the trace starts from a request you have actually sent.

`morgan("dev")` (`server/src/server.js:28`) logs one line per request; watch it while the tests run, then follow the boundaries below with that exact request in mind.

## The concrete case

This lab connects one visible action to the code that accepts or rejects it. Use a disposable dataset and write your prediction before running the operation. The goal is to explain what each boundary contributes, not to memorize a sequence of clicks.

Create an application with blank salary fields: both are null. PUT notes and next_step_date as empty strings: both clear while company remains. After setting salary 100–200, a partial max=50 edit returns 400. Repeating the current status leaves updated_at unchanged; another signed-in user cannot edit the record.

## Write the record before touching the form

Users authenticate with a JWT and own applications in SQLite. Each application stores company, role, location, URL, salary range, applied/next-step dates, status and notes. ALLOWED_TRANSITIONS defines valid workflow moves. The selected project is the root client/server app, not the other nested projects in this folder.

Make a small table in your own notes with these columns: field, starting value, proposed value, and source of truth. Include identity even when the form does not display it. Include related rows or stored counters when the operation changes more than one fact. Mark a value as derived if the app recomputes it rather than storing it independently.

For example, an edit can change a title while preserving an ID. A status command can keep the same status while producing no new history. An import can contain many rows yet be rejected before any replacement begins. In each case, the meaningful observation is the promised resulting state. A success toast alone cannot establish which fields changed.

## Trace the real call path

### Boundary 1 — the applications page decides what to send

`client/src/components/ApplicationFormModal.jsx` builds the body in `toPayload` (lines 71-85), and `client/src/pages/ApplicationsPage.jsx` sends it with `api.put` (line 101). The form sends every field, but a cleared optional input becomes `undefined` (for example `notes: values.notes || undefined`, line 83) and is dropped from the JSON. So from the browser a cleared field arrives as a *missing key*, never as `""`: the UI cannot use the server's clear contract (see [chapter 2](02-CONCEPTS.md#where-the-contract-stops)). The tests send `""` directly. The status buttons send only `{ status }` to `PATCH /api/applications/:id/transition` (line 132).

### Boundary 2 — the request leaves the browser

`client/src/lib/api.js` is an axios instance whose request interceptor (lines 7-16) adds `Authorization: Bearer <token>` from `localStorage`; edits are `PUT /api/applications/:id`. There is no response interceptor: a 401 during normal use is shown as an error message like any other failure (`requestError.response?.data?.message`, for example `ApplicationsPage.jsx:106`). Only `hydrate()` at startup clears a stored token when `/auth/me` fails (`client/src/store/authStore.js:22-30`, the `catch` at line 26).

### Boundary 3 — authentication and validation run before the handler body

`server/src/middleware/auth.js` `requireAuth` verifies the JWT and sets `req.user`; the route (`server/src/routes/applications.js`) first loads the row with `WHERE id = ? AND user_id = ?` (a foreign or missing id is 404 either way), then `parseOrRespond(updateApplicationSchema, req.body, res)` (`server/src/utils.js`) runs the Zod schema and answers 400 itself when parsing fails. An empty object after parsing is 400 `No fields provided`.

### Boundary 4 — the handler merges three-state fields and enforces transitions

Still in `applications.js`: a status change is checked against `ALLOWED_TRANSITIONS[existing.status]` (lines 146-154; the check is skipped when the status is unchanged. The no-op the third test checks is in the separate transition route, lines 228-230); then the `merged` block combines `existing` with `data`, turning `""` into `null` for `location`, `job_url`, `notes` and `next_step_date`, and re-validates the salary pair after the merge because a partial update can change only one side.

### Boundary 5 — SQLite writes the row

The `UPDATE applications SET ... WHERE id = ? AND user_id = ?` runs through `better-sqlite3`, synchronously; `null` is stored as `NULL`, and `user_id` in the `WHERE` means an id that belongs to someone else updates zero rows even if the earlier check were skipped. Exercise 4 adds a stage-history row in the same transaction.

### Boundary 6 — the response tells the client what happened

The route answers 200 with the re-read row (`SELECT * FROM applications WHERE id = ? AND user_id = ?`, lines 204-206), so `null` fields come back as `null`. The tests read `data.item.notes`, `data.item.next_step_date`, `data.item.location` and `data.item.job_url` straight from that response; tests 2 and 4 also `GET` after a rejected write to confirm nothing changed.

## Predict the regression scenarios

| Scenario from the executable suite | Prediction to write before running |
|---|---|
| create and clear optional fields without turning blank salary into zero | Initial records, request/input, expected result, and records that must remain unchanged. |
| impossible dates and partial salary inversions are rejected without changes | Initial records, request/input, expected result, and records that must remain unchanged. |
| repeating the same transition is a no-op; another user cannot edit the record | Initial records, request/input, expected result, and records that must remain unchanged. |
| location and job_url follow the same three-state rule as notes | Initial records, request/input, expected result, and records that must remain unchanged. |

Open the test file and identify the arrange, act and assert portions. Arrange creates the synthetic starting state. Act calls the real boundary. Assert reads the observable result. Test 3 repeats a call (the same-status transition); explain why a single ordinary call would miss that defect. Tests may share a deliberate fixture within one suite, so read setup and earlier scenario state before copying one case into a standalone script.

## A successful request, described precisely

Start with a valid fixture from the test. Copy the values into your own learning notes rather than copying a personal record. State which fields are required, which may be omitted and which have a special meaning when empty. Execute the operation once. Compare the response with a fresh authoritative read, then compare the UI with that read. If the UI is still loading, wait for the actual expected condition instead of guessing a fixed delay.

Record the stable ID and one changed field. Record at least one field that must remain the same. If the operation creates a child, record the parent ID stored on the child. If it updates an aggregate, compute the expected aggregate by hand. If it restores a backup, count retained, ignored and recreated records according to this project’s documented policy. These observations make a small example reusable when the implementation changes.

## A rejected request, described precisely

Now change one value to a rejected case named in the test suite. Keep everything else identical. Predict where validation fails. Run it and capture both the feedback and the authoritative state afterward. Compare the saved record, related rows and relevant counters with their pre-request values. A controlled error is useful only if the application also preserves the intended state.

Do not assume that all failures have the same status or message. Invalid input, missing records, conflicts and infrastructure errors represent different conditions. Read this app’s handler or parser to see the actual result. Browser-only parsers return a success/error union or throw an import error rather than returning an HTTP status. Translate the same correctness idea into the contract this app actually exposes.

## Read the storage boundary

SQLite stores applications with a user_id ownership predicate. Read server/src/db.js and test/applications.test.js to see the test data-directory override. The root npm test delegates to the server script. No PostgreSQL service or external account is required.

Place a breakpoint immediately before the first write and another after the final write or publish step. On the success path, note what changed between those points. On the rejected-input path, the first write should never be reached when validation promises pre-write rejection. On a transactional failure path, some statements may execute and then roll back; reaching a write statement does not mean its effect committed.

An await marks a place where another operation can run. It does not itself define a transaction. The application handlers contain no `await`, and `better-sqlite3` is synchronous, so in one Node process a read-check-write such as the PUT handler runs to completion before another request starts. The auth routes are different: `/register` awaits bcrypt between its email check and its insert (`server/src/routes/auth.js:18-28`). Sketch two simultaneous registrations for the same email in two columns and find which one reaches the `UNIQUE` constraint (`server/src/db.js:21`). Then work out where that error goes in an Express 4 `async` handler (see the root `ARCHITECTURE_DEEP_DIVE.md`, "Known gaps"). No test covers this.

## Explain the design tradeoff

Use the three tradeoffs from [chapter 2](02-CONCEPTS.md): three-state partial updates, cross-field validation after the merge, and a same-status transition as a desired-state command. For each one, name the line that implements it and the test that would fail without it. Then name the one place where the promise does not reach the user (the edit form) and say whether you would fix it in the client or change the API.

## Change one requirement independently

**Practice task:** Show unknown salary distinctly from zero salary.

Before implementation, write three acceptance criteria: an ordinary successful case, a rejected or cancelled case, and a case that preserves existing behavior. Identify the smallest file boundary that owns the rule. Keep the existing regression suite; add a test only when it observes a new promise. Do not reproduce the implementation line by line inside the assertion, because both copies can contain the same mistake.

After a first attempt, compare your design with this hint: Render null as Not provided and zero as a known number if the domain permits it; avoid truthiness tests that merge these cases.

## Debug a disagreement between layers

If the form and response disagree, inspect the request payload before editing the database code. If the response and database disagree, inspect the mapper, transaction and read query. If a test fails before an HTTP request is logged, inspect startup, environment variables and the test fixture. Missing dependencies, a busy port or an unavailable database are different from a failed business assertion. Preserve the first useful error and fix that cause before interpreting later cascading failures.

When a date looks wrong, distinguish a calendar label from an instant and check the serialization boundary. When an optional field will not clear, distinguish omission from an explicit empty/null value. When a list seems to lose a record, inspect filtering, sorting and pagination before assuming deletion. When history duplicates, compare desired-state commands with commands that represent a new event. These are diagnostic questions to apply to the actual fields above.

## Final independent checkpoint

Close this guide and give a five-minute walkthrough using only the application source and one test. Explain the user-visible problem, the input contract, the identity model, the write boundary, a failed operation and the remaining limitation. Then modify the worked fixture and predict the result without running it. Reopen the guide only after writing your answer.

A useful review note includes the exact command run, its result, and the boundary it covers. Keep browser interaction, simulated storage tests, real HTTP/database tests and compile checks distinct. The [verification page](VERIFICATION.md) records this delivery’s evidence. Exercises and proposed extensions in this course remain learner work; they are not counted as implemented features.

# Trace lab: Organized Desktop Job Track: precise optional edits

[Course index](README.md) · [Worked change](03-WORKED-CHANGE.md) · [Tests](04-TESTING-AND-DEBUGGING.md)

## Run it before you trace it

The first executable example from chapter 03, so the trace starts from a request you have actually sent:

```javascript
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
let server, db, origin, directory, token, id;
before(async () => {
  directory = await fs.mkdtemp(path.join(os.tmpdir(), "astra-job-test-"));
  process.env.JOB_TRACK_DATA_DIR = directory;
  process.env.JWT_SECRET = "isolated-test-key-not-for-deployment";
  const { app } = require("../server/src/server");
  db = require("../server/src/db");
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  origin = "http://127.0.0.1:" + server.address().port;
  const r = await api("/auth/register", "POST", {
    name: "Learner",
    email: "learner@example.com",
    password: "learning123",
  });
  assert.equal(r.status, 201);
  token = r.data.token;
});
after(async () => {
  if (server)
    await new Promise((r) => {
      server.close(r);
      server.closeAllConnections();
    });
  db?.close();
  if (directory) await fs.rm(directory, { recursive: true, force: true });
});
async function api(path, method = "GET", body) {
  const r = await fetch(origin + "/api" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: r.status, data: r.status === 204 ? null : await r.json() };
}
test("create and clear optional fields without turning blank salary into zero", async () => {
  const r = await api("/applications", "POST", {
    company: "Acme",
    role: "Engineer",
    applied_date: "2026-09-01",
    status: "applied",
    salary_min: "",
    salary_max: "",
    notes: "Old notes",
    next_step_date: "2026-09-10",
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  id = r.data.item.id;
  assert.equal(r.data.item.salary_min, null);
  const edit = await api("/applications/" + id, "PUT", {
    notes: "",
    next_step_date: "",
  });
  assert.equal(edit.status, 200);
  assert.equal(edit.data.item.notes, null);
  assert.equal(edit.data.item.next_step_date, null);
  assert.equal(edit.data.item.company, "Acme");
});
test("impossible dates and partial salary inversions are rejected without changes", async () => {
  assert.equal(
    (await api("/applications/" + id, "PUT", { applied_date: "2026-02-30" }))
      .status,
    400,
  );
  assert.equal(
    (
      await api("/applications/" + id, "PUT", {
        salary_min: 100,
        salary_max: 200,
      })
    ).status,
    200,
  );
  assert.equal(
    (await api("/applications/" + id, "PUT", { salary_max: 50 })).status,
    400,
  );
  assert.equal((await api("/applications/" + id)).data.item.salary_max, 200);
  assert.equal((await api("/applications/1e2")).status, 400);
});
test("repeating the same transition is a no-op; another user cannot edit the record", async () => {
  const before = (await api("/applications/" + id)).data.item;
  const result = await api(`/applications/${id}/transition`, "PATCH", {
    status: before.status,
  });
  assert.equal(result.status, 200);
  assert.equal(result.data.item.updated_at, before.updated_at);
  const other = await api("/auth/register", "POST", {
    name: "Other",
    email: "other@example.com",
    password: "learning123",
  });
  const original = token;
  token = other.data.token;
  assert.equal(
    (await api("/applications/" + id, "PUT", { company: "Stolen" })).status,
    404,
  );
  token = original;
  assert.equal((await api("/applications/" + id, "DELETE")).status, 204);
});

test("location and job_url follow the same three-state rule as notes", async () => {
  const made = await api("/applications", "POST", {
    company: "Three States", role: "Engineer", status: "applied", applied_date: "2026-01-15",
    location: "Remote", job_url: "https://example.com/job",
  }, token);
  assert.equal(made.status, 201, JSON.stringify(made.data));
  const path = "/applications/" + made.data.item.id;
  const untouched = await api(path, "PUT", { role: "Senior Engineer" }, token);
  assert.equal(untouched.status, 200, JSON.stringify(untouched.data));
  assert.equal(untouched.data.item.location, "Remote");
  assert.equal(untouched.data.item.job_url, "https://example.com/job");
  const cleared = await api(path, "PUT", { location: "", job_url: "" }, token);
  assert.equal(cleared.status, 200, JSON.stringify(cleared.data));
  assert.equal(cleared.data.item.location, null);
  assert.equal(cleared.data.item.job_url, null);
  const bad = await api(path, "PUT", { job_url: "not a url" }, token);
  assert.equal(bad.status, 400);
  assert.equal((await api(path, "GET", undefined, token)).data.item.job_url, null);
});
```

Watch the server log while it runs, then follow the boundaries below with that exact request in mind.

## The concrete case

This lab connects one visible action to the code that accepts or rejects it. Use a disposable dataset and write your prediction before running the operation. The goal is to explain what each boundary contributes, not to memorize a sequence of clicks.

Create an application with blank salary fields: both are null. PUT notes and next_step_date as empty strings: both clear while company remains. After setting salary 100–200, a partial max=50 edit returns 400. Repeating the current status leaves updated_at unchanged; another signed-in user cannot edit the record.

## Write the record before touching the form

Users authenticate with a JWT and own applications in SQLite. Each application stores company, role, location, URL, salary range, applied/next-step dates, status and notes. ALLOWED_TRANSITIONS defines valid workflow moves. The selected project is the root client/server app, not the other nested projects in this folder.

Make a small table in your own notes with these columns: field, starting value, proposed value, and source of truth. Include identity even when the form does not display it. Include related rows or stored counters when the operation changes more than one fact. Mark a value as derived if the app recomputes it rather than storing it independently.

For example, an edit can change a title while preserving an ID. A status command can keep the same status while producing no new history. An import can contain many rows yet be rejected before any replacement begins. In each case, the meaningful observation is the promised resulting state. A success toast alone cannot establish which fields changed.

## Trace the real call path

### Boundary 1 — the applications page decides what to send

`client/src/pages/ApplicationsPage.jsx`: the edit form sends every field it renders, so a cleared input arrives as `""`, never as a missing key; the status buttons send only `{ status }`. That difference is what the three-state rule in chapter 2 is built for.

### Boundary 2 — the request leaves the browser

`client/src/api` wraps `fetch` with the stored JWT as `Authorization: Bearer <token>`; edits are `PATCH /api/applications/:id`. A 401 clears the token and sends the user to the login page; a 400 or 404 is shown as the server's `message`.

### Boundary 3 — authentication and validation run before the handler body

`server/src/middleware/auth.js` `requireAuth` verifies the JWT and sets `req.user`; the route (`server/src/routes/applications.js`) first loads the row with `WHERE id = ? AND user_id = ?` (a foreign or missing id is 404 either way), then `parseOrRespond(updateApplicationSchema, req.body, res)` (`server/src/utils.js`) runs the Zod schema and answers 400 itself when parsing fails. An empty object after parsing is 400 `No fields provided`.

### Boundary 4 — the handler merges three-state fields and enforces transitions

Still in `applications.js`: a status change is checked against `ALLOWED_TRANSITIONS[existing.status]` (a repeated identical status is a no-op, the third test); then the `merged` block combines `existing` with `data`, turning `""` into `null` for `location`, `job_url`, `notes` and `next_step_date`, and re-validates the salary pair after the merge because a partial update can change only one side.

### Boundary 5 — SQLite writes the row

The `UPDATE applications SET ... WHERE id = ? AND user_id = ?` runs through `better-sqlite3`, synchronously; `null` is stored as `NULL`, and `user_id` in the `WHERE` means an id that belongs to someone else updates zero rows even if the earlier check were skipped. Exercise 4 adds a stage-history row in the same transaction.

### Boundary 6 — the response tells the client what happened

The route answers 200 with the re-read row (`SELECT * ... WHERE id = ?`), so `null` fields come back as `null`; the tests read `data.notes`, `data.next_step_date`, `data.location` and `data.job_url` straight from that response and then `GET` again to confirm the stored state.

## Predict the regression scenarios

| Scenario from the executable suite | Prediction to write before running |
|---|---|
| create and clear optional fields without turning blank salary into zero | Initial records, request/input, expected result, and records that must remain unchanged. |
| impossible dates and partial salary inversions are rejected without changes | Initial records, request/input, expected result, and records that must remain unchanged. |
| repeating the same transition is a no-op; another user cannot edit the record | Initial records, request/input, expected result, and records that must remain unchanged. |

Open the test file and identify the arrange, act and assert portions. Arrange creates the synthetic starting state. Act calls the real boundary. Assert reads the observable result. Some tests repeat a call or issue two calls together; explain why a single ordinary call would miss that defect. Tests may share a deliberate fixture within one suite, so read setup and earlier scenario state before copying one case into a standalone script.

## A successful request, described precisely

Start with a valid fixture from the test. Copy the values into your own learning notes rather than copying a personal record. State which fields are required, which may be omitted and which have a special meaning when empty. Execute the operation once. Compare the response with a fresh authoritative read, then compare the UI with that read. If the UI is still loading, wait for the actual expected condition instead of guessing a fixed delay.

Record the stable ID and one changed field. Record at least one field that must remain the same. If the operation creates a child, record the parent ID stored on the child. If it updates an aggregate, compute the expected aggregate by hand. If it restores a backup, count retained, ignored and recreated records according to this project’s documented policy. These observations make a small example reusable when the implementation changes.

## A rejected request, described precisely

Now change one value to a rejected case named in the test suite. Keep everything else identical. Predict where validation fails. Run it and capture both the feedback and the authoritative state afterward. Compare the saved record, related rows and relevant counters with their pre-request values. A controlled error is useful only if the application also preserves the intended state.

Do not assume that all failures have the same status or message. Invalid input, missing records, conflicts and infrastructure errors represent different conditions. Read this app’s handler or parser to see the actual result. Browser-only parsers return a success/error union or throw an import error rather than returning an HTTP status. Translate the same correctness idea into the contract this app actually exposes.

## Read the storage boundary

SQLite stores applications with a user_id ownership predicate. Read server/src/db.js and test/applications.test.js to see the test data-directory override. The root npm test delegates to the server script. No PostgreSQL service or external account is required.

Place a breakpoint immediately before the first write and another after the final write or publish step. On the success path, note what changed between those points. On the rejected-input path, the first write should never be reached when validation promises pre-write rejection. On a transactional failure path, some statements may execute and then roll back; reaching a write statement does not mean its effect committed.

An await marks a place where another operation can run. It does not itself define a transaction. When the test uses Promise.all, sketch request A and request B in two columns. Show where each acquires a lock or reads state. The test should accept either winner while insisting on the same final invariant. For synchronous or browser-only validation, explain why concurrency is outside the tested function rather than borrowing a database explanation that does not apply.

## Explain the design tradeoff

Partial update has three meanings: omitted means keep the old value, null means clear it, and a concrete value means replace it. An empty HTML text input is a string, so the boundary must map it deliberately. Converting blank to undefined removes the caller's intent to clear; Number("") creates zero, which incorrectly claims a known salary.

Cross-field validation belongs after merging a partial update with stored data. A request containing only salary_max=50 can violate the saved salary_min=100 even if the request schema sees only one field. The existing merged salary guard is retained and tested. Real YYYY-MM-DD validation compares the parsed label, so February 30 cannot silently roll into March.

A status command sets a desired state. Repeating the current state now returns that same record without updating updated_at. Other transitions still use ALLOWED_TRANSITIONS. This is a narrow retry guarantee; POST creation still needs a separate idempotency design. JWT ownership checks remain on every application path. JOB_TRACK_DATA_DIR lets tests use a fresh temporary database instead of touching the development data directory.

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

# Worked implementation and examples

[Course index](README.md)

## Before and after

**Before:** Blank optional fields transformed to undefined and could not be cleared by partial updates; blank salary coerced to zero. Date shape checks accepted impossible dates and repeated same-status transitions returned an error.

**After:** Blank optional edits explicitly clear nullable fields, omitted fields remain unchanged, blank salaries remain null, and real dates are validated. IDs and sorting are deterministic; a repeated same-status transition returns the existing record without touching its timestamp. Login, registration and protected-route selectors now read stable scalar values, avoiding a Zustand render loop.

## Predict this example

Create an application with blank salary fields: both are null. PUT notes and next_step_date as empty strings: both clear while company remains. After setting salary 100–200, a partial max=50 edit returns 400. Repeating the current status leaves updated_at unchanged; another signed-in user cannot edit the record.

Before running anything, write the exact expected stored values and visible response. Include ids or record counts where they matter. Then run the focused tests and reproduce the matching UI/API action. Do not settle for seeing a success message: inspect the authoritative stored result as well.

## Actual implementation excerpt

The lines below are the ones Astra changed (compare `AstraOrganized2/astrafinalplan/implementation/batch04/backups/75/server/src` with `diff -r --strip-trailing-cr -w`): the `z.literal("").transform(() => null)` branches that turn a cleared field into an explicit `null`, and the `merged` block that keeps absent fields, clears `null` ones and re-validates the salary pair after the merge. The linked source is authoritative if you later edit the project.

```javascript
// server/src/validation.js:23
const optionalDateSchema = z
  .string()
  .trim()
  .refine(realDate, "Use a real calendar date")
  .optional()
  // Frontend often sends empty strings for optional fields; transform keeps handlers clean.
  .or(z.literal("").transform(() => null));

const optionalUrlSchema = z
  .string()
  .trim()
  .url()
  .max(500)
  .optional()
  .or(z.literal("").transform(() => null));


// server/src/routes/applications.js:156
  const merged = {
    ...existing,
    ...data,
    location:
      data.location !== undefined ? data.location || null : existing.location,
    job_url:
      data.job_url !== undefined ? data.job_url || null : existing.job_url,
    notes: data.notes !== undefined ? data.notes || null : existing.notes,
    next_step_date:
      data.next_step_date !== undefined
        ? data.next_step_date || null
        : existing.next_step_date,
  };
```

## How to reason through the code

1. Identify the inputs. Distinguish data supplied by a caller from state read from storage or a trusted context.
2. Find the guard clauses. For each early return or thrown error, describe which invariant it protects and whether anything has already been written.
3. Find the candidate state or query. Explain whether it mutates an existing object or constructs a replacement.
4. Locate the persistence operation. For asynchronous code, follow the promise through success and rejection; for transactions, check that all related writes use the same transaction object.
5. Find the output or state publication. Ask what a repeated invocation would do after the first invocation succeeds.

Use this project-specific reasoning as your guide:

Partial update has three meanings: omitted means keep the old value, null means clear it, and a concrete value means replace it. An empty HTML text input is a string, so the boundary must map it deliberately. Converting blank to undefined removes the caller's intent to clear; Number("") creates zero, which incorrectly claims a known salary.

Cross-field validation belongs after merging a partial update with stored data. A request containing only salary_max=50 can violate the saved salary_min=100 even if the request schema sees only one field. The existing merged salary guard is retained and tested. Real YYYY-MM-DD validation compares the parsed label, so February 30 cannot silently roll into March.

A status command sets a desired state. Repeating the current state now returns that same record without updating updated_at. Other transitions still use ALLOWED_TRANSITIONS. This is a narrow retry guarantee; POST creation still needs a separate idempotency design. JWT ownership checks remain on every application path. JOB_TRACK_DATA_DIR lets tests use a fresh temporary database instead of touching the development data directory.

## Three variations to work through

**Normal variation — keep and clear.** Create an application with `notes` and `location`; `PATCH` only `{ position: "x" }`, then `PATCH` `{ notes: "" }`. Predict the two responses (notes kept, then `null`) and confirm with a `GET`.

**Invalid variation — blank salary.** `PATCH` `{ salary_min: "" }`. Predict what `z.coerce.number()` would do with `""` without the nullable branch (it would become `0`) and what the schema does now (`null`); then send `{ salary_min: 500, salary_max: 100 }` and predict the post-merge 400.

**Boundary variation — someone else's record.** Register a second user and `PATCH` the first user's application with the second token. Predict 404 (not 403) and an unchanged row; explain which `WHERE` clause made it so even before the transition check ran.

## Executable examples

These are the actual regression tests in [test/applications.test.js](../test/applications.test.js). Read each test as arrange → act → assert. Setup creates a controlled initial state, the action exercises the application code, and assertions compare observable behavior with an independently stated expectation.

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

## Explain it back

Give a five-minute walkthrough: the original problem, one invariant, the exact changed function, the most revealing failure test, and one remaining limitation. You should be able to explain why the implementation is correct for the worked example without reading the code aloud line by line.

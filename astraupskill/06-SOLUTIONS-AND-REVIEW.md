# Solutions and engineering review

[Course index](README.md) · [Practice prompts](05-PRACTICE.md)

Attempt each exercise before using these notes. These are solution approaches and review criteria, not claims that every extension has been implemented. The actual completed behavior is described in the worked-change chapter.

## Check a solution the same way the course checks its own

Every solution below should survive the same request chapter 03 runs; send it after your change and compare the response to the expected observations in chapter 03:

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

## Existing implementation

Blank optional edits explicitly clear nullable fields, omitted fields remain unchanged, blank salaries remain null, and real dates are validated. IDs and sorting are deterministic; a repeated same-status transition returns the existing record without touching its timestamp. Login, registration and protected-route selectors now read stable scalar values, avoiding a Zustand render loop.

The key model is: Users authenticate with a JWT and own applications in SQLite. Each application stores company, role, location, URL, salary range, applied/next-step dates, status and notes. ALLOWED_TRANSITIONS defines valid workflow moves. The selected project is the root client/server app, not the other nested projects in this folder.

The worked fixture should behave as follows: Create an application with blank salary fields: both are null. PUT notes and next_step_date as empty strings: both clear while company remains. After setting salary 100–200, a partial max=50 edit returns 400. Repeating the current status leaves updated_at unchanged; another signed-in user cannot edit the record.

## Extension solutions

### Exercise 1

**Prompt:** Show unknown salary distinctly from zero salary.

**Approach:** Render null as Not provided and zero as a known number if the domain permits it; avoid truthiness tests that merge these cases.

**Review:** the UI must render `null` salary as `Not provided` and `0` as `0` (a real number), with a test that creates one of each and asserts the two labels; the check must be `=== null`, never a truthiness test, and the server must keep storing blank as `null` (the first test).

### Exercise 2

**Prompt:** Add an explicit Clear next-step date button.

**Approach:** Send an explicit blank/null contract supported by the API rather than omitting the field, then verify the next read returns null.

**Review:** the button must send `{ next_step_date: "" }` (the API's explicit-clear contract) rather than omitting the field, and the following `GET` must return `null`; assert both in a test, and show that a `PATCH` without the key leaves the date alone.

### Exercise 3

**Prompt:** Test simultaneous sorting ties across pages.

**Approach:** Seed equal sort values and assert stable ID tie-breaking across repeated page reads; document pagination behavior when data changes.

**Review:** seed three applications with the same `updated_at`, page through with `pageSize=2` twice, and assert the ids are stable across reads (the list query must order by the sort column *and* `id`); document what a client should do when a row is inserted between pages.

### Exercise 4

**Prompt:** Add an application stage-history table transactionally.

**Approach:** Write the status change and history event in one SQLite transaction, preserve no-op behavior and test a late history failure leaves the original status unchanged.

**Review:** the status change and the history insert must run in one `better-sqlite3` transaction (`db.transaction(fn)`), a repeated identical status must write no history row, and a test must force the history insert to fail (drop the table in the test database) and show the status unchanged.

## Review questions with answer guidance

**Why not trust input just because it came from this UI?** A caller can bypass the UI, a saved file can be edited, and older data can have a different shape. Validate at the boundary that owns the operation.

**Why keep the id stable?** It identifies the same domain record across views and edits. Changing it can create duplicates, disconnect child records or make reconciliation impossible.

**What makes the failure test meaningful?** It observes the promised state invariant. For this project, explain exactly why the failing scenario in [test/applications.test.js](../test/applications.test.js) would detect the original or a plausible regression.

**What does the test not prove?** A bounded suite does not prove all concurrency, browsers, deployment configurations or unrelated domain behavior. Name the real limitation from this lesson instead of adding a generic disclaimer.

**When should you extract a helper?** When it isolates a coherent responsibility, makes an invariant clearer or enables a meaningful test without duplicating application logic. A pure validator and a shared persistence boundary are common examples, but do not abstract solely to increase the number of files.

## A sample change explanation

“The previous behavior was: Blank optional fields transformed to undefined and could not be cleared by partial updates; blank salary coerced to zero. Date shape checks accepted impossible dates and repeated same-status transitions returned an error. I changed the implementation so that: Blank optional edits explicitly clear nullable fields, omitted fields remain unchanged, blank salaries remain null, and real dates are validated. IDs and sorting are deterministic; a repeated same-status transition returns the existing record without touching its timestamp. Login, registration and protected-route selectors now read stable scalar values, avoiding a Zustand render loop. The strongest evidence is the regression that exercises the worked fixture and checks authoritative state. A remaining design question is the final stretch exercise.”

Replace that explanation with your own words and actual test results. A strong junior engineer can connect a concrete user problem to code, verification and a clearly stated limit. Completing that explanation independently is the final checkpoint for this course.

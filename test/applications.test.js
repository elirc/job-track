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

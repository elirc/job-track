# Testing and debugging

[Course index](README.md)

## This project's test harness

`test/applications.test.js` sets `JOB_TRACK_DATA_DIR` to a fresh temporary directory and `JWT_SECRET` to a throwaway value before requiring `server/src/server`, because the database module opens its file at load time. `before()` registers one user and keeps the JWT in `token`; the `api()` helper adds `Authorization: Bearer <token>` when a token is passed, which is how the third test can act as a second user. Each test reads the row back with a `GET` after the `PATCH`, so what is asserted is stored state, not the response alone. Run `npm test` from the project root (`node --test ../test/*.test.js` inside `server/`).

## Run the checks

Work in this job track folder, using only its root client and server packages. Other projects nested nearby are independent.

```powershell
npm install
npm run install:all
$env:JWT_SECRET = 'replace-with-a-long-local-learning-secret'
npm run dev
```

The Express API uses SQLite and the React client uses Vite. JWT_SECRET must be set for the API to start. JOB_TRACK_DATA_DIR optionally selects another data directory. Open the local URL printed by Vite.

```powershell
npm test
npm run build
```

The test suite creates a temporary database directory and synthetic JWT secret, registers synthetic users, and calls the real API on a random loopback port. It closes SQLite and removes only that temporary directory. The native better-sqlite3 dependency must match the Node version used to run the server; npm install normally handles that binding.

```text
npm test
npm run build
```
SQLite stores applications with a user_id ownership predicate. Read server/src/db.js and test/applications.test.js to see the test data-directory override. The root npm test delegates to the server script. No PostgreSQL service or external account is required.
## What the test suite proves

Read [test/applications.test.js](../test/applications.test.js). The suite targets **null versus omission, calendar validation and repeat-safe commands** and uses the worked fixture:

Create an application with blank salary fields: both are null. PUT notes and next_step_date as empty strings: both clear while company remains. After setting salary 100–200, a partial max=50 edit returns 400. Repeating the current status leaves updated_at unchanged; another signed-in user cannot edit the record.

The expectation should not be copied from the function being tested. Hand-calculate counts, amounts, identities or elapsed time first. Otherwise the same mistake can appear in both implementation and expected result. Tests that exercise only a mocked dependency prove a narrower contract than tests against the real dependency; read the helper to understand which kind you are running.

This project runs its real Express app through HTTP with temporary SQLite storage. Browser checks exercise the built client separately. Read the project verification page for the exact observed checks and limits.

## Debugging workflow

1. Reproduce the smallest failing case with the exact input saved in your notes.
2. Inspect the relevant event/request. Confirm the intended handler actually ran.
3. Pause at `optionalDateSchema` and inspect input types as well as values.
4. Follow validation branches, noting whether any state or persistence changed before rejection.
5. Inspect the write result and the subsequent render/response. Separate storage correctness from display correctness.
6. Add a regression reproducing the failure, make the smallest justified fix, then run the focused suite and relevant broader checks.

Avoid changing several layers at once when you do not yet know where the failure starts. A correct backend with a stale UI needs a different fix from a malformed query or an invalid saved document.

## Failure experiments

- Reuse the invalid fixture from the tests and verify no unintended records or fields change.
- Reload or restart after a successful operation to distinguish persistence from temporary screen state.
- Repeat the operation and explain whether it should be idempotent, rejected or intentionally create another record.
- Simulate the relevant timing or storage failure only in a disposable fixture. Restore normal behavior after the experiment.

## Reading an assertion failure

“Expected 3, received 4” is evidence about one observation, not a complete diagnosis. Ask whether the fixture created an extra record, the operation ran twice, an old record survived, or the assertion looked at an unfiltered collection. Start from the state table and trace the first point where the actual value diverges. A stack trace identifies where the program noticed a problem, which may be later than the code that caused it.

## Verification record

The companion [VERIFICATION.md](VERIFICATION.md) records checks actually run for this implementation. Record your own command, date, result and any environmental prerequisite when practicing. A passing test does not imply every route, browser, dependency version or production deployment has been exercised.

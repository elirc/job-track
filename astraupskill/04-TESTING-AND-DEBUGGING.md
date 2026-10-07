# Testing and debugging

[Course index](README.md)

## This project's test harness

`test/applications.test.js` sets `JOB_TRACK_DATA_DIR` to a fresh temporary directory and `JWT_SECRET` to a throwaway value before requiring `server/src/server`, because the database module opens its file at load time. `before()` registers one user and keeps the JWT in the module-level `token`; the `api()` helper (lines 33-43) adds `Authorization: Bearer <token>` whenever that variable is set, so the third test swaps the variable to act as a second user and then restores it. Not every assertion reads stored state: test 1 and test 4 assert on the `PUT` response body (which is a fresh `SELECT`, `server/src/routes/applications.js:204-206`), while test 2 and test 4 also confirm with a follow-up `GET` after a rejected write. Run `npm test` from the project root (`node --test ../test/*.test.js` inside `server/`).

## Run the checks

Setup and run commands are in the [course README](README.md#start-the-project). The suite needs installed server dependencies (`better-sqlite3`, `express`, `zod`); without them it fails at the first `require`, before any assertion runs. No PostgreSQL service or external account is required.

Some pieces need no installation at all, and they are useful for narrowing a failure:

- `server/src/constants.js` and `server/src/utils.js` import nothing. **Check:** `node -e "const {ALLOWED_TRANSITIONS:t}=require('./server/src/constants');console.log(t.applied, t.offer)"` from the repo root prints `[ 'interview', 'rejected' ] []`.
- `parseOrRespond` can be driven with a fake schema and a fake `res`. **Check:** `node -e "const {parseOrRespond}=require('./server/src/utils');const res={status(c){this.code=c;return this},json(b){this.body=b}};console.log(parseOrRespond({safeParse:()=>({success:false,error:{issues:[{path:['salary_max'],message:'too small'}]}})},{},res),res.code,JSON.stringify(res.body))"` prints `null 400 {"message":"Validation failed","errors":[{"path":"salary_max","message":"too small"}]}`. That `null` return is why every route writes `if (!data) return;` right after the call.

## What the test suite proves

Read [test/applications.test.js](../test/applications.test.js). The suite targets **null versus omission, calendar validation and repeat-safe commands** and uses the worked fixture:

Create an application with blank salary fields: both are null. PUT notes and next_step_date as empty strings: both clear while company remains. After setting salary 100–200, a partial max=50 edit returns 400. Repeating the current status leaves updated_at unchanged; another signed-in user cannot edit the record.

The expectation should not be copied from the function being tested. Hand-calculate counts, amounts, identities or elapsed time first. Otherwise the same mistake can appear in both implementation and expected result. Tests that exercise only a mocked dependency prove a narrower contract than tests against the real dependency; read the helper to understand which kind you are running.

This project runs its real Express app through HTTP with temporary SQLite storage. Nothing in the repository tests the React client, so the form gap described in [chapter 2](02-CONCEPTS.md#where-the-contract-stops) passes every test. The browser check listed in the verification page was a one-off run, not a repeatable script in this repo.

Also untested: `/api/auth/login`, `/api/auth/me`, `/api/dashboard/stats`, and the list query's search, status filter and pagination (`server/src/routes/applications.js:16-71`). **Check:** `grep -c "dashboard\|/login\|search=" test/applications.test.js` prints `0`.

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

# Verification: Organized Desktop Job Track: precise optional edits

[Course index](README.md)

Verified September 8, 2026 in isolated working copies before application to the original folder.

| Check | Result |
|---|---|
| build | Passed |
| client-typecheck | Passed |
| tests | Passed |
| Chromium interaction | Passed |

Automated test cases: **3** delivered by Astra, plus **1** added in the fix pass (three-state rule for location and job_url), for 4 in `test/applications.test.js`.

## Tested behavior

Create an application with blank salary fields: both are null. PUT notes and next_step_date as empty strings: both clear while company remains. After setting salary 100–200, a partial max=50 edit returns 400. Repeating the current status leaves updated_at unchanged; another signed-in user cannot edit the record.

The course contains additional hand-worked examples and optional exercises. These are not counted as implemented tests.

## Environment and scope

Node 22.16.0 and dependencies installed in the isolated verification workspace were used. The exact dependency versions are recorded with the batch evidence. Floating dependency declarations remain floating; a clean dependency install was not repeated in every original folder.

Chromium used the actual built client and actual isolated Express server. A local verification proxy forwarded API requests and adjusted CORS for its temporary origin; it did not fabricate API responses. Data used temporary SQLite storage.

The browser screenshot was also captured at a 390px viewport. Measured document width: 390px. This is a layout smoke check, not a complete accessibility or device audit.

## Reproduce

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

SQLite stores applications with a user_id ownership predicate. Read server/src/db.js and test/applications.test.js to see the test data-directory override. The root npm test delegates to the server script. No PostgreSQL service or external account is required.

Reading the diff: the files Astra touched were re-saved with CRLF line endings and Prettier formatting, so a plain `diff` shows whole files as changed. Compare with `git diff -w`, or `diff -r --strip-trailing-cr -w <backup> <project>` against the pre-change backup, to see only the real edits.

## Limits

A status command sets a desired state. Repeating the current state now returns that same record without updating updated_at. Other transitions still use ALLOWED_TRANSITIONS. This is a narrow retry guarantee; POST creation still needs a separate idempotency design. JWT ownership checks remain on every application path. JOB_TRACK_DATA_DIR lets tests use a fresh temporary database instead of touching the development data directory.

These are focused learning improvements, not a production-readiness certification. Existing integrations and all optional exercises are outside the checked boundary unless named above.

Delivery hashes and local course links are checked after applying the files. Logs, screenshots, diffs and backups are in AstraOrganized2/astrafinalplan/implementation/batch04. The combined report is AstraOrganized2/astrdocs/ALL_75_PROJECTS_REPORT.md.

Toolchain: Node 22.16.0; `better-sqlite3` ^11 (native module, rebuild with `npm rebuild better-sqlite3 --prefix server` if the ABI does not match). `npm test` at the root runs `npm run test --prefix server`, which runs `node --test ../test/*.test.js`; Node 22 expands the pattern itself, so it works under cmd.exe and PowerShell.

## Note added 2026-10-06

Re-checked against the source in this repository; the record above is left as written. Corrections a reader needs:

- Test count still matches: `grep -c "^test(" test/applications.test.js` prints `4`. The suite was not re-run on 2026-10-06 because dependencies are not installed in this checkout.
- "client-typecheck" has no script in this repository: `client/package.json` defines only `dev`, `build` and `preview`, and the only TypeScript files (`client/src/main.ts`, `client/src/counter.ts`) are unused Vite template leftovers.
- The `AstraOrganized2/...` evidence paths and the pre-change backup are not part of this repository. `job-tracker-next/` holds a copy with the pre-change behaviour and can be used for the diff instead.
- Not covered by the checks above: the React edit form drops blank optional fields (`client/src/components/ApplicationFormModal.jsx:71-85`), so the "blank clears the field" behaviour is reachable through the API but not through the UI.
- Dependency-free checks that were run and pass are listed in `05-PRACTICE.md` ("Warm-up checks").

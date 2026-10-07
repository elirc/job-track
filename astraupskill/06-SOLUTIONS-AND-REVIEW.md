# Solutions and engineering review

[Course index](README.md) · [Practice prompts](05-PRACTICE.md)

Attempt each exercise before using these notes. These are solution approaches and review criteria, not claims that every extension has been implemented. The actual completed behavior is described in the worked-change chapter.

## Check a solution the same way the course checks its own

Every solution below should keep all four tests in [test/applications.test.js](../test/applications.test.js) green (`npm test` from the repo root; chapter 03 summarizes what each test proves). Add your own test next to them instead of copying the file: the tests share one database and one `id` in order, so a new test that runs after test 3 must create its own application.

## Existing implementation

Blank optional edits explicitly clear nullable fields, omitted fields remain unchanged, blank salaries remain null, and real dates are validated. IDs and sorting are deterministic; a repeated same-status transition returns the existing record without touching its timestamp. Login, registration and protected-route selectors now read stable scalar values, avoiding a Zustand render loop.

The key model is: Users authenticate with a JWT and own applications in SQLite. Each application stores company, role, location, URL, salary range, applied/next-step dates, status and notes. ALLOWED_TRANSITIONS defines valid workflow moves. The selected project is the root client/server app, not the other nested projects in this folder.

The worked fixture should behave as follows: Create an application with blank salary fields: both are null. PUT notes and next_step_date as empty strings: both clear while company remains. After setting salary 100–200, a partial max=50 edit returns 400. Repeating the current status leaves updated_at unchanged; another signed-in user cannot edit the record.

## Extension solutions

### Exercise 1

**Prompt:** Show unknown salary distinctly from zero salary.

**Approach:** Render null as Not provided and zero as a known number if the domain permits it; avoid truthiness tests that merge these cases.

**Review:** the UI must render `null` salary as `Not provided` and `0` as `0` (a real number), with a test that creates one of each and asserts the two labels (today `client/src/pages/ApplicationsPage.jsx:271` shows `-` for both, because `0 || 0` is falsy); the check must be `=== null`, never a truthiness test, and the server must keep storing blank as `null` (the first test).

### Exercise 2

**Prompt:** Add an explicit Clear next-step date button.

**Approach:** Send an explicit blank/null contract supported by the API rather than omitting the field, then verify the next read returns null.

**Review:** the button must send `{ next_step_date: "" }` (the API's explicit-clear contract) rather than omitting the field, and the following `GET` must return `null`; assert both in a test, and show that a `PUT` without the key leaves the date alone. Remember that `toPayload` (`client/src/components/ApplicationFormModal.jsx:81`) currently turns a blank date into `undefined`; your change has to get past that, or the button will silently do nothing.

### Exercise 3

**Prompt:** Test simultaneous sorting ties across pages.

**Approach:** Seed equal sort values and assert stable ID tie-breaking across repeated page reads; document pagination behavior when data changes.

**Review:** seed three applications with the same `updated_at` (write it directly through the test's `db` handle, because the API stamps each row with `new Date().toISOString()`), page through with `page_size=2` twice, and assert the ids are stable across reads (the list query must order by the sort column *and* `id`); document what a client should do when a row is inserted between pages.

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

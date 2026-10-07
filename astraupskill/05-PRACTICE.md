# Guided and independent practice

[Course index](README.md) · [Solutions](06-SOLUTIONS-AND-REVIEW.md)

## Warm-up checks (no install needed)

Run these from the repository root. Each one uses only `node -e`, `grep`, or files that import nothing from `node_modules`. Predict the output before running.

1. **Goal:** confirm which moves the workflow allows. **Check:** `node -e "const {ALLOWED_TRANSITIONS:t}=require('./server/src/constants');console.log(t.applied, t.offer)"` prints `[ 'interview', 'rejected' ] []`. Explain why `offer` and `rejected` are terminal.
2. **Goal:** prove the client's transition table still matches the server's (they are two separate copies). **Check:** `node --input-type=module -e "import {TRANSITIONS} from './client/src/utils/status.js'; import {createRequire} from 'node:module'; const {ALLOWED_TRANSITIONS}=createRequire(import.meta.url)('./server/src/constants.js'); console.log(JSON.stringify(TRANSITIONS)===JSON.stringify(ALLOWED_TRANSITIONS))"` prints `true`. Name what in the UI would break if it printed `false`.
3. **Goal:** see why `realDate` needs its third clause. **Check:** `node -e "console.log(Number.isFinite(Date.parse('2026-02-30')), new Date('2026-02-30').toISOString().slice(0,10))"` prints `true 2026-03-02`.
4. **Goal:** see the representation that the salary bug came from. **Check:** `node -e "console.log(Number(''), Number(null), Number('1e2'))"` prints `0 0 100`. The last value is why the id check at `server/src/routes/applications.js:75` uses `/^\d+$/` and not only `Number.isSafeInteger`.
5. **Goal:** confirm the display helper already tells unknown from zero. **Check:** `node --input-type=module -e "import {formatCurrency as f} from './client/src/utils/status.js'; console.log(f(null), f(0), f(''))"` prints `- $0 -`. Exercise 1 is about the caller of this helper, not the helper itself.
6. **Goal:** find the place where the UI loses "clear". **Check:** `grep -n "|| undefined" client/src/components/ApplicationFormModal.jsx` prints 4 lines (76, 77, 81, 83: `location`, `job_url`, `next_step_date`, `notes`).

## Exercise 0 — reconstruct the existing behavior

Draw the data shape and trace this fixture without running it:

Create an application with blank salary fields: both are null. PUT notes and next_step_date as empty strings: both clear while company remains. After setting salary 100–200, a partial max=50 edit returns 400. Repeating the current status leaves updated_at unchanged; another signed-in user cannot edit the record.

Write one assertion for success and one for a rejected or failed operation. Then read the existing test and compare its observation with yours. Explain why a message alone would or would not prove the invariant.

## Exercise 1 — guided extension

Show unknown salary distinctly from zero salary.

Starting evidence: `formatCurrency` already returns `-` for `null` and `$0` for `0` (warm-up 5), but the table guards it with a truthiness test, `item.salary_min || item.salary_max ? ... : '-'` (`client/src/pages/ApplicationsPage.jsx:271-273`). A role stored with `salary_min: 0, salary_max: 0` therefore renders as `-`, exactly like an unknown salary. Separately, the form's `optionalNumber` (`ApplicationFormModal.jsx:7-11`) turns a blank salary into `undefined`, so clearing a stored salary from the UI is also impossible today.

Start by locating the current input, handler and output. Write an acceptance example before editing. Make one small change, run the focused tests, and demonstrate it through the same public UI/API a user would use. Add one meaningful regression if the behavior can break in a way the existing suite would miss.

## Exercise 2 — independent variation

Add an explicit Clear next-step date button.

This is a real gap, not a hypothetical one: the server accepts `{ next_step_date: "" }` as "clear" (`server/src/validation.js:29`), but the form's `toPayload` sends `next_step_date: values.next_step_date || undefined` (`client/src/components/ApplicationFormModal.jsx:81`), so emptying the date input today leaves the stored date unchanged. Decide whether to fix `toPayload` for every optional field or add a dedicated button, and say why.

Close the worked-change chapter while implementing. Describe your design in three sentences: the data you will add or reuse, the rule it must preserve, and the observation that proves it. Compare your answer with the solution only after an independent attempt. If you get stuck, request a hint about the next boundary rather than a complete implementation.

## Exercise 3 — failure-focused extension

Test simultaneous sorting ties across pages.

The tie-breaker already exists: `ORDER BY ${sort_by} ..., id ...` (`server/src/routes/applications.js:57`). `job-tracker-next/server/src/routes/applications.js:51` is the same query without `, id`, which is the "before" state. Your test should fail against that version and pass against the root one. **Check:** `grep -c ", id \${sort_order" server/src/routes/applications.js job-tracker-next/server/src/routes/applications.js` prints `1` for the root file and `0` for the copy.

Create a failing example in a disposable fixture. Capture the state before the operation and after the failure. Identify what must remain unchanged and what feedback the caller needs. A correct result includes understandable recovery behavior, not just throwing an exception.

## Exercise 4 — stretch design

Add an application stage-history table transactionally.

Write a short design note before coding. List the current guarantee, the stronger guarantee you want and the new failure modes the change introduces. If this requires a larger architectural change, stop at a concrete proposal and test design until you understand the prerequisite. The earlier exercises should remain understandable and runnable.

## Exercise 5 — teach the codebase

Give a five-minute walkthrough to another learner, or record yourself. Use [server/src/validation.js](../server/src/validation.js) and one test. Explain the application problem, the data model, the call path, one success case, one failure case and the tradeoff. Ask the listener to predict a new input’s result. Their questions reveal which part of your explanation needs work.

## Exercise 6 — review your own change

Inspect the diff as if you were a teammate encountering it for the first time. Remove unrelated edits. Check names, error feedback, preservation of ids/data, and the order of writes. Update the learning note if the actual code differs from the plan. Record what was tested and what remains an assumption.

## Completion rubric

Score each item 0 (cannot explain), 1 (can explain with help) or 2 (independent): data model, control flow, validation, persistence/failure behavior, regression test design, and tradeoff explanation. Aim for 2 on the first five before taking the stretch exercise. Revisit a weak area with a changed-input example rather than rereading every page.

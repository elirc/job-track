# Worked implementation and examples

[Course index](README.md)

## Before and after

**Before:** Blank optional fields transformed to undefined and could not be cleared by partial updates; blank salary coerced to zero. Date shape checks accepted impossible dates and repeated same-status transitions returned an error.

**After:** Blank optional edits explicitly clear nullable fields, omitted fields remain unchanged, blank salaries remain null, and real dates are validated. IDs and sorting are deterministic; a repeated same-status transition returns the existing record without touching its timestamp. Login, registration and protected-route selectors now read stable scalar values, avoiding a Zustand render loop.

## Predict this example

Create an application with blank salary fields: both are null. PUT notes and next_step_date as empty strings: both clear while company remains. After setting salary 100–200, a partial max=50 edit returns 400. Repeating the current status leaves updated_at unchanged; another signed-in user cannot edit the record.

Before running anything, write the exact expected stored values and visible response. Include ids or record counts where they matter. Then run the focused tests and reproduce the matching UI/API action. Do not settle for seeing a success message: inspect the authoritative stored result as well.

## Actual implementation excerpt

The lines below are the core of the change: the `z.literal("").transform(() => null)` branches that turn a cleared field into an explicit `null`, and the `merged` block that keeps absent fields and clears `null` ones. The post-merge salary guard follows at `server/src/routes/applications.js:171-181`. The pre-change backup is not part of this repository, but `job-tracker-next/` still contains the "before" version: run `diff --strip-trailing-cr -w job-tracker-next/server/src/validation.js server/src/validation.js` from the repo root to see the real edits (for example, `transform(() => undefined)` became `transform(() => null)`). The linked source is authoritative if you later edit the project.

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

The reasoning behind each guard is in [chapter 2](02-CONCEPTS.md); apply it here with concrete values.

## Three variations to work through

Field edits go through `PUT /api/applications/:id`; `PATCH` exists only for `/:id/transition`.

**Normal variation — keep and clear.** Create an application with `notes` and `location`; `PUT` only `{ role: "x" }`, then `PUT` `{ notes: "" }`. Predict the two responses (notes kept, then `null`) and confirm with a `GET`. Then `PUT` `{ position: "x" }`: Zod strips the unknown key, the parsed object is empty, and the route answers 400 `No fields provided` (`server/src/routes/applications.js:142-144`).

**Invalid variation — blank salary.** `PUT` `{ salary_min: "" }`. Predict what `z.coerce.number()` would do with `""` without the `z.preprocess` step (it would become `0`) and what the schema does now (`null`). Then compare two inversions. `{ salary_min: 500, salary_max: 100 }` is rejected by the schema's own `.refine` (`server/src/validation.js:81-92`), because both values are in the request. `{ salary_max: 50 }` against a stored `salary_min` of 100 passes the schema and is caught by the post-merge guard (`applications.js:171-181`). Both return 400, but from different layers.

**Boundary variation — someone else's record.** Register a second user and send `PATCH /api/applications/:id/transition` for the first user's application with the second token. Predict 404 (not 403) and an unchanged row; explain which `WHERE` clause (`applications.js:221-223`) made it so before the transition check ran.

## Executable examples

These are the actual regression tests in [test/applications.test.js](../test/applications.test.js). Read each test as arrange → act → assert. Setup creates a controlled initial state, the action exercises the application code, and assertions compare observable behavior with an independently stated expectation.

| Test (line) | What it proves |
|---|---|
| `create and clear optional fields without turning blank salary into zero` (44) | Blank salaries are stored as `null`; `PUT` with `notes: ""` and `next_step_date: ""` clears both while `company` survives. Asserts on the PUT response. |
| `impossible dates and partial salary inversions are rejected without changes` (67) | `2026-02-30` is 400; a lone `salary_max: 50` against a stored min of 100 is 400 and a follow-up `GET` still shows 200; `/applications/1e2` is 400 (the `/^\d+$/` id check at `applications.js:75`). |
| `repeating the same transition is a no-op; another user cannot edit the record` (89) | Same-status `PATCH .../transition` returns 200 with an unchanged `updated_at`; a second user's `PUT` gets 404. |
| `location and job_url follow the same three-state rule as notes` (111) | Omitting `location`/`job_url` keeps them, `""` clears them, an invalid URL is 400 and leaves the stored `null` alone. |

Two reading notes. The `api()` helper (lines 33-43) reads the module-level `token`, which is why test 3 swaps that variable to act as the second user. Test 4 passes `token` as a fourth argument, but `api()` takes only three, so that argument is ignored and has no effect. The tests share state in order: test 2 and test 3 reuse the `id` created by test 1.


## Explain it back

Give a five-minute walkthrough: the original problem, one invariant, the exact changed function, the most revealing failure test, and one remaining limitation. You should be able to explain why the implementation is correct for the worked example without reading the code aloud line by line.

# Concepts explained from first principles

[Course index](README.md)

## The central idea: null versus omission, calendar validation and repeat-safe commands

Partial update has three meanings: omitted means keep the old value, null means clear it, and a concrete value means replace it. An empty HTML text input is a string, so the boundary must map it deliberately. Converting blank to undefined removes the caller's intent to clear; Number("") creates zero, which incorrectly claims a known salary.

Cross-field validation belongs after merging a partial update with stored data. A request containing only salary_max=50 can violate the saved salary_min=100 even if the request schema sees only one field. The existing merged salary guard is retained and tested. Real YYYY-MM-DD validation compares the parsed label, so February 30 cannot silently roll into March.

A status command sets a desired state. Repeating the current state now returns that same record without updating updated_at. Other transitions still use ALLOWED_TRANSITIONS. This is a narrow retry guarantee; POST creation still needs a separate idempotency design. JWT ownership checks remain on every application path. JOB_TRACK_DATA_DIR lets tests use a fresh temporary database instead of touching the development data directory.

## Invariants: a precise way to describe correctness

An invariant is a rule that must remain true before and after an operation. “The app works” is too broad to test. “A failed import writes no records” or “editing preserves the record id” gives you something observable. For this project, derive your invariants from this behavior:

> Blank optional edits explicitly clear nullable fields, omitted fields remain unchanged, blank salaries remain null, and real dates are validated. IDs and sorting are deterministic; a repeated same-status transition returns the existing record without touching its timestamp. Login, registration and protected-route selectors now read stable scalar values, avoiding a Zustand render loop.

Turn each sentence into a small state table. The columns are initial state, input, expected final state and expected feedback. Include one rejected input and one retry/repeated action where relevant. A useful invariant should be meaningful even if the implementation changes from an array to a database or from one UI component to another.

## Validation versus normalization

Validation rejects values the operation cannot accept. Normalization converts acceptable values to the representation the rest of the program expects. Trimming a comparison string is normalization; rejecting an empty required field is validation. Neither operation should silently invent facts. If a quantity is free-form text, do not guess a numerical interpretation. If an imported record is malformed, do not quietly save only the convenient subset unless that is the explicit product policy.

Apply this distinction to the data model:

Users authenticate with a JWT and own applications in SQLite. Each application stores company, role, location, URL, salary range, applied/next-step dates, status and notes. ALLOWED_TRANSITIONS defines valid workflow moves. The selected project is the root client/server app, not the other nested projects in this folder.

Which fields can be omitted? Which can be empty? Which have a bounded vocabulary? Which have stable identity? Write those answers down before adding another conditional. A schema is simply an explicit description of that expected shape and meaning.

## State transitions and failure boundaries

Every change has an ordering. If memory changes first and persistence fails, the UI can show data that will disappear after reload. If persistence succeeds first and rendering fails, the stored data may be correct while the screen is stale. There is no universal answer for every feature, but the choice must be deliberate and observable. The worked change makes one specific promise; the tests check that promise.

A promise represents an operation that completes later. `await` does not make it infallible or atomic; it gives the caller a place to handle success and rejection. Similarly, calling several functions inside one `try` block does not create a database transaction. Atomicity must come from a storage operation or transaction boundary that actually provides it.

## Identity, representation and derived values

Keep a stable id when updating an existing record. Compute display-only values from authoritative data when feasible, so there are fewer independently mutable facts to keep synchronized. Be careful when converting between strings and numbers: `Number('')` is zero, JSON cannot faithfully represent Infinity, and a date string can have different semantics from a timestamp. The specific conversions in this lesson are visible in the worked source, so step through them with a concrete value.

## Small design decisions deserve explanations

Before extracting a new abstraction, explain what repeated responsibility it would own. A helper that merely renames one expression may add little. A pure validator or one transaction boundary can make an important guarantee easier to test. Prefer an explanation tied to this project’s behavior over a rule such as “all code must use a particular pattern.”

Write a short decision note: “We chose X because it preserves Y under Z. It does not yet solve W.” Use the limitations in the worked example to fill in those letters. This is the beginning of engineering judgment: choosing a bounded solution and accurately describing its limits.

## `undefined`, `null` and absent: three states of a partial update

A `PUT /api/applications/:id` body can say three different things about `location`: the key is **absent** (keep what is stored), the key is **`""`** (the user cleared the field), or the key has a **value**. JSON has no `undefined`, so "absent" is expressed by leaving the key out, and Zod has to turn `""` into an explicit "clear" that the route can tell apart from "not sent". That is what the `.or(z.literal("").transform(() => null))` branch does (`server/src/validation.js:31-37`):

```js
const optionalUrlSchema = z
  .string()
  .trim()
  .url()
  .max(500)
  .optional()
  .or(z.literal("").transform(() => null));
```

The same branch appears on `optionalDateSchema` (line 29), `location` (line 48) and `notes` (line 66). The route then merges with the three states in mind (`server/src/routes/applications.js:156-168`): `data.location !== undefined ? data.location || null : existing.location`. Absent -> keep; `null` -> clear; value -> replace. SQLite stores `null` as `NULL`, so a cleared field reads back as `null`, never as `""` or `0`.

Salaries need one more step because `z.coerce.number()` calls `Number(value)`, and `Number("")` is `0`. A `z.preprocess` maps `""` (and `null`) to `null` *before* coercion runs (`server/src/validation.js:50-57`), and `.nullable()` lets that `null` through. Blank must not become zero; that is the first test's whole point.

Dates have a similar trap. `Date.parse("2026-02-30")` is a finite number in V8: it silently rolls over to March 2. So `realDate` (`server/src/validation.js:18-21`) also checks that formatting the parsed date gives back the same label:

```js
const realDate = (value) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
```

**Check:** `node -e "console.log(Number.isFinite(Date.parse('2026-02-30')), new Date('2026-02-30').toISOString().slice(0,10))"` prints `true 2026-03-02`. A finiteness check alone would accept the date; the round-trip comparison is what rejects it.

### Where the contract stops

The three-state rule is enforced by the server only. The React form's `toPayload` (`client/src/components/ApplicationFormModal.jsx:71-85`) maps every blank optional field to `undefined` (`location: values.location || undefined`, and so on), and axios serializes with `JSON.stringify`, which drops `undefined` keys. So a blank field in the edit form becomes an *absent* key, and the server keeps the old value. **Check:** `node -e "console.log(JSON.stringify({company:'Acme', notes: undefined}))"` prints `{"company":"Acme"}`.


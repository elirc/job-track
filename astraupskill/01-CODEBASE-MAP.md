# Codebase map and reading order

[Course index](README.md)

## The problem this project solves

Blank optional fields transformed to undefined and could not be cleared by partial updates; blank salary coerced to zero. Date shape checks accepted impossible dates and repeated same-status transitions returned an error. The improvement you will study is: Blank optional edits explicitly clear nullable fields, omitted fields remain unchanged, blank salaries remain null, and real dates are validated. IDs and sorting are deterministic; a repeated same-status transition returns the existing record without touching its timestamp. Login, registration and protected-route selectors now read stable scalar values, avoiding a Zustand render loop.

## Data model

Users authenticate with a JWT and own applications in SQLite. Each application stores company, role, location, URL, salary range, applied/next-step dates, status and notes. ALLOWED_TRANSITIONS defines valid workflow moves. The selected project is the root client/server app, not the other nested projects in this folder.

An object is a named collection of fields. An array is an ordered collection of values. An id answers “which record?”; an index answers “where is it in this array right now?” Those questions are different whenever the list can be filtered, reordered or edited. Persisted data is the form that must survive a process/page restart. Derived data can be recomputed from that persisted state.

## Trace one action

1. A React form, button or test sends a concrete operation.
2. The client serializes editable values as an HTTP request.
3. The server validates runtime input and the relevant record relationships.
4. The repository or model reads authoritative state and performs the documented change.
5. The storage boundary commits or rejects the operation.
6. The response or broadcast gives the client its observed result.

```mermaid
flowchart LR
    A[Input or user action] --> B[Validate and normalize]
    B --> C[Compute intended change]
    C --> D[Commit at the state boundary]
    D --> E[Return or render observed state]
    B --> F[Explain invalid input]
    D --> G[Handle a failed write]
```

This diagram names responsibilities, not necessarily separate files. A small browser program can keep them in app.js. A larger API spreads them across controllers, services and models. Follow the actual sequence above rather than assuming every repository has the same architecture.

## Where to read first

1. [server/src/validation.js](../server/src/validation.js): locate `realDate` (lines 18-21) and `optionalDateSchema` (lines 23-29) and read their inputs, branches and return values.
2. [server/src/routes/applications.js](../server/src/routes/applications.js): the PUT handler (lines 126-208), especially the `merged` block (156-168) and the post-merge salary guard (171-181), then the transition no-op (228-230).
3. [test/applications.test.js](../test/applications.test.js): read the four scenario names (lines 44, 67, 89, 111) before the helper code.
4. [client/src/components/ApplicationFormModal.jsx](../client/src/components/ApplicationFormModal.jsx): `toPayload` (lines 71-85). Compare what the form sends with what the server is ready to accept; they disagree about blank fields.
5. The root [README](../README.md): connect setup and the larger application workflow.

## Source navigation

- [client/src/App.jsx](../client/src/App.jsx)
- [client/src/components/ApplicationFormModal.jsx](../client/src/components/ApplicationFormModal.jsx)
- [client/src/components/Layout.jsx](../client/src/components/Layout.jsx)
- [client/src/components/ProtectedRoute.jsx](../client/src/components/ProtectedRoute.jsx)
- [client/src/components/StatCard.jsx](../client/src/components/StatCard.jsx)
- [client/src/lib/api.js](../client/src/lib/api.js)
- [client/src/main.jsx](../client/src/main.jsx)
- [client/src/pages/ApplicationsPage.jsx](../client/src/pages/ApplicationsPage.jsx)
- [client/src/pages/DashboardPage.jsx](../client/src/pages/DashboardPage.jsx)
- [client/src/pages/LoginPage.jsx](../client/src/pages/LoginPage.jsx)
- [client/src/pages/RegisterPage.jsx](../client/src/pages/RegisterPage.jsx)
- [client/src/store/authStore.js](../client/src/store/authStore.js)
- [client/src/utils/status.js](../client/src/utils/status.js)
- [client/vite.config.js](../client/vite.config.js)
- [server/src/constants.js](../server/src/constants.js)
- [server/src/db.js](../server/src/db.js)
- [server/src/middleware/auth.js](../server/src/middleware/auth.js)
- [server/src/routes/applications.js](../server/src/routes/applications.js)
- [server/src/routes/auth.js](../server/src/routes/auth.js)
- [server/src/routes/dashboard.js](../server/src/routes/dashboard.js)
- [server/src/server.js](../server/src/server.js)
- [server/src/utils.js](../server/src/utils.js)
- [server/src/validation.js](../server/src/validation.js)

Skip `client/src/main.ts`, `client/src/counter.ts` and `client/src/style.css`: they are Vite TypeScript template leftovers. `client/index.html` loads `/src/main.jsx`, so they never run.

## A practical reading technique

At each function boundary, write down the value coming in, the value going out and any side effect. A side effect includes a storage write, SQL query, network request, timer registration or DOM update. If a function calls another function, inspect only that next dependency until you can finish the chosen trace. Return to unrelated files later.

For this lesson, start with: **Create an application with blank salary fields: both are null. PUT notes and next_step_date as empty strings: both clear while company remains. After setting salary 100–200, a partial max=50 edit returns 400. Repeating the current status leaves updated_at unchanged; another signed-in user cannot edit the record.** Mark where the id, time, amount or other important value changes representation. For example, JSON serializes values into text; a date field may be a calendar string; SQL aggregates may return a different type from individual rows. Representation changes are common bug locations.

## Check your understanding

Without reading the solution, answer: Who owns the mutable state? Which input is untrusted? Which function first decides whether the operation is valid? What survives reload or restart? What observation would prove that the operation partially failed? Point to a source file for each answer, rather than describing a generic app from memory.

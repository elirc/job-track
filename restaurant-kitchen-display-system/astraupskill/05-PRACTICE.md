# Practice toward independent CRUD feature ownership

These are learner extensions, not claims about features already implemented. Attempt each exercise before opening [the solution guide](06-SOLUTIONS-AND-REVIEW.md). Keep the change small enough that you can explain its acceptance criteria, touched boundaries, and evidence in one review.

Each exercise that names a **Check** gives a grep you can run from the project folder without installing anything; it shows the starting state your change should alter.

## 1. Add a meaningful workflow example

Write a test for an order containing two burgers and one fries. Mark burgers unavailable globally. Both burger items should become eighty-sixed, fries should remain queued, the parent should be in progress, and the affected-order list should contain the parent once. Verify that restoring burger availability allows new orders but does not rewrite the historical items.

Acceptance: assert item states, parent summary, affected-order identity, and the number of parent notifications. Use the public API for mutations. Direct SQL may inspect evidence, but it should not perform the action the test claims to exercise. This first task builds confidence reading the current code without requiring a new architecture.

## 2. Make manual 86 retries explicit

The current manual 86 endpoint can receive the same request again after a lost response, and today it does not notice. The status route rejects an already-86d item (`api.js:229`), but the 86 route only rejects `ready` items (`api.js:290`). A second 86 on an `eighty_sixed` item therefore overwrites `notes` and `updated_at`, appends another `order_item.eighty_sixed` audit row, and emits `item_updated` plus `order_updated` again.

**Check:** `grep -n "existing.is_eighty_sixed\|existing.status === 'ready'" server/src/routes/api.js` prints line 229 (status route) and line 290 (86 route), and no `is_eighty_sixed` guard in the 86 route.

Decide whether repeating an identical terminal action should return the existing result or reject with a documented conflict. If you choose replay behavior, preserve the original audit record and avoid duplicate notifications for a no-op.

Acceptance: repeat the same request, then repeat it with a changed reason. State the intended contract for each case and test the row, audit count, timestamps, and response. Do not assume that setting the same status twice is automatically harmless when the action also appends history.

## 3. Add safe order-intake retries

A delivery channel sends an order, loses the 201 response, and retries. Introduce an external order key scoped to the intake source. Store that key with the normalized payload identity and the created order in one transaction. Return the existing order for a matching replay; reject a changed payload under the same scoped key.

Acceptance: two matching requests create one parent and one set of items; changed item lines or timing target are detected; the same external key in another source is independent; concurrent requests cannot create duplicates. Use a database unique constraint as the final authority. An application lookup followed by an insert without a constraint leaves a race.

**Check:** `grep -n "UNIQUE" server/src/db/database.js` prints only line 18 (`name TEXT NOT NULL UNIQUE` on `menu_items`); `orders` has no external-key column or constraint yet.

## 4. Keep the board usable after many shifts

Add an archive or completed-order retention view and a paginated active-order API. Define a stable ordering with a unique tie-breaker, especially when several orders have the same priority and due time. Preserve the station board's active-item semantics and make the UI explain when more results exist.

Acceptance: no duplicate or missing items when stepping through pages in a fixed dataset; consistent empty results; invalid page inputs rejected; active filters preserved; an index justified by the actual query plan. Consider how priority changes between requests affect pagination and document that behavior. Do not claim a stable snapshot across arbitrary concurrent mutations unless you implement one.

## 5. Make browser refresh behavior predictable

Add a request-generation or cancellation strategy so an older load cannot overwrite a newer result. Preserve the user's form while refreshing board data. Replace native prompts with accessible dialogs that have clear submit and cancel behavior, validation messages, focus management, and disabled submitting states.

Acceptance: a delayed older response does not replace newer state; cancelling either 86 action sends no mutation; failed mutations retain the user's reason; keyboard users can complete and cancel the dialog. Add browser or component tests that control the relevant asynchronous behavior. A successful bundle alone is insufficient for this exercise.

## 6. Design event delivery and authorization as a capstone

If reliable notification delivery is required, implement an outbox record inside the database transaction and a dispatcher with retry tracking. Separately define authenticated restaurant/station ownership and enforce it on HTTP and socket access. CORS only controls cooperating browsers' cross-origin access; it does not authenticate a caller.

Acceptance: a process stopping after commit leaves an outbox record for later delivery; duplicate delivery does not corrupt the consumer; another restaurant cannot read or mutate your tickets; a socket subscription cannot bypass the HTTP ownership rule. Include a deployment/rollback note and explain why your test environment supports the claims you make.

**Check:** `grep -rnE "auth|token" server/src` prints nothing (exit code 1): no route or socket handler identifies the caller, and `emit` (`api.js:36-42`) uses `io.emit`, which broadcasts every ticket to every connected socket.

## 7. Make the priority change a compare-and-set

Starting state: `PATCH /orders/:orderId/priority` (`api.js:188-211`) checks existence outside the transaction and accepts any bump regardless of what the client last saw (02, "The check that is outside the transaction"). Change the route so the client sends the `updated_at` it loaded (body field or `If-Unmodified-Since`), the `UPDATE` carries `AND updated_at = ?`, and `changes === 0` becomes 404 when the row is gone and 409 when it changed. Remember that `recomputeOrder` and `refreshLateFlags` also write `updated_at`, so an item status change or a newly late order will correctly invalidate a stale bump.

Acceptance: a test that changes the row's `updated_at` between the client's read and its PATCH gets 409 and the priority is unchanged; a test that deletes the order row with direct SQL in between gets 404 (there is no delete route); the existing priority rollback test still passes; the audit row is written only on the 200 path.

**Check:** `grep -n "AND updated_at = ?" server/src/routes/api.js` prints nothing (exit code 1) before your change and one line after it.

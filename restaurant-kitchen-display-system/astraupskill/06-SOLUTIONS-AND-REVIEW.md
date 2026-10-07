# Hints, solutions, and review criteria

Use this chapter to examine your reasoning after an attempt. The examples describe acceptable approaches, not finished patches that were silently added to the app. Your implementation should be supported by tests against the boundary it promises to improve.

## The multi-item case, as the suite states it

Exercise 1 extends this shipped regression, which uses separate single-burger and burger-plus-fries orders rather than one order with two burgers. Affected orders are compared as a set, the already-ready item keeps its status, notifications are counted per event type, and a new order for the unavailable item is refused. From `server/test/kds.test.cjs:92-107`:

```js
test('global menu 86 commits all active orders and preserves ready items', async () => {
  const first = await order(['burger']);
  const second = await order(['burger', 'fries']);
  const ready = await order(['burger']);
  await request(`/order-items/${ready.items[0].id}/status`, 'PATCH', { status: 'ready' });
  notifications.length = 0;
  const result = await request('/menu-items/burger/availability', 'PATCH', { isAvailable: false, reason: 'Sold out' });
  assert.equal(result.status, 200);
  assert.deepEqual(new Set(result.body.affectedOrders), new Set([first.id, second.id]));
  assert.equal((await request(`/orders/${first.id}`)).body.order.status, 'ready');
  assert.equal((await request(`/orders/${second.id}`)).body.order.status, 'in_progress');
  assert.equal((await request(`/orders/${ready.id}`)).body.order.items[0].status, 'ready');
  assert.equal(notifications.filter(x => x.event.type === 'order_updated').length, 2);
  assert.equal(notifications.filter(x => x.event.type === 'menu_item_updated').length, 1);
  assert.equal((await request('/orders', 'POST', { channel: 'phone', items: [{ menuItemId: 'burger' }] })).status, 400);
});
```

## Multi-item global availability

Create the order through the API with burger, burger, and fries lines. Save the order and item IDs from the response. After the availability PATCH, find items by menu-item ID rather than assuming randomly generated IDs sort in creation order. Both burgers should be eighty-sixed, fries queued, and the parent in progress. The affected-order response and parent notification should each identify the order once.

When availability returns to true, historical items should stay eighty-sixed. Availability controls future intake; it does not automatically resurrect a ticket decision made during service. This distinction is a common CRUD modeling lesson: changing a reference record should not casually rewrite historical facts.

## Terminal-action retries

A replay design can read the existing terminal item, compare the accepted reason policy, and return its existing representation without another write. Decide whether reason is part of identity or whether changing it requires a separate amendment endpoint. If a second request appends another event or changes the timestamp, it is not a no-op even if the status text remains identical.

Keep the state check and mutation in a concurrency-safe boundary. The current handlers validate existing state before their write transaction, which is adequate for this synchronous single-server teaching path but does not establish a cross-process compare-and-set rule. A stronger design can use a conditional SQL UPDATE and check the affected-row count, or begin an appropriate transaction before reading and applying the transition.

## Intake idempotency

A robust schema gives the external key an explicit source scope and a unique constraint. Normalize the payload deliberately: decide whether item ordering is meaningful, whether repeated lines represent quantity, and whether absent notes equal empty notes. Do not sort or deduplicate lines without a product reason; two burgers may be two intended portions.

Within a transaction, an existing key with matching normalized input returns the stored order. A changed payload produces a conflict. A new key inserts the parent, children, audit records, and key mapping together. Test a conflict against the unique constraint rather than relying only on a preflight read. Preserve the original order ID and timestamps on a replay so clients can reconcile uncertain outcomes.

## Pagination and indexes

A cursor should encode the complete ordering position, including a unique final key. If you order by priority rank and due time but omit order ID, equal values can make pages overlap or skip records. Define whether completed orders are excluded by default and expose that filter in the contract.

Read the SQL query plan before adding an index. An index that matches a simple WHERE clause may not fully support a CASE expression used for priority ranking. Explain the tradeoff between a derived rank column, an expression index, and accepting a small sort for this dataset. Avoid asserting that more indexes are always better; writes and storage have costs too.

## Browser request ordering

A request-generation strategy increments a sequence for each new refresh. Before updating React state, the completed request compares its sequence with the latest one. Cancellation can reduce wasted work, but a generation check still clarifies which response is allowed to publish. Scope the decision across the whole board refresh if the UI is meant to present one refresh generation.

An accessible dialog should distinguish Cancel from an empty reason, preserve entered text after a recoverable server rejection, and restore focus to its trigger when closed. Test the observable behavior: no PATCH after Cancel, correct body after Submit, and an error the user can act on. Avoid tests that only assert the name of a click handler.

## Outbox and ownership

Write an outbox row in the same transaction as the kitchen mutation. A dispatcher reads undelivered rows, attempts delivery, and records progress. A crash can cause duplicate attempts, so consumers need stable event IDs and duplicate handling. An emitted socket event alone is not durable evidence of receipt by every screen.

Authorization needs a trusted identity and a relationship between that identity and each restaurant or station. Apply the same ownership rule to HTTP reads, writes, and socket subscriptions. A hidden frontend button or an allowed CORS origin does not establish that relationship.

## Compare-and-set priority

Inside the transaction, run the conditional `UPDATE` and read `info.changes` from better-sqlite3's `run()` result. When it is 0, select the row by ID alone: no row means 404, a row with a different `updated_at` means 409. Return a result object from the callback before `recordEvent` on the 0 path, so no audit row is written and the outer handler (not the generic 500 error handler) chooses the status code. Return the current row with the 409 so the client can show what changed instead of retrying blindly.

## Review readiness

A strong review explains the user-visible result, the database invariant, the failure case, the transaction boundary, the browser behavior, and the evidence. Ask a peer to invent one counterexample you did not test. If you can evaluate it, adjust the design where necessary, and report the remaining limits without hand-waving, you are practicing mid-level ownership rather than merely completing a coding exercise.

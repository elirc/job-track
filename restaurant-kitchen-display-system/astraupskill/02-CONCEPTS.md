# Concepts behind the kitchen workflow

## Parse a value according to its transport

A query parameter arrives as text. In JavaScript, `Boolean('false')` is true because the string is nonempty. The original `z.coerce.boolean()` therefore made `?includeLateOnly=false` filter to late orders. A user asking for all orders could see none.

The repaired schema accepts exactly the strings `true` and `false`, then converts the accepted value with `value === 'true'`. Missing input remains optional; an unknown spelling such as `banana` receives a validation error. JSON body booleans are a separate contract: the menu availability endpoint already expects a real JSON boolean. Do not use one coercion rule everywhere merely because the domain concept is the same.

Try predicting these results before running the tests:

```text
GET /orders                         -> no late-only filter
GET /orders?includeLateOnly=false   -> no late-only filter
GET /orders?includeLateOnly=true    -> only rows whose late flag is set
GET /orders?includeLateOnly=banana  -> HTTP 400
```

## The check that is outside the transaction

`server/src/routes/api.js:188`:

```js
  router.patch('/orders/:orderId/priority', (req, res) => {
    const data = validateOrRespond(bumpPrioritySchema, req.body, res);
    if (!data) return;

    const existing = db.prepare('SELECT id FROM orders WHERE id = ?').get(req.params.orderId);
    if (!existing) {
      return res.status(404).json({ message: 'Order not found' });
    }

    const updated = db.transaction(() => {
      db.prepare('UPDATE orders SET priority = ?, updated_at = ? WHERE id = ?').run(
        data.priority,
        new Date().toISOString(),
        req.params.orderId
```

The `SELECT id FROM orders WHERE id = ?` that produces the 404 runs *before* `db.transaction`. Be precise about whether that is a bug today. better-sqlite3 is synchronous and the handler (`api.js:188-211`) contains no `await`, so in this single Node process no other request can run between the check and the write; the event loop makes the whole handler atomic. The app also has no route that deletes an order (the only `DELETE` in `server/src` is the `ON DELETE CASCADE` clause in `database.js`). The shape becomes a real bug when either assumption breaks: a second process writing the same SQLite file, an `await` added between check and write, or a future delete/archive route. Then request A could pass the check, lose the row, update zero rows, and still answer 200 with `order: null`.

The more immediate gap is a stale *client*: a screen that loaded the order a minute ago can bump a ticket whose state has since changed, and the server cannot tell. Moving the `SELECT` inside the transaction does not address that. A conditional write does: `UPDATE orders SET priority = ?, updated_at = ? WHERE id = ? AND updated_at = ?` with the `updated_at` the client loaded, where `changes === 0` means "gone or changed", then one more read decides 404 versus 409. That is practice exercise 7.

## Glossary

*Aggregate summary*: the parent order's `status`, `has_eighty_six`, `started_at`, and `ready_at`, derived from its children by `recomputeOrder` (`kdsService.js:12-51`) and then *stored* on the `orders` row, so every child write must recompute it in the same transaction. *Audit event*: a `kitchen_events` row recording what changed (event type, IDs, JSON payload), written in the same transaction; there is no user identity, so it does not record who. *86*: the kitchen word for "no longer available"; `is_eighty_sixed` marks the items it affected. *Terminal state*: a status with no transitions out; here `ready` and `eighty_sixed` (`api.js:29-30`). *Best-effort notification*: a socket emit after commit that may be lost; the database row is the truth. *Outbox*: the row that turns a best-effort notification into a retried one (capstone). *Compare-and-set*: an update whose `WHERE` carries the value the client last saw (exercise 7).

## Parent state is a derived business rule

An order is not ready just because its first item is ready. If burger is ready and fries are queued, the parent is in progress. If burger is eighty-sixed and fries are queued, the parent is also in progress: the workflow has changed, but the ticket is not fully resolved. If every item is ready or eighty-sixed, the parent is ready under this app's operational definition. `has_eighty_six` distinguishes an entirely fulfilled order from one containing unavailable items.

The implementation computes terminal count as ready plus eighty-sixed. It first checks whether every item is terminal, then checks whether any item is active or terminal. Decision order matters: checking partial progress first would prevent completed orders from ever reaching ready. A readiness definition is a product decision; explain it to a reviewer instead of treating the word “ready” as universally obvious.

## A transaction protects a whole promise

Marking a menu item unavailable can change the menu row, many active order items, their parent summaries, and several audit records. Those writes belong to one operation. If the fifth write fails, reporting an error while keeping the first four would leave the kitchen in a confusing state.

`better-sqlite3` transactions run synchronous callbacks. Throwing from inside the callback rolls back its database changes. Do not put an async callback inside this transaction and assume awaited work remains protected: the lifetime of a synchronous wrapper and a promise are different. The repaired routes prepare and execute all relevant SQL synchronously, then return the committed result to the response/notification code.

## A database commit is not event delivery

Socket.IO notifications now occur after the transaction returns. A rolled-back change therefore produces no success notification. This does not guarantee delivery after a successful commit: a process can stop between commit and emit, or a browser can disconnect. The current client repairs missed hints with fresh reads and fallback polling.

If delivery itself becomes a requirement, store an outbox record in the transaction and let a separate dispatcher retry sending it. Consumers then need duplicate handling. An outbox is justified by a stated delivery requirement, not by the presence of a socket library.

## Test failure state, not only error status

The new tests create a SQLite trigger that aborts a chosen audit insert. They snapshot all relevant tables before the request, expect HTTP 500, and compare the full state afterward. They also assert that no change notification was emitted. An assertion of HTTP 500 alone would have passed against the broken implementation even while the priority or item state remained changed.

The tests use an isolated memory database and an actual local HTTP server. This proves more than a mock of `db.transaction`, but it does not prove every competing process schedule, durable restart behavior, or browser interaction. Mid-level ownership means knowing exactly which promise each piece of evidence supports.

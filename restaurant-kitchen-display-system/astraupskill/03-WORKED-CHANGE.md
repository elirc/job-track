# Worked repairs: keep the kitchen's state and explanation consistent

The initial project had no runnable test script. The first step was to make the real application testable without changing its product behavior: an Express application factory, an explicit memory-database option, and tests that listen on an ephemeral local port. The new suite then exposed eight failures before the business fixes. Three other tests already passed, including order-creation rollback. Preserve working behavior while repairing the missing guarantees.

## The repaired query schema

The transport fix is one line: an explicit vocabulary first, then the conversion. Anything outside `'true' | 'false'` now fails validation instead of being coerced. From `server/src/lib/validation.js:22-26`:

```js
const listOrdersSchema = z.object({
  station: z.enum(['grill', 'fryer', 'salad']).optional(),
  status: z.enum(['queued', 'in_progress', 'ready']).optional(),
  includeLateOnly: z.enum(['true', 'false']).transform(value => value === 'true').optional()
});
```

## Fix the transport contract

[validation.js](../server/src/lib/validation.js) previously used general boolean coercion for a query string. A nonempty string containing the word false became true. The new schema validates the allowed textual vocabulary first, then converts it. The regression creates an ordinary order and verifies that explicit false includes it, explicit true excludes it until marked late, and an unknown spelling receives 400.

Notice the sequence: choose a concrete request, state its expected meaning, demonstrate the wrong result, then change the schema. Adding `.optional()` alone would not fix the conversion of a present value. Tests should target the semantic misunderstanding, not merely the presence of a schema call.

## Fix the parent summary

[recomputeOrder](../server/src/lib/kdsService.js) originally counted ready children only when deciding whether all children were terminal. If one child was ready and another remained queued, there were no started/cooking children, so the parent reverted to queued. The repaired partial-progress branch includes terminal children too.

The test uses two items. It marks the first ready and expects the parent to be in progress with no ready timestamp. It marks the second ready and expects a ready parent with a completion timestamp. A separate global-86 case verifies that an eighty-sixed child plus a queued child also counts as progress. These examples define the current product rule; they do not assume all restaurants use identical terminology.

## Group mutation and audit writes

[The router](../server/src/routes/api.js) now wraps priority changes, individual item status changes, manual 86, and global menu availability changes in SQLite transactions. For item changes, the child's row, audit record, and parent's recomputed summary are part of the same operation. For global unavailability, every affected active item and parent joins the same commit.

The global route collects affected order IDs in a Set. This avoids recomputing and notifying the same parent several times when it contains multiple copies of one menu item. Ready items are preserved; restoring menu availability does not undo historical eighty-six decisions on existing tickets.

The transaction returns the final rows to the outer handler. Only then does the handler emit Socket.IO notifications and send JSON. A failed audit insert now rolls back the mutation. The error handler sends a stable generic message while keeping the underlying error available to server logging. It does not expose SQL or filesystem details to the client.

## Verify actual rollback rather than mocking it

[The regression file](../server/test/kds.test.cjs) creates a real SQLite trigger that aborts a selected audit insert. It captures menu, orders, items, and events before the request, expects 500, then compares every captured row afterward. The notification spy must also remain empty. Before the repair, those tests showed changed priority, changed item state, or partial global availability changes despite the error response.

[The startup test](../server/test/startup.test.cjs) checks the separate wiring risk introduced by extracting the application factory. It launches `server.js` with port zero and a memory database, reads the actual bound port, verifies health, and performs a Socket.IO polling handshake. It closes its child process afterward. This supplements the route tests, which do not exercise production startup.

## Correct small browser lifecycle mistakes

Both 86 prompts formerly converted Cancel into an empty optional reason and still sent the mutation. They now return immediately when the prompt result is null. Empty text remains an optional reason; cancellation is a different user intention. The socket effect also clears its pending debounce timer during cleanup, preventing that timer from requesting another refresh after the effect is removed.

These browser edits were reviewed and included in the passing production build. A live browser interaction test is still needed to verify the complete user flow. See [the practice plan](05-PRACTICE.md) for stronger async-refresh and accessibility coverage.

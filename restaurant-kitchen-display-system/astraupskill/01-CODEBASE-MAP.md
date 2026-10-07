# Read the actual request and data paths

Start with [server.js](../server/src/server.js). It creates the HTTP server, attaches Socket.IO, starts the late-alert polling timer (`server.js:12-23`; `LATE_ALERT_POLL_MS`, default 10 s, never below 3 s), and listens on the configured port. [app.js](../server/src/app.js) now constructs the Express application separately: CORS, JSON parsing, optional request logging, health, routes, and JSON error handling. Separating construction from listening makes integration tests possible without creating a second production timer.

## Follow order creation

The [React App](../client/src/App.jsx) collects a channel, ticket name, timing target, and item lines. It trims notes and sends the request through [the HTTP client](../client/src/lib/api.js). The API's [validation module](../server/src/lib/validation.js) checks allowed channel values, target-minute bounds, and the number of item lines. Browser validation helps a person enter data; server validation remains necessary because any HTTP client can call the endpoint.

The [API router](../server/src/routes/api.js) looks up the requested menu rows with bound SQL parameters, rejects missing or unavailable menu items, creates an order ID, and inserts the parent plus child items and routing events in one transaction. Each child captures its menu item's name and station at intake. That is a useful historical snapshot: an order should describe what was ordered even if menu presentation changes later.

The [database module](../server/src/db/database.js) creates four tables:

| Table | What it owns | Example relationship |
| --- | --- | --- |
| `menu_items` | Sellable items, station, current availability | Burger routes to grill |
| `orders` | Channel, priority, due time, aggregate status | One ticket owns several order items |
| `order_items` | Each routed item's lifecycle and notes | Burger and fries progress independently |
| `kitchen_events` | Recorded explanations of mutations | An item moved from cooking to ready |

Foreign-key enforcement is explicitly enabled. The connection uses WAL for the normal file database. The test database is a different in-memory connection, so do not infer filesystem durability from those tests.

## Follow an item change

`PATCH /order-items/:itemId/status` (`api.js:213-276`) validates the requested status and checks the transition table (`TRANSITIONS`, `api.js:25-31`). Queued items may move directly to started, cooking, or ready; started items may move to cooking or ready; cooking items may become ready. Ready and eighty-sixed items are terminal under the current workflow. The database update, audit record, and parent recomputation now share one transaction.

[recomputeOrder](../server/src/lib/kdsService.js) (`kdsService.js:12-51`; the decision is lines 32-37) counts child statuses and updates the parent. All terminal children means ready. Some progress with remaining queued children means in progress. No progressed children means queued. Read both the SQL counts and the JavaScript decision; a correct child update can still produce a wrong parent summary.

The same service file supplies order lists, station boards, menu reads, and late alerts. Station boards join items to their parent orders and select only active item states. Order lists gather parents and then children, avoiding one child query per parent. They remain unpaginated, so a long-running installation needs an archive/list strategy. Note that `GET /alerts/late` (`api.js:336-339`) is not read-only: it calls `refreshLateFlags` (`kdsService.js:53-62`), which runs an `UPDATE orders` before the read. The first regression test relies on that side effect to mark its back-dated order late.

## Follow notifications back to the screen

The router's `emit` helper (`api.js:36-42`) calls `io.emit('kds_event', { type, payload, timestamp })` after a successful transaction, broadcasting to every connected socket. The `type` values are `order_created`, `order_updated`, `item_updated`, and `menu_item_updated` from the router, plus `late_alerts_changed` and `connected` from `server.js`. [The socket client](../client/src/lib/socket.js) receives notifications, while `App.jsx:123-131` ignores the payload and debounces any event into a fresh set of six API reads 250 ms later. A fallback interval (`App.jsx:114`, every 12 s) also reloads data. Notifications are therefore hints to refresh the authoritative database state; the client does not rebuild its entire state from an event log.

The [regression tests](../server/test/kds.test.cjs) exercise HTTP routes against real SQLite with a notification spy. The [startup test](../server/test/startup.test.cjs) launches the real entrypoint and checks HTTP plus the Socket.IO polling handshake on one ephemeral port. Neither opens React in a browser. Draw these boundaries before adding a feature: request validation, database commit, notification send, client refresh, and display are separate steps with different failure modes.

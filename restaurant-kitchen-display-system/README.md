# Restaurant Kitchen Display System (KDS)

Real-time kitchen operations app with multi-channel intake, station routing, item lifecycle tracking, priority bumping, 86 handling, and late-order alerts.

Start the detailed [CRUD and reliability learning course](astraupskill/README.md): code walkthroughs, worked fixes, database failure tests, examples, exercises, and a review rubric.

## Features
- Intake channels: `dine_in`, `delivery_app`, `phone`
- Fan-out: each order item routes to station (`grill`, `fryer`, `salad`)
- Station workflow: `queued -> started -> cooking -> ready`
- Fan-in aggregation: order becomes `ready` only when all items are terminal (`ready` or `eighty_sixed`)
- Priority bumping: `normal`, `high`, `rush`
- Mid-service 86 handling:
  - manual per item
  - global menu-item 86 that auto-updates active queued/started/cooking items
- Timing targets + late alerts (`due_at`, `is_late`)
- WebSocket live updates via Socket.IO

## Stack
- Backend: Node.js + Express + Socket.IO + SQLite (`better-sqlite3`)
- Frontend: React + Vite + Socket.IO client

## Run
```bash
npm install
npm run install:all
npm run dev
```

- Frontend: `http://localhost:5177`
- API: `http://localhost:4300`

## Key API endpoints
- `GET /api/health` (defined in `server/src/app.js`; the rest are in `server/src/routes/api.js`)
- `GET /api/menu-items`
- `PATCH /api/menu-items/:menuItemId/availability`
- `POST /api/orders`
- `GET /api/orders`
- `GET /api/orders/:orderId`
- `PATCH /api/orders/:orderId/priority`
- `PATCH /api/order-items/:itemId/status`
- `PATCH /api/order-items/:itemId/eighty-six`
- `GET /api/stations/:station/board`
- `GET /api/alerts/late`

## Realtime event channel
Server emits a single `kds_event` channel whose `type` is one of:
- `order_created`, `order_updated`, `item_updated`, `menu_item_updated` (after a committed mutation, `server/src/routes/api.js`)
- `late_alerts_changed` (late-alert poll, `server/src/server.js`)
- `connected` (sent to each new socket, `server/src/server.js`)

## Notes
- Seed menu items are inserted automatically on first boot.
- Data lives in `server/data/kds.db`.

## Repeatable checks and current boundaries

Run `npm ci` at the root, then `npm run install:all` (locked installs for server and client), `npm test`, and `npm run build`. The server tests use an isolated in-memory SQLite database and never open the default `server/data/kds.db`. `KDS_DB_PATH` can select a separate database for disposable experiments; see the server environment example.

Mutation, audit, and affected parent-summary writes now commit together. Notifications follow the commit. A partially resolved order stays in progress until all items are terminal. The `includeLateOnly` query accepts the explicit strings `true` and `false`. Cancelling either browser 86 prompt cancels the action.

This remains a local teaching application without authenticated restaurant ownership, durable notification delivery, intake idempotency, or paginated history. The course separates delivered fixes from proposed extensions and records exactly what was tested.

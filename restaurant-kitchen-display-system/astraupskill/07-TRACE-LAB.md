# Trace lab: two stations, one order

This lab connects the database relationships to HTTP behavior. The automated regression suite executed during verification; the manual commands below are a reproducible exercise for you. Run manual experiments against a disposable instance so that clearing or changing kitchen state cannot affect a real workflow.

## Automated trace

```powershell
npm.cmd test --prefix server -- --test-name-pattern="ready plus queued"
npm.cmd test --prefix server -- --test-name-pattern="global menu 86"
```

Open [kds.test.cjs](../server/test/kds.test.cjs) and follow the request helper. It creates real HTTP requests against the application factory. The helper does not bypass the router to mutate an in-memory mock. SQL is used to prepare a controlled failure or inspect database state, while the user action travels through the actual API.

The two-item test creates burger and fries. It marks burger ready, checks the parent's in-progress status, then marks fries ready and checks completion. Before running it, write your expected values for parent status, started_at, ready_at, and each item status. A useful trace includes predictions, observations, and an explanation for any mismatch.

## Manual request sequence

In a server terminal, start an isolated memory instance:

```powershell
$env:KDS_DB_PATH = ':memory:'
npm.cmd start --prefix server
```

The variable applies to that terminal's child process. Stop the server when finished; this instance's data disappears. To return to the normal file database in the same terminal, remove that specific variable with `Remove-Item Env:KDS_DB_PATH` before the next start.

In another PowerShell terminal:

```powershell
$api = 'http://localhost:4300/api'
$body = @{
  channel = 'dine_in'
  ticketName = 'Learning table'
  targetMinutes = 20
  items = @(@{ menuItemId = 'burger' }, @{ menuItemId = 'fries' })
} | ConvertTo-Json -Depth 5
$created = Invoke-RestMethod -Method Post -Uri "$api/orders" -ContentType 'application/json' -Body $body
$order = $created.order
$burger = $order.items | Where-Object menu_item_id -eq 'burger'
$fries = $order.items | Where-Object menu_item_id -eq 'fries'
$ready = @{ status = 'ready' } | ConvertTo-Json
Invoke-RestMethod -Method Patch -Uri "$api/order-items/$($burger.id)/status" -ContentType 'application/json' -Body $ready
Invoke-RestMethod -Uri "$api/orders/$($order.id)"
Invoke-RestMethod -Method Patch -Uri "$api/order-items/$($fries.id)/status" -ContentType 'application/json' -Body $ready
Invoke-RestMethod -Uri "$api/orders/$($order.id)"
```

After the first PATCH, expect one ready item, one queued item, and an in-progress parent. After the second, expect both items ready and a ready parent. The station boards should no longer include the ready items because their queries select only active preparation states.

Now compare `/orders?includeLateOnly=false` with `/orders?includeLateOnly=true`. A fresh completed order is included in the ordinary list and excluded from late alerts. The regression suite creates a deterministic late example by assigning a past due time in its private test database; do not wait twenty minutes to test time-dependent logic when you can control the fixture.

## Observe and explain a failed mutation

Run the rollback-focused tests and inspect their SQLite trigger. The trigger deliberately fails an audit insert after the route has attempted a business update. The expected outcome is a generic 500 response, unchanged table snapshots, and no success notifications. Explain why each of those assertions is necessary.

As an optional browser exercise, run the React client against the same disposable server, cancel an 86 dialog, and inspect the network panel. No mutation should be sent. Submit an actual 86 action and watch the subsequent refresh requests. This browser exercise was not part of the recorded automated checks. It is useful for seeing the boundary between a successful database commit, an emitted hint, and a screen that has actually refreshed.

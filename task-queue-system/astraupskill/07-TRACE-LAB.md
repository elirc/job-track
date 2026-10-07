# Trace lab: accepted work survives a dispatch failure

The automated portion of this lab ran during verification. The full Redis/worker/browser portion is a proposed integration exercise because Redis was unavailable in the verification environment. Both parts are useful, but they answer different questions.

## Automated local guarantee

From the root:

```powershell
npm.cmd test --prefix server -- --test-name-pattern="unavailable queue"
npm.cmd test --prefix server -- --test-name-pattern="uncertain enqueue"
npm.cmd test --prefix server -- --test-name-pattern="new process"
```

Open [outbox.test.cjs](../server/test/outbox.test.cjs). The unavailable-queue case accepts a campaign into real SQLite, makes the controlled queue throw, then inspects pending tracking and outbox state. The campaign still exists. The outbox records an attempt and error so a later flush can retry.

The uncertain-result case is different: the controlled queue stores the job by ID and then throws as though its acknowledgement was lost. The next flush reuses the same ID. The test's queue Map contains one logical job, and SQLite eventually records successful dispatch. This demonstrates the application's key reuse; the actual broker's duplicate-add behavior must be verified separately.

The [persistence test](../server/test/persistence.test.cjs) creates a temporary file database, accepts a campaign in one process, closes that connection, and opens the same file in a second process. Predict one campaign, one pending job, and one pending outbox entry. The test verifies those values and removes only its checked temporary directory afterward.

## Manual full application trace

Use disposable Redis and SQLite state that belongs only to this lab. Set the same absolute `TASK_QUEUE_DB_PATH` for API and worker if overriding the default. Do not use `:memory:` for separate API and worker processes: they would see unrelated databases.

Start Redis (for example `npm.cmd run redis:up`), install dependencies, and run `npm.cmd run dev`. The default API is on port 4100 and the browser on 5175. This request creates a simulation with no random failures:

```powershell
$api = 'http://localhost:4100/api'
$body = @{
  campaignName = 'Dispatch learning trace'
  subject = 'Simulated subject'
  body = 'This processor does not send real email.'
  recipients = @('first@example.test', 'second@example.test')
  failRate = 0
  maxAttempts = 2
  backoffMs = 250
} | ConvertTo-Json -Depth 5
$created = Invoke-RestMethod -Method Post -Uri "$api/campaigns" -ContentType 'application/json' -Body $body
Invoke-RestMethod -Uri "$api/campaigns/$($created.campaign.id)/jobs"
Invoke-RestMethod -Uri "$api/dashboard/summary"
```

The creation response should identify pending dispatch even if a background loop quickly advances the stored rows before your next read. Observe pending, queued, active, and completed as separate states; fast execution may make some intermediate states hard to see. Do not add sleeps to production code merely to make a dashboard animation easier to watch.

Repeat with `failRate = 1` and the same small attempt budget to force terminal simulation failures. Inspect retrying and failed tracking rows, the durable dead-letter record, and the dead-letter queue intent. Requeue one failure and verify a new job ID appears while the old failed row remains unchanged. Resolved on the old dead letter means requeue accepted, not replacement success.

## Explore the outage boundary

With the API still running, make the disposable broker unavailable, then submit another campaign. The campaign should remain visible locally with pending dispatch. Restore the broker and observe recovery. If you restart the compose Redis rather than just blocking it, expect a different result: it runs with persistence off (`docker-compose.yml:6`), so jobs dispatched before the restart are gone, their outbox rows stay marked dispatched, and their tracking rows stay `queued`. That is a real gap, not a lab mistake. Record the job IDs and compare the outbox's dispatched timestamp with worker state. If a worker completes before dispatch marking, its status must not move backward to queued.

This outage experiment, actual BullMQ retries, and browser behavior were not executed in the recorded verification. Save your own versions, commands, observations, and cleanup notes. Avoid deleting or flushing a shared Redis database as a shortcut; isolate the lab's state first.

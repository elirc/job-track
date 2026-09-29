# Worked repair: replace destructive compensation with durable intent

The original campaign route inserted a campaign, awaited `addBulk`, then inserted the tracking rows. Its catch block deleted the campaign if enqueueing or the later tracking insert failed. That deletion could not undo work already accepted by Redis. It also left a timing window where a fast worker had no tracking row to update.

The repair starts by changing the promise of the API. A successful creation means the campaign and its dispatch intent exist durably in SQLite. Redis dispatch is a later operation with its own observable state.

## The single transaction the repair depends on

This is `persistCampaign`, `server/src/lib/campaignCommands.js:19`. The campaign row and every recipient's job/outbox rows are staged inside one `db.transaction`, and the returned object reports `dispatchStatus: 'pending'` — there is no queue call anywhere in this path.

```js
function persistCampaign(data) {
  const recipients = Array.from(new Set(data.recipients.map(value => value.trim().toLowerCase())));
  const campaignId = uuidv4();
  const now = new Date().toISOString();
  const failRate = data.failRate ?? 0.25;
  const maxAttempts = data.maxAttempts ?? 4;
  const backoffMs = data.backoffMs ?? 2000;
  db.transaction(() => {
    db.prepare(`INSERT INTO campaigns (id, name, subject, body, recipient_count, created_at)
      VALUES (?, ?, ?, ?, ?, ?)`).run(campaignId, data.campaignName, data.subject, data.body, recipients.length, now);
    for (const recipientEmail of recipients) stageEmail({
      campaignId, campaignName: data.campaignName, recipientEmail, subject: data.subject, body: data.body, failRate
    }, maxAttempts, backoffMs);
  })();
  return { id: campaignId, name: data.campaignName, subject: data.subject, recipientCount: recipients.length,
    failRate, maxAttempts, backoffMs, createdAt: now, dispatchStatus: 'pending' };
}
```

## Establish two concrete regressions

After adding database isolation, the outbox schema, and a campaign-router factory, two tests ran against the old business behavior and failed. The validation-helper test showed that a failed parse returned a truthy response object instead of null. The campaign test used a controlled unavailable queue and expected local acceptance with pending intent; the old route returned 500 and deleted the campaign.

Those tests did not run a Redis broker. They established the application-level contract and failure handling. The final suite adds real SQLite rollback, controlled acknowledgement loss, and file persistence checks around that contract.

## Commit the campaign before dispatch becomes possible

[Campaign commands](../server/src/lib/campaignCommands.js) now normalize recipients and allocate stable IDs before writing a campaign, pending job rows, and outbox entries in one transaction. A failure while staging a later recipient rolls back the earlier rows too. The HTTP route performs no queue call and returns 201 with `dispatchStatus: 'pending'` after the transaction succeeds.

[The outbox module](../server/src/lib/outbox.js) stores both payload and options, including the job ID. A background loop selects pending entries, sends them to the configured queue, and marks dispatch afterward. An error preserves the entry and records an attempt/error for a later retry. A local running flag prevents overlapping timer ticks from starting duplicate dispatch loops in the same process.

## Preserve newer worker state

The dispatcher marks a job queued only while its tracking row is still pending. In the regression test, the controlled queue calls the real projection functions before returning: active, then completed. The dispatcher's later acknowledgement leaves completed intact. This protects the ordering relationship between two actors rather than merely testing that a SQL UPDATE executes.

The worker checks that its tracking row exists before running the simulated processor. Status projection functions are separated from BullMQ event registration so their database behavior can be tested without starting Redis. Event-registration errors are logged; a durable reconciliation mechanism for missed projection events remains an advanced exercise.

## Use the same pattern for terminal failures and requeues

[Job projection](../server/src/workers/jobProjection.js) groups terminal failed status, the dead-letter row, and dead-letter queue intent in one transaction. The broker is contacted later by the dispatcher. Repeated terminal-failure projection does not create another dead-letter intent for the same original execution.

Requeueing now uses an immediate SQLite transaction to read the unresolved dead letter, stage a fresh job/tracking intent, and mark the old record resolved. A staging failure leaves it unresolved. A second accepted requeue request for that same record receives a conflict. The old failed job remains unchanged so history is preserved.

## Keep operators informed while the broker is unavailable

[Dashboard routes](../server/src/routes/dashboard.js) obtain local counts independently of successful broker reads. They skip remote reads when the connection is not ready and bound the queue-count request when it is attempted. The response identifies whether broker status is available and includes pending dispatch count.

The React dashboard labels pending work separately, and creation/requeue notices say accepted for dispatch. This matters because telling a user “queued successfully” during an outage would overstate what happened. The updated source comment also clarifies that fetching several HTTP panels with Promise.all does not create one transactional snapshot.

## Bound the claim

Stable IDs and retained broker records support retrying uncertain enqueue outcomes. They do not provide exactly-once provider side effects, recovery from lost Redis data, or automatic cleanup of retained records. The [verification chapter](VERIFICATION.md) records nineteen passing tests and a build, while explicitly leaving real Redis execution and browser interaction unverified in this environment.

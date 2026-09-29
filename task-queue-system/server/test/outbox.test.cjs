const { test, before, beforeEach, after } = require('node:test');
const assert = require('node:assert/strict');
process.env.TASK_QUEUE_DB_PATH = ':memory:';
const db = require('../src/db/database');
const { campaignSchema } = require('../src/lib/validation');
const { persistCampaign, requeueDeadLetter } = require('../src/lib/campaignCommands');
const { createOutboxDispatcher } = require('../src/lib/outbox');
const { requireTrackedJob, recordActive, recordCompleted, recordFailure } = require('../src/workers/jobProjection');
const sample = { campaignName: 'Learning campaign', subject: 'Example subject', body: 'Simulated message only', recipients: ['person@example.test'], maxAttempts: 2, failRate: 0 };
before(() => assert.equal(db.name, ':memory:'));
beforeEach(() => db.exec('DROP TRIGGER IF EXISTS fail_intent; DROP TRIGGER IF EXISTS fail_dispatch_mark; DELETE FROM queue_outbox; DELETE FROM dead_letters; DELETE FROM campaign_jobs; DELETE FROM campaigns;'));
after(() => db.close());
function accepted(overrides = {}) {
  const campaign = persistCampaign(campaignSchema.parse({ ...sample, ...overrides }));
  const row = db.prepare("SELECT * FROM queue_outbox WHERE queue_name = 'email' ORDER BY created_at, id").get();
  return { campaign, job: { id: row.id, data: JSON.parse(row.payload_json), opts: JSON.parse(row.options_json), attemptsMade: 0 } };
}
function countedQueue(afterAdd = async () => {}) {
  const jobs = new Map();
  return { jobs, async add(name, data, opts) {
    if (!jobs.has(opts.jobId)) jobs.set(opts.jobId, { name, data, opts });
    await afterAdd(name, data, opts);
    return { id: opts.jobId };
  } };
}

test('normalized duplicate recipients create one tracking row and one intent per recipient', () => {
  const { campaign } = accepted({ recipients: [' Person@example.test ', 'person@example.test', 'other@example.test'] });
  assert.equal(campaign.recipientCount, 2);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM campaign_jobs').get().n, 2);
  const intents = db.prepare('SELECT * FROM queue_outbox').all();
  assert.equal(intents.length, 2);
  for (const row of intents) {
    const options = JSON.parse(row.options_json);
    assert.equal(options.jobId, row.id);
    assert.equal(options.removeOnComplete, false);
    assert.equal(options.removeOnFail, false);
    assert.ok(db.prepare('SELECT id FROM campaign_jobs WHERE queue_job_id = ?').get(row.id));
  }
});

test('failure while staging a later recipient rolls back the entire campaign', () => {
  db.exec("CREATE TRIGGER fail_intent BEFORE INSERT ON queue_outbox WHEN NEW.payload_json LIKE '%second@example.test%' BEGIN SELECT RAISE(ABORT, 'injected intent failure'); END;");
  assert.throws(() => accepted({ recipients: ['first@example.test', 'second@example.test'] }), /injected intent failure/);
  for (const table of ['campaigns', 'campaign_jobs', 'queue_outbox']) assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0);
});

test('unavailable queue keeps dispatch intent and campaign tracking for retry', async () => {
  const { campaign } = accepted();
  const dispatcher = createOutboxDispatcher({ queues: { email: { async add() { throw new Error('Redis unavailable'); } } } });
  assert.deepEqual(await dispatcher.flush(), { dispatched: 0, failed: 1, pending: 1 });
  assert.equal(db.prepare('SELECT status FROM campaign_jobs WHERE campaign_id = ?').get(campaign.id).status, 'pending');
  const row = db.prepare('SELECT * FROM queue_outbox').get();
  assert.equal(row.dispatch_attempts, 1);
  assert.equal(row.last_error, 'Redis unavailable');
});

test('uncertain enqueue result retries the same ID without creating a second logical job', async () => {
  accepted(); let first = true;
  const queue = countedQueue(async () => { if (first) { first = false; throw new Error('Acknowledgement lost after enqueue'); } });
  const dispatcher = createOutboxDispatcher({ queues: { email: queue } });
  assert.equal((await dispatcher.flush()).pending, 1);
  assert.equal((await dispatcher.flush()).pending, 0);
  assert.equal(queue.jobs.size, 1);
  assert.equal(db.prepare('SELECT status FROM campaign_jobs').get().status, 'queued');
});

test('tracking exists before dispatch and a fast completed worker is not reset to queued', async () => {
  const { job } = accepted();
  const queue = countedQueue(async () => {
    requireTrackedJob(job);
    recordActive(job);
    recordCompleted({ ...job, attemptsMade: 1 }, { delivered: true, simulated: true });
  });
  await createOutboxDispatcher({ queues: { email: queue } }).flush();
  assert.equal(db.prepare('SELECT status FROM campaign_jobs').get().status, 'completed');
});

test('failure to mark dispatch after enqueue retains retryable intent and the same queue ID', async () => {
  accepted(); const queue = countedQueue();
  const dispatcher = createOutboxDispatcher({ queues: { email: queue } });
  db.exec("CREATE TRIGGER fail_dispatch_mark BEFORE UPDATE ON queue_outbox WHEN NEW.dispatched_at IS NOT NULL BEGIN SELECT RAISE(ABORT, 'injected mark failure'); END;");
  assert.equal((await dispatcher.flush()).pending, 1);
  assert.equal(db.prepare('SELECT status FROM campaign_jobs').get().status, 'pending');
  db.exec('DROP TRIGGER fail_dispatch_mark;');
  assert.equal((await dispatcher.flush()).pending, 0);
  assert.equal(queue.jobs.size, 1);
});

test('terminal failure persists dead letter and notification intent together only once', () => {
  const { job } = accepted(); const failed = { ...job, attemptsMade: 2 };
  recordFailure(failed, new Error('Simulated failure'));
  recordFailure(failed, new Error('Simulated failure'));
  assert.equal(db.prepare('SELECT status FROM campaign_jobs').get().status, 'failed');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM dead_letters').get().n, 1);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM queue_outbox WHERE queue_name = 'dead-letter'").get().n, 1);
});

test('transient failure updates retry status without producing a terminal dead letter', () => {
  const { job } = accepted();
  recordFailure({ ...job, attemptsMade: 1 }, new Error('Temporary simulation failure'));
  assert.equal(db.prepare('SELECT status FROM campaign_jobs').get().status, 'retrying');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM dead_letters').get().n, 0);
});

test('requeue commits one new intent and preserves original failed history', () => {
  const { job } = accepted(); recordFailure({ ...job, attemptsMade: 2 }, new Error('Simulated failure'));
  const dead = db.prepare('SELECT * FROM dead_letters').get();
  const nextId = requeueDeadLetter(dead.id);
  assert.notEqual(nextId, job.id);
  assert.equal(db.prepare('SELECT status FROM campaign_jobs WHERE queue_job_id = ?').get(job.id).status, 'failed');
  assert.equal(db.prepare('SELECT status FROM campaign_jobs WHERE queue_job_id = ?').get(nextId).status, 'pending');
  assert.equal(db.prepare('SELECT resolved FROM dead_letters WHERE id = ?').get(dead.id).resolved, 1);
  assert.throws(() => requeueDeadLetter(dead.id), error => error.status === 409);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM campaign_jobs').get().n, 2);
});

test('failed requeue staging leaves dead letter unresolved and adds no tracking row', () => {
  const { job } = accepted(); recordFailure({ ...job, attemptsMade: 2 }, new Error('Simulated failure'));
  const dead = db.prepare('SELECT * FROM dead_letters').get();
  db.exec("CREATE TRIGGER fail_intent BEFORE INSERT ON queue_outbox WHEN NEW.job_name = 'send-email-requeue' BEGIN SELECT RAISE(ABORT, 'injected requeue failure'); END;");
  assert.throws(() => requeueDeadLetter(dead.id), /injected requeue failure/);
  assert.equal(db.prepare('SELECT resolved FROM dead_letters WHERE id = ?').get(dead.id).resolved, 0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM campaign_jobs').get().n, 1);
});

test('offline readiness and overlapping ticks do not start duplicate local dispatch loops', async () => {
  accepted(); let calls = 0; let release;
  const gate = new Promise(resolve => { release = resolve; });
  const queue = countedQueue(async () => { calls++; await gate; });
  let ready = false;
  const dispatcher = createOutboxDispatcher({ queues: { email: queue }, isReady: () => ready });
  assert.equal((await dispatcher.flush()).pending, 1);
  assert.equal(calls, 0);
  ready = true;
  const first = dispatcher.flush();
  assert.equal((await dispatcher.flush()).pending, 1);
  assert.equal(calls, 1);
  release(); await first;
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM queue_outbox WHERE dispatched_at IS NULL').get().n, 0);
});

test('worker rejects an untracked job before running its processor', () => {
  assert.throws(() => requireTrackedJob({ id: 'missing', data: { campaignId: 'unknown' } }), /tracking row/);
});

test('terminal dead-letter staging failure rolls back status and the dead-letter record', () => {
  const { job } = accepted(); recordActive(job);
  db.exec("CREATE TRIGGER fail_intent BEFORE INSERT ON queue_outbox WHEN NEW.queue_name = 'dead-letter' BEGIN SELECT RAISE(ABORT, 'injected dead letter failure'); END;");
  assert.throws(() => recordFailure({ ...job, attemptsMade: 2 }, new Error('Simulated failure')), /injected dead letter failure/);
  assert.equal(db.prepare('SELECT status FROM campaign_jobs').get().status, 'active');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM dead_letters').get().n, 0);
});

test('dead-letter broker failure does not erase the durable operator record', async () => {
  const { job } = accepted(); recordFailure({ ...job, attemptsMade: 2 }, new Error('Simulated failure'));
  const dispatcher = createOutboxDispatcher({ queues: {
    email: countedQueue(), 'dead-letter': { async add() { throw new Error('Dead-letter queue unavailable'); } }
  } });
  const result = await dispatcher.flush();
  assert.equal(result.dispatched, 1);
  assert.equal(result.failed, 1);
  assert.equal(db.prepare('SELECT resolved FROM dead_letters').get().resolved, 0);
  assert.equal(db.prepare('SELECT status FROM campaign_jobs').get().status, 'failed');
});

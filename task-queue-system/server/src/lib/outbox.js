const { v4: uuidv4 } = require('uuid');
const db = require('../db/database');

function stageQueueJob({ queueName = 'email', jobName = 'send-email', data, attempts = 4, backoffMs = 2000, jobId = uuidv4() }) {
  const options = {
    jobId, attempts, backoff: { type: 'exponential', delay: backoffMs },
    // Keep IDs available for deduplication if enqueue succeeds but its acknowledgement is lost.
    removeOnComplete: false, removeOnFail: false
  };
  db.prepare(`INSERT INTO queue_outbox (id, queue_name, job_name, payload_json, options_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?)`).run(jobId, queueName, jobName, JSON.stringify(data), JSON.stringify(options), new Date().toISOString());
  return jobId;
}

function pendingDispatchCount() {
  return db.prepare('SELECT COUNT(*) AS n FROM queue_outbox WHERE dispatched_at IS NULL').get().n;
}

function createOutboxDispatcher({ queues, isReady = () => true, batchSize = 100 }) {
  let running = false;
  async function flush() {
    if (running || !isReady()) return { dispatched: 0, failed: 0, pending: pendingDispatchCount() };
    running = true;
    let dispatched = 0, failed = 0;
    try {
      const rows = db.prepare(`SELECT * FROM queue_outbox WHERE dispatched_at IS NULL
        ORDER BY created_at, id LIMIT ?`).all(batchSize);
      for (const row of rows) {
        if (!isReady()) break;
        try {
          const queue = queues[row.queue_name];
          if (!queue) throw new Error('Unknown outbox queue');
          await queue.add(row.job_name, JSON.parse(row.payload_json), JSON.parse(row.options_json));
          db.transaction(() => {
            const now = new Date().toISOString();
            db.prepare(`UPDATE queue_outbox SET dispatched_at = ?, dispatch_attempts = dispatch_attempts + 1, last_error = NULL
              WHERE id = ? AND dispatched_at IS NULL`).run(now, row.id);
            // A fast worker may already be active/completed before add() returns.
            db.prepare(`UPDATE campaign_jobs SET status = 'queued', updated_at = ?
              WHERE queue_job_id = ? AND status = 'pending'`).run(now, row.id);
          })();
          dispatched++;
        } catch (error) {
          db.prepare(`UPDATE queue_outbox SET dispatch_attempts = dispatch_attempts + 1, last_error = ?
            WHERE id = ? AND dispatched_at IS NULL`).run(String(error.message || error).slice(0, 1000), row.id);
          failed++;
        }
      }
      return { dispatched, failed, pending: pendingDispatchCount() };
    } finally {
      running = false;
    }
  }
  return { flush };
}

function startOutboxDispatch(options, { intervalMs = 1000, logger = console } = {}) {
  const dispatcher = createOutboxDispatcher(options);
  const tick = () => { void dispatcher.flush().catch(error => logger.error('[outbox] dispatch failed', error)); };
  tick();
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return { flush: dispatcher.flush, stop: () => clearInterval(timer) };
}

module.exports = { stageQueueJob, pendingDispatchCount, createOutboxDispatcher, startOutboxDispatch };

const db = require('../db/database');
const { stageQueueJob } = require('../lib/outbox');

function requireTrackedJob(job) {
  const row = db.prepare('SELECT campaign_id FROM campaign_jobs WHERE queue_job_id = ?').get(String(job.id));
  if (!row || row.campaign_id !== job.data.campaignId) throw new Error('Job tracking row is missing or belongs to another campaign');
}

function writeStatus(job, status, error, result, terminal) {
  requireTrackedJob(job);
  const now = new Date().toISOString();
  db.prepare(`UPDATE campaign_jobs SET status = ?, attempts_made = ?, error_message = ?, result_payload = ?,
    updated_at = ?, processed_at = ? WHERE queue_job_id = ?`)
    .run(status, job.attemptsMade, error, result == null ? null : JSON.stringify(result), now, terminal ? now : null, String(job.id));
}

function recordActive(job) { writeStatus(job, 'active', null, null, false); }
function recordCompleted(job, result) { writeStatus(job, 'completed', null, result, true); }
function recordFailure(job, error) {
  const maxAttempts = job.opts.attempts || 1;
  const terminal = job.attemptsMade >= maxAttempts;
  const reason = error?.message || 'Unknown worker error';
  db.transaction(() => {
    writeStatus(job, terminal ? 'failed' : 'retrying', reason, null, terminal);
    if (!terminal) return;
    const payload = { ...job.data, maxAttempts,
      backoffMs: typeof job.opts.backoff === 'object' ? job.opts.backoff.delay : 2000 };
    const inserted = db.prepare(`INSERT OR IGNORE INTO dead_letters
      (original_queue_job_id, campaign_id, recipient_email, reason, payload, resolved, created_at)
      VALUES (?, ?, ?, ?, ?, 0, ?)`).run(String(job.id), payload.campaignId, payload.recipientEmail,
        reason, JSON.stringify(payload), new Date().toISOString());
    if (inserted.changes) stageQueueJob({ queueName: 'dead-letter', jobName: 'dead-letter-email',
      data: { originalQueueJobId: String(job.id), ...payload, reason } });
  })();
}

module.exports = { requireTrackedJob, recordActive, recordCompleted, recordFailure };

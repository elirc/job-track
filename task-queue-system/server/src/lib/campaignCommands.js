const { v4: uuidv4 } = require('uuid');
const db = require('../db/database');
const { stageQueueJob } = require('./outbox');

class CommandError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function stageEmail(data, maxAttempts, backoffMs, jobName = 'send-email') {
  const id = stageQueueJob({ data, attempts: maxAttempts, backoffMs, jobName });
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO campaign_jobs (campaign_id, queue_job_id, recipient_email, status, attempts_made,
    max_attempts, created_at, updated_at) VALUES (?, ?, ?, 'pending', 0, ?, ?, ?)`)
    .run(data.campaignId, id, data.recipientEmail, maxAttempts, now, now);
  return id;
}

// Call with the validated campaign contract. All recipient tracking and dispatch intent commit together.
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

function requeueDeadLetter(id) {
  return db.transaction(() => {
    const deadLetter = db.prepare('SELECT * FROM dead_letters WHERE id = ?').get(id);
    if (!deadLetter) throw new CommandError(404, 'Dead letter not found');
    if (deadLetter.resolved) throw new CommandError(409, 'Dead letter already has a requeue request');
    const payload = JSON.parse(deadLetter.payload);
    const jobId = stageEmail({ campaignId: payload.campaignId, campaignName: payload.campaignName,
      recipientEmail: payload.recipientEmail, subject: payload.subject, body: payload.body, failRate: payload.failRate
    }, payload.maxAttempts ?? 4, payload.backoffMs ?? 2000, 'send-email-requeue');
    db.prepare('UPDATE dead_letters SET resolved = 1, resolved_at = ? WHERE id = ?')
      .run(new Date().toISOString(), id);
    return jobId;
  }).immediate();
}

module.exports = { CommandError, persistCampaign, requeueDeadLetter };

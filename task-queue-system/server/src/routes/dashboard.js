const express = require('express');
const db = require('../db/database');
const { CommandError, requeueDeadLetter } = require('../lib/campaignCommands');
const { pendingDispatchCount } = require('../lib/outbox');
const { idParamSchema, listQuerySchema, validateOrRespond } = require('../lib/validation');

function createDashboardRouter({ emailQueue, deadLetterQueue, isReady = () => true }) {
const router = express.Router();
const asyncRoute = handler => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
async function bounded(promise, milliseconds) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('Queue status timeout')), milliseconds);
    })]);
  } finally { clearTimeout(timer); }
}

router.get('/summary', asyncRoute(async (_req, res) => {
  let emailCounts = {}, deadLetterCounts = {}, queueAvailable = false;
  if (isReady()) {
    try {
      [emailCounts, deadLetterCounts] = await bounded(Promise.all([
        emailQueue.getJobCounts('waiting', 'active', 'completed', 'failed', 'delayed', 'paused'),
        deadLetterQueue.getJobCounts('waiting', 'active', 'completed', 'failed', 'delayed')
      ]), 1000);
      queueAvailable = true;
    } catch (_error) {
      // Local durable state stays visible even while Redis is unavailable.
    }
  }

  const statusRows = db
    .prepare(
      `SELECT status, COUNT(*) as count
       FROM campaign_jobs
       GROUP BY status`
    )
    .all();

  const statusSummary = {
    pending: 0,
    queued: 0,
    active: 0,
    retrying: 0,
    completed: 0,
    failed: 0
  };

  for (const row of statusRows) {
    statusSummary[row.status] = row.count;
  }

  const campaignCount = db.prepare('SELECT COUNT(*) as total FROM campaigns').get().total;
  const deadLetterCount = db
    .prepare('SELECT COUNT(*) as unresolved FROM dead_letters WHERE resolved = 0')
    .get().unresolved;

  return res.json({
    campaigns: campaignCount,
    jobs: statusSummary,
    dispatch: { pending: pendingDispatchCount() },
    queue: {
      available: queueAvailable,
      email: emailCounts,
      deadLetter: deadLetterCounts
    },
    deadLetters: {
      unresolved: deadLetterCount
    }
  });
}));

router.get('/recent-jobs', (req, res) => {
  const query = validateOrRespond(listQuerySchema, req.query, res);
  if (!query) return;

  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 25;
  const offset = (page - 1) * pageSize;

  const totalRow = db.prepare('SELECT COUNT(*) as total FROM campaign_jobs').get();

  const rows = db
    .prepare(
      `SELECT queue_job_id, campaign_id, recipient_email, status, attempts_made, max_attempts, error_message, updated_at
       FROM campaign_jobs
       ORDER BY updated_at DESC, id DESC
       LIMIT ? OFFSET ?`
    )
    .all(pageSize, offset);

  return res.json({
    items: rows,
    pagination: {
      page,
      pageSize,
      total: totalRow.total,
      totalPages: Math.max(1, Math.ceil(totalRow.total / pageSize))
    }
  });
});

router.get('/dead-letters', (req, res) => {
  const query = validateOrRespond(listQuerySchema, req.query, res);
  if (!query) return;

  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 25;
  const offset = (page - 1) * pageSize;

  const totalRow = db.prepare('SELECT COUNT(*) as total FROM dead_letters').get();

  const rows = db
    .prepare(
      `SELECT id, original_queue_job_id, campaign_id, recipient_email, reason, resolved, resolved_at, created_at
       FROM dead_letters
       ORDER BY created_at DESC, id DESC
       LIMIT ? OFFSET ?`
    )
    .all(pageSize, offset);

  return res.json({
    items: rows,
    pagination: {
      page,
      pageSize,
      total: totalRow.total,
      totalPages: Math.max(1, Math.ceil(totalRow.total / pageSize))
    }
  });
});

router.post('/dead-letters/:id/requeue', (req, res) => {
  const params = validateOrRespond(idParamSchema, req.params, res);
  if (!params) return;
  try {
    const queueJobId = requeueDeadLetter(params.id);
    return res.json({ message: 'Requeue accepted for dispatch', queueJobId, dispatchStatus: 'pending' });
  } catch (error) {
    if (error instanceof CommandError) return res.status(error.status).json({ message: error.message });
    throw error;
  }
});

return router;
}

module.exports = { createDashboardRouter };

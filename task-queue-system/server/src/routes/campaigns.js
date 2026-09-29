const express = require('express');
const { persistCampaign } = require('../lib/campaignCommands');
const db = require('../db/database');
const { campaignSchema, listQuerySchema, validateOrRespond } = require('../lib/validation');

function createCampaignRouter() {
const router = express.Router();

router.post('/', (req, res) => {
  const data = validateOrRespond(campaignSchema, req.body, res);
  if (!data) return;
  const campaign = persistCampaign(data);
  return res.status(201).json({ campaign });
});

router.get('/', (req, res) => {
  const query = validateOrRespond(listQuerySchema, req.query, res);
  if (!query) return;

  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 20;
  const offset = (page - 1) * pageSize;

  const totalRow = db.prepare('SELECT COUNT(*) as total FROM campaigns').get();
  // Aggregate query materializes per-campaign status buckets for list view cards/table.
  const campaigns = db
    .prepare(
      `SELECT
        c.id,
        c.name,
        c.subject,
        c.recipient_count,
        c.created_at,
        SUM(CASE WHEN j.status = 'pending' THEN 1 ELSE 0 END) AS pending,
        SUM(CASE WHEN j.status = 'queued' THEN 1 ELSE 0 END) AS queued,
        SUM(CASE WHEN j.status = 'active' THEN 1 ELSE 0 END) AS active,
        SUM(CASE WHEN j.status = 'retrying' THEN 1 ELSE 0 END) AS retrying,
        SUM(CASE WHEN j.status = 'completed' THEN 1 ELSE 0 END) AS completed,
        SUM(CASE WHEN j.status = 'failed' THEN 1 ELSE 0 END) AS failed
      FROM campaigns c
      LEFT JOIN campaign_jobs j ON j.campaign_id = c.id
      GROUP BY c.id
      ORDER BY c.created_at DESC, c.id DESC
      LIMIT ? OFFSET ?`
    )
    .all(pageSize, offset);

  return res.json({
    items: campaigns,
    pagination: {
      page,
      pageSize,
      total: totalRow.total,
      totalPages: Math.max(1, Math.ceil(totalRow.total / pageSize))
    }
  });
});

router.get('/:campaignId/jobs', (req, res) => {
  const query = validateOrRespond(listQuerySchema, req.query, res);
  if (!query) return;

  const campaignId = req.params.campaignId;
  const campaign = db.prepare('SELECT id, name FROM campaigns WHERE id = ?').get(campaignId);

  if (!campaign) {
    return res.status(404).json({ message: 'Campaign not found' });
  }

  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 25;
  const offset = (page - 1) * pageSize;

  const totalRow = db.prepare('SELECT COUNT(*) as total FROM campaign_jobs WHERE campaign_id = ?').get(campaignId);

  const jobs = db
    .prepare(
      `SELECT queue_job_id, recipient_email, status, attempts_made, max_attempts, error_message, updated_at, processed_at
       FROM campaign_jobs
       WHERE campaign_id = ?
       ORDER BY updated_at DESC, id DESC
       LIMIT ? OFFSET ?`
    )
    .all(campaignId, pageSize, offset);

  return res.json({
    campaign,
    items: jobs,
    pagination: {
      page,
      pageSize,
      total: totalRow.total,
      totalPages: Math.max(1, Math.ceil(totalRow.total / pageSize))
    }
  });
});

return router;
}

module.exports = { createCampaignRouter };

const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

require('dotenv').config();
const dbPath = process.env.TASK_QUEUE_DB_PATH || path.join(__dirname, '..', '..', 'data', 'queue-system.db');
if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
const db = new Database(dbPath);
db.pragma('foreign_keys = ON');

// WAL allows readers to proceed while worker writes frequent status updates.
db.pragma('journal_mode = WAL');

db.exec(`
  CREATE TABLE IF NOT EXISTS campaigns (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    subject TEXT NOT NULL,
    body TEXT NOT NULL,
    recipient_count INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS campaign_jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    campaign_id TEXT NOT NULL,
    queue_job_id TEXT NOT NULL,
    recipient_email TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued',
    attempts_made INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 4,
    error_message TEXT,
    result_payload TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    processed_at TEXT,
    FOREIGN KEY (campaign_id) REFERENCES campaigns(id) ON DELETE CASCADE
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_campaign_jobs_queue_job_id ON campaign_jobs(queue_job_id);
  CREATE INDEX IF NOT EXISTS idx_campaign_jobs_campaign_id ON campaign_jobs(campaign_id);
  CREATE INDEX IF NOT EXISTS idx_campaign_jobs_status ON campaign_jobs(status);

  CREATE TABLE IF NOT EXISTS dead_letters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    original_queue_job_id TEXT NOT NULL UNIQUE,
    campaign_id TEXT NOT NULL,
    recipient_email TEXT NOT NULL,
    reason TEXT NOT NULL,
    payload TEXT NOT NULL,
    resolved INTEGER NOT NULL DEFAULT 0,
    resolved_at TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE INDEX IF NOT EXISTS idx_dead_letters_campaign_id ON dead_letters(campaign_id);
  CREATE INDEX IF NOT EXISTS idx_dead_letters_resolved ON dead_letters(resolved);

  CREATE TABLE IF NOT EXISTS queue_outbox (
    id TEXT PRIMARY KEY,
    queue_name TEXT NOT NULL,
    job_name TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    options_json TEXT NOT NULL,
    dispatch_attempts INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    created_at TEXT NOT NULL,
    dispatched_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_queue_outbox_pending ON queue_outbox(dispatched_at, created_at, id);
`);

// Each process owns a connection; API and worker must point to the same SQLite file.
module.exports = db;

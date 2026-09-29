const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, rmSync } = require('node:fs');
const path = require('node:path');
const os = require('node:os');

test('accepted campaign and dispatch intent survive a new process using the same SQLite file', () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'astra-queue-persistence-'));
  const database = path.join(directory, 'test.db');
  const cwd = path.resolve(__dirname, '..');
  const options = { cwd, env: { ...process.env, TASK_QUEUE_DB_PATH: database }, windowsHide: true, encoding: 'utf8', timeout: 30000 };
  try {
    const write = spawnSync(process.execPath, ['-e', `
      const { persistCampaign } = require('./src/lib/campaignCommands');
      persistCampaign({campaignName:'Persistence example',subject:'Example subject',body:'Simulated email only',recipients:['person@example.test']});
      require('./src/db/database').close();
    `], options);
    assert.equal(write.status, 0, write.stderr || String(write.error || ''));
    const read = spawnSync(process.execPath, ['-e', `
      const db = require('./src/db/database');
      console.log(JSON.stringify({campaigns:db.prepare('SELECT COUNT(*) AS n FROM campaigns').get().n,
        status:db.prepare('SELECT status FROM campaign_jobs').get().status,
        pending:db.prepare('SELECT COUNT(*) AS n FROM queue_outbox WHERE dispatched_at IS NULL').get().n}));
      db.close();
    `], options);
    assert.equal(read.status, 0, read.stderr || String(read.error || ''));
    assert.deepEqual(JSON.parse(read.stdout.trim()), { campaigns: 1, status: 'pending', pending: 1 });
  } finally {
    const resolved = path.resolve(directory);
    assert.ok(resolved.startsWith(path.resolve(os.tmpdir()) + path.sep));
    assert.ok(path.basename(resolved).startsWith('astra-queue-persistence-'));
    rmSync(resolved, { recursive: true, force: true });
  }
});

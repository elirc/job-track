const { Worker } = require('bullmq');
const config = require('../lib/config');
const { connection } = require('../lib/redis');
const { QUEUE_NAMES, emailQueue, deadLetterQueue } = require('../queues');
const { simulateEmailSend } = require('./emailProcessor');
const { requireTrackedJob, recordActive, recordCompleted, recordFailure } = require('./jobProjection');
const { startOutboxDispatch } = require('../lib/outbox');

const dispatcher = startOutboxDispatch({ queues: { email: emailQueue, 'dead-letter': deadLetterQueue },
  isReady: () => connection.status === 'ready' });
const worker = new Worker(QUEUE_NAMES.EMAIL, async job => {
  requireTrackedJob(job);
  // This is a simulation; no SMTP provider or real email is contacted.
  return simulateEmailSend(job.data);
}, { connection, concurrency: config.workerConcurrency });

worker.on('ready', () => console.log(`[worker] started for ${QUEUE_NAMES.EMAIL} with concurrency=${config.workerConcurrency}`));
function project(action) {
  return (job, value) => {
    if (!job) return;
    try { action(job, value); }
    catch (error) { console.error('[worker] status projection failed:', error.message); }
  };
}
worker.on('active', project(recordActive));
worker.on('completed', project(recordCompleted));
worker.on('failed', project(recordFailure));
worker.on('error', error => console.error('[worker] error:', error.message));

async function shutdown() {
  dispatcher.stop();
  await worker.close();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

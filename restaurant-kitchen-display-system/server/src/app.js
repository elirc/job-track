const express = require('express');
const cors = require('cors');
const morgan = require('morgan');
const config = require('./lib/config');
const { createApiRouter } = require('./routes/api');

function createApp(io, { logger = console, requestLogging = true } = {}) {
  const app = express();
  app.use(cors({ origin: config.clientOrigin }));
  app.use(express.json({ limit: '2mb' }));
  if (requestLogging) app.use(morgan('dev'));
  app.get('/api/health', (_req, res) => res.json({ ok: true, timestamp: new Date().toISOString() }));
  app.use('/api', createApiRouter(io));
  app.use((error, _req, res, _next) => {
    if (error.type === 'entity.parse.failed') return res.status(400).json({ message: 'Invalid JSON body' });
    if (error.type === 'entity.too.large') return res.status(413).json({ message: 'Request body too large' });
    logger.error('Kitchen operation failed', error);
    return res.status(500).json({ message: 'Kitchen operation failed' });
  });
  return app;
}

module.exports = { createApp };

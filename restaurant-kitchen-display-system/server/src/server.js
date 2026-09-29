const http = require('http');
const { Server } = require('socket.io');
const config = require('./lib/config');
const { createApp } = require('./app');
const { refreshLateFlags } = require('./lib/kdsService');

const io = new Server({ cors: { origin: config.clientOrigin } });
const server = http.createServer(createApp(io));
io.attach(server);

let lastLateSignature = '';
setInterval(() => {
  const late = refreshLateFlags();
  const signature = late.map((entry) => entry.id).join('|');
  if (signature !== lastLateSignature) {
    lastLateSignature = signature;
    io.emit('kds_event', {
      type: 'late_alerts_changed',
      payload: late,
      timestamp: new Date().toISOString()
    });
  }
}, Math.max(3000, config.lateAlertPollMs));

io.on('connection', (socket) => {
  socket.emit('kds_event', {
    type: 'connected',
    payload: { socketId: socket.id },
    timestamp: new Date().toISOString()
  });
});

server.listen(config.port, () => {
  console.log(`KDS server listening on http://localhost:${server.address().port}`);
});
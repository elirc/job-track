const { test, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { createRequire } = require('node:module');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const http = require('node:http');
const path = require('node:path');
const serverRequire = createRequire(path.resolve(__dirname, '../server/package.json'));
const clientRequire = createRequire(path.resolve(__dirname, '../client/package.json'));
const { Server } = serverRequire('socket.io');
const { io: connect } = clientRequire('socket.io-client');
process.env.CHAT_DB_PATH = ':memory:';
const db = require('../server/src/db/database');
const { ensureUser } = require('../server/src/lib/chatService');
const { createSocketServer } = require('../server/src/socket');
let io, server, address, presence, roomId;
const clients = [];
const user = { userId: randomUUID(), name: 'Taylor Demo', role: 'customer' };

function next(socket, names, action) {
  return new Promise((resolve, reject) => {
    const handlers = new Map();
    const clean = () => { clearTimeout(timer); for (const [name, handler] of handlers) socket.off(name, handler); };
    const timer = setTimeout(() => { clean(); reject(new Error(`No ${names.join('/')} event arrived`)); }, 10000);
    for (const name of names) {
      const handler = payload => { clean(); resolve({ name, payload }); };
      handlers.set(name, handler); socket.on(name, handler);
    }
    action();
  });
}
async function client() {
  const socket = connect(address, { transports: ['websocket'], forceNew: true, reconnection: false, autoConnect: false });
  clients.push(socket);
  await next(socket, ['connect'], () => socket.connect());
  return socket;
}
async function join(socket, identity = user) {
  const result = await next(socket, ['joined_room', 'server_error'], () => socket.emit('join_room', { roomId, ...identity }));
  assert.equal(result.name, 'joined_room');
  return result.payload;
}
function send(socket, overrides = {}) {
  return new Promise((resolve, reject) => socket.timeout(10000).emit('send_message', { roomId, ...user, content: 'Hello kitchen support', ...overrides }, (error, result) => error ? reject(error) : resolve(result)));
}
async function disconnect(socket) {
  const peer = io.sockets.sockets.get(socket.id);
  if (peer) { const done = once(peer, 'disconnect'); socket.disconnect(); await done; }
  else socket.disconnect();
}
before(async () => {
  assert.equal(db.name, ':memory:');
  server = http.createServer();
  io = new Server(server);
  presence = createSocketServer(io, { logger: { error() {} } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  address = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(() => {
  db.exec('DROP TRIGGER IF EXISTS fail_receipt; DELETE FROM read_receipts; DELETE FROM messages; DELETE FROM room_participants; DELETE FROM rooms; DELETE FROM users;');
  ensureUser(user.userId, user.name, user.role);
  roomId = randomUUID();
  db.prepare('INSERT INTO rooms (id, name, created_by) VALUES (?, ?, ?)').run(roomId, 'Disposable support room', user.userId);
});
afterEach(async () => { for (const socket of clients.splice(0)) await disconnect(socket); });
after(async () => { await new Promise(resolve => io.close(resolve)); db.close(); });

test('closing one of two tabs preserves unique-user presence until the last tab closes', async () => {
  const first = await client(); const second = await client();
  await join(first); await join(second);
  assert.equal(presence.getOnlineCount(roomId), 1);
  await disconnect(first);
  assert.equal(presence.getOnlineCount(roomId), 1);
  await disconnect(second);
  assert.equal(presence.getOnlineCount(roomId), 0);
});

test('rejoining the same room does not produce another presence notification', async () => {
  const socket = await client(); await join(socket);
  let updates = 0;
  socket.on('room_presence', () => updates++);
  await join(socket);
  assert.equal(updates, 0);
  assert.equal(presence.getOnlineCount(roomId), 1);
});

test('sending requires this socket to have joined the room', async () => {
  const socket = await client();
  const result = await send(socket);
  assert.equal(result.ok, false);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM messages').get().n, 0);
});

test('a connection cannot switch its established demo identity by joining again', async () => {
  const socket = await client(); await join(socket);
  const result = await next(socket, ['joined_room', 'server_error'], () => socket.emit('join_room', { roomId, ...user, userId: randomUUID() }));
  assert.equal(result.name, 'server_error');
  assert.equal(presence.getOnlineCount(roomId), 1);
});

test('receipt failure rolls back message and room writes before any broadcast', async () => {
  const socket = await client(); await join(socket);
  const beforeRoom = db.prepare('SELECT * FROM rooms WHERE id = ?').get(roomId);
  db.exec("CREATE TRIGGER fail_receipt BEFORE INSERT ON read_receipts BEGIN SELECT RAISE(ABORT, 'injected receipt failure'); END;");
  let broadcasts = 0; socket.on('new_message', () => broadcasts++);
  const result = await send(socket);
  assert.equal(result.ok, false);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM messages').get().n, 0);
  assert.deepEqual(db.prepare('SELECT * FROM rooms WHERE id = ?').get(roomId), beforeRoom);
  assert.equal(broadcasts, 0);
});

test('read-through does not mark a later message sharing the target timestamp', async () => {
  const socket = await client(); await join(socket);
  const sender = randomUUID(); ensureUser(sender, 'Sender Demo', 'agent');
  const ids = [randomUUID(), randomUUID(), randomUUID()];
  const insert = db.prepare('INSERT INTO messages (id, room_id, sender_id, content, created_at) VALUES (?, ?, ?, ?, ?)');
  for (const id of ids) insert.run(id, roomId, sender, 'Same millisecond', '2026-01-01T00:00:00.000Z');
  await next(socket, ['read_update'], () => socket.emit('mark_read', { roomId, userId: user.userId, uptoMessageId: ids[1] }));
  const { getMessages } = require('../server/src/lib/chatService');
  assert.deepEqual(getMessages(roomId, { limit: 2 }).map(message => message.id), ids.slice(1));
  const receipts = db.prepare('SELECT message_id FROM read_receipts WHERE user_id = ?').all(user.userId);
  assert.deepEqual(new Set(receipts.map(row => row.message_id)), new Set(ids.slice(0, 2)));
});

test('malformed socket events return validation errors without crashing the server', async () => {
  const socket = await client();
  for (const event of ['join_room', 'typing', 'mark_read', 'watch_as_agent']) {
    const result = await new Promise((resolve, reject) => socket.timeout(10000).emit(event, null, (error, ack) => error ? reject(error) : resolve(ack)));
    assert.deepEqual(result, { ok: false, error: 'Invalid event payload' });
  }
  await join(socket);
  assert.equal((await send(socket)).ok, true);
});

test('oversized text and untrusted attachment URLs are rejected without writes', async () => {
  const socket = await client(); await join(socket);
  assert.equal((await send(socket, { content: 'x'.repeat(8001) })).ok, false);
  assert.equal((await send(socket, { attachment: { url: 'javascript:alert(1)', filename: 'note.txt', mimeType: 'text/plain', size: 1 } })).ok, false);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM messages').get().n, 0);
});

test('typing rejects a sender ID that differs from the joined connection', async () => {
  const socket = await client(); await join(socket);
  const result = await new Promise((resolve, reject) => socket.timeout(10000).emit('typing', { roomId, userId: randomUUID(), isTyping: true }, (error, ack) => error ? reject(error) : resolve(ack)));
  assert.equal(result.ok, false);
});

test('customer demo session cannot subscribe to the agent notification room', async () => {
  const socket = await client(); await join(socket);
  const result = await new Promise((resolve, reject) => socket.timeout(10000).emit('watch_as_agent', { userId: user.userId, name: user.name }, (error, ack) => error ? reject(error) : resolve(ack)));
  assert.equal(result.ok, false);
  assert.equal(io.sockets.sockets.get(socket.id).rooms.has('agents'), false);
});

test('successful message broadcasts the committed identity and persists sender and reader receipts', async () => {
  const sender = await client(); const reader = await client();
  const recipient = { userId: randomUUID(), name: 'Reader Demo', role: 'agent' };
  await join(sender); await join(reader, recipient);
  const broadcast = next(reader, ['new_message'], () => {});
  const attachment = { url: '/uploads/123-example.txt', filename: 'example.txt', mimeType: 'text/plain', size: 7 };
  const result = await send(sender, { attachment });
  const received = (await broadcast).payload;
  assert.equal(result.ok, true);
  assert.equal(received.id, result.message.id);
  assert.deepEqual(received.attachment, attachment);
  assert.equal(db.prepare('SELECT sender_id FROM messages WHERE id = ?').get(received.id).sender_id, user.userId);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM read_receipts WHERE message_id = ?').get(received.id).n, 1);
  await next(reader, ['read_update'], () => reader.emit('mark_read', { roomId, userId: recipient.userId, uptoMessageId: received.id }));
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM read_receipts WHERE message_id = ?').get(received.id).n, 2);
});

test('an agent can subscribe before joining and reconnect with the same demo identity', async () => {
  const agent = { userId: randomUUID(), name: 'Agent Demo', role: 'agent' };
  ensureUser(agent.userId, agent.name, agent.role);
  const socket = await client();
  const watched = await new Promise((resolve, reject) => socket.timeout(10000).emit('watch_as_agent', { userId: agent.userId, name: agent.name }, (error, ack) => error ? reject(error) : resolve(ack)));
  assert.equal(watched.ok, true);
  assert.equal(io.sockets.sockets.get(socket.id).rooms.has('agents'), true);
  await join(socket, agent);
  await disconnect(socket);
  await next(socket, ['connect'], () => socket.connect());
  await join(socket, agent);
  assert.equal(presence.getOnlineCount(roomId), 1);
});

test('message identity fields must match the established connection identity', async () => {
  const socket = await client(); await join(socket);
  assert.equal((await send(socket, { userId: randomUUID() })).ok, false);
  assert.equal((await send(socket, { role: 'agent' })).ok, false);
  assert.equal((await send(socket, { name: 'Another Person' })).ok, false);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM messages').get().n, 0);
});

test('read-through computes its range inside the transaction: a message committed afterwards with an earlier timestamp is not marked', async () => {
  const socket = await client(); await join(socket);
  const sender = randomUUID(); ensureUser(sender, 'Other Person', 'customer');
  const insert = db.prepare('INSERT INTO messages (id, room_id, sender_id, content, created_at) VALUES (?, ?, ?, ?, ?)');
  const first = randomUUID(), target = randomUUID(), late = randomUUID();
  insert.run(first, roomId, sender, 'first', '2026-01-01T00:00:01.000Z');
  insert.run(target, roomId, sender, 'target', '2026-01-01T00:00:02.000Z');
  await next(socket, ['read_update'], () => socket.emit('mark_read', { roomId, userId: user.userId, uptoMessageId: target }));
  // Committed after the read-through, backdated before the target: it was not part of the range the transaction saw.
  insert.run(late, roomId, sender, 'late', '2026-01-01T00:00:00.500Z');
  const receipts = db.prepare('SELECT message_id FROM read_receipts WHERE user_id = ?').all(user.userId).map(row => row.message_id);
  assert.deepEqual(new Set(receipts), new Set([first, target]));
  // A second read-through up to the same target now includes it: the range is computed fresh each time.
  await next(socket, ['read_update'], () => socket.emit('mark_read', { roomId, userId: user.userId, uptoMessageId: target }));
  const again = db.prepare('SELECT message_id FROM read_receipts WHERE user_id = ?').all(user.userId).map(row => row.message_id);
  assert.deepEqual(new Set(again), new Set([first, target, late]));
});

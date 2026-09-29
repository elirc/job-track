const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
process.env.KDS_DB_PATH = ':memory:';
const db = require('../src/db/database');
const { createApp } = require('../src/app');

let server;
let base;
const notifications = [];
before(async () => {
  assert.equal(db.name, ':memory:', 'Tests must never open the normal application database');
  const app = createApp({ emit: (channel, event) => notifications.push({ channel, event }) }, {
    requestLogging: false, logger: { error() {} }
  });
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(async () => {
  if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  db.close();
});
beforeEach(() => {
  db.exec('DROP TRIGGER IF EXISTS fail_audit; DELETE FROM kitchen_events; DELETE FROM order_items; DELETE FROM orders; UPDATE menu_items SET is_available = 1;');
  notifications.length = 0;
});

async function request(path, method = 'GET', body) {
  const response = await fetch(base + path, {
    method, headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: response.status, body: await response.json() };
}
async function order(items = ['burger', 'fries']) {
  const result = await request('/orders', 'POST', { channel: 'dine_in', items: items.map(menuItemId => ({ menuItemId })) });
  assert.equal(result.status, 201);
  return result.body.order;
}
function snapshot() {
  return Object.fromEntries(['menu_items', 'orders', 'order_items', 'kitchen_events'].map(table => [table, db.prepare(`SELECT * FROM ${table} ORDER BY id`).all()]));
}
function failAudit(eventType) {
  // eventType comes from this test's fixed cases, never from HTTP input.
  db.exec(`CREATE TRIGGER fail_audit BEFORE INSERT ON kitchen_events WHEN NEW.event_type = '${eventType}' BEGIN SELECT RAISE(ABORT, 'injected audit failure'); END;`);
}

test('explicit false query includes ordinary orders; true selects only late orders', async () => {
  const fresh = await order();
  assert.equal((await request('/orders?includeLateOnly=false')).body.items.length, 1);
  assert.equal((await request('/orders?includeLateOnly=true')).body.items.length, 0);
  db.prepare('UPDATE orders SET due_at = ? WHERE id = ?').run('2000-01-01T00:00:00.000Z', fresh.id);
  await request('/alerts/late');
  assert.equal((await request('/orders?includeLateOnly=true')).body.items[0].id, fresh.id);
});

test('unknown boolean spelling is rejected rather than treated as true', async () => {
  assert.equal((await request('/orders?includeLateOnly=banana')).status, 400);
});

test('ready plus queued items means in progress; all terminal means ready', async () => {
  const created = await order();
  const first = await request(`/order-items/${created.items[0].id}/status`, 'PATCH', { status: 'ready' });
  assert.equal(first.body.order.status, 'in_progress');
  assert.ok(first.body.order.started_at);
  assert.equal(first.body.order.ready_at, null);
  const last = await request(`/order-items/${created.items[1].id}/status`, 'PATCH', { status: 'ready' });
  assert.equal(last.body.order.status, 'ready');
  assert.ok(last.body.order.ready_at);
});

for (const scenario of [
  { name: 'priority', event: 'order.priority_bumped', path: o => `/orders/${o.id}/priority`, body: { priority: 'rush' } },
  { name: 'item status', event: 'order_item.status_changed', path: o => `/order-items/${o.items[0].id}/status`, body: { status: 'cooking' } },
  { name: 'manual 86', event: 'order_item.eighty_sixed', path: o => `/order-items/${o.items[0].id}/eighty-six`, body: { reason: 'No stock' } },
  { name: 'global menu 86', event: 'order_item.eighty_sixed', path: () => '/menu-items/burger/availability', body: { isAvailable: false, reason: 'No stock' } }
]) {
  test(`${scenario.name} rolls back state and history when the audit write fails`, async () => {
    const created = await order();
    const beforeState = snapshot();
    notifications.length = 0;
    failAudit(scenario.event);
    const result = await request(scenario.path(created), 'PATCH', scenario.body);
    assert.equal(result.status, 500);
    assert.deepEqual(result.body, { message: 'Kitchen operation failed' });
    assert.deepEqual(snapshot(), beforeState);
    assert.equal(notifications.length, 0, 'No change notification may describe rolled-back state');
  });
}

test('global menu 86 commits all active orders and preserves ready items', async () => {
  const first = await order(['burger']);
  const second = await order(['burger', 'fries']);
  const ready = await order(['burger']);
  await request(`/order-items/${ready.items[0].id}/status`, 'PATCH', { status: 'ready' });
  notifications.length = 0;
  const result = await request('/menu-items/burger/availability', 'PATCH', { isAvailable: false, reason: 'Sold out' });
  assert.equal(result.status, 200);
  assert.deepEqual(new Set(result.body.affectedOrders), new Set([first.id, second.id]));
  assert.equal((await request(`/orders/${first.id}`)).body.order.status, 'ready');
  assert.equal((await request(`/orders/${second.id}`)).body.order.status, 'in_progress');
  assert.equal((await request(`/orders/${ready.id}`)).body.order.items[0].status, 'ready');
  assert.equal(notifications.filter(x => x.event.type === 'order_updated').length, 2);
  assert.equal(notifications.filter(x => x.event.type === 'menu_item_updated').length, 1);
  assert.equal((await request('/orders', 'POST', { channel: 'phone', items: [{ menuItemId: 'burger' }] })).status, 400);
});

test('creation rollback leaves no parent, children, audit rows or notifications', async () => {
  failAudit('order.created');
  const initial = snapshot();
  assert.equal((await request('/orders', 'POST', { channel: 'phone', items: [{ menuItemId: 'burger' }] })).status, 500);
  assert.deepEqual(snapshot(), initial);
  assert.equal(notifications.length, 0);
});

test('invalid transitions and missing items do not mutate the order', async () => {
  const created = await order(['burger']);
  await request(`/order-items/${created.items[0].id}/status`, 'PATCH', { status: 'ready' });
  const initial = snapshot();
  assert.equal((await request(`/order-items/${created.items[0].id}/status`, 'PATCH', { status: 'cooking' })).status, 400);
  assert.equal((await request('/order-items/missing/status', 'PATCH', { status: 'ready' })).status, 404);
  assert.deepEqual(snapshot(), initial);
});

test('foreign keys reject orphan order items', () => {
  assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
  assert.throws(() => db.prepare(`INSERT INTO order_items (id, order_id, menu_item_id, item_name, station, status, position) VALUES ('orphan', 'missing', 'burger', 'Burger', 'grill', 'queued', 1)`).run(), { code: 'SQLITE_CONSTRAINT_FOREIGNKEY' });
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const path = require('node:path');

test('real server entrypoint serves HTTP and Socket.IO on the same ephemeral port', { timeout: 30000 }, async () => {
  const child = spawn(process.execPath, ['src/server.js'], {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, PORT: '0', KDS_DB_PATH: ':memory:' },
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  try {
    const port = await new Promise((resolve, reject) => {
      let output = '';
      const timeout = setTimeout(() => reject(new Error('Local test server did not become ready')), 20000);
      child.once('error', error => { clearTimeout(timeout); reject(error); });
      child.once('exit', code => { clearTimeout(timeout); reject(new Error(`Local test server exited early (${code})`)); });
      child.stdout.on('data', chunk => {
        output += chunk.toString();
        const match = output.match(/KDS server listening on http:\/\/localhost:(\d+)/);
        if (match) { clearTimeout(timeout); resolve(Number(match[1])); }
      });
      child.stderr.resume();
    });
    assert.ok(port > 0);
    const base = `http://127.0.0.1:${port}`;
    assert.equal((await (await fetch(`${base}/api/health`)).json()).ok, true);
    const handshake = await fetch(`${base}/socket.io/?EIO=4&transport=polling`);
    assert.equal(handshake.status, 200);
    const packet = await handshake.text();
    assert.equal(packet[0], '0');
    assert.equal(typeof JSON.parse(packet.slice(1)).sid, 'string');
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
  }
});

'use strict';
// End-to-end tests: start a real server on a random port with a temporary folder.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { createApp } = require('../lib/app');

async function startServer(t) {
  const saveDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qd-server-'));
  const opened = [];
  const app = createApp({ saveDir, port: 0, log: () => {}, openExplorer: args => opened.push(args) });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  t.after(async () => {
    await app.close();
    fs.rmSync(saveDir, { recursive: true, force: true });
  });
  return { app, base, saveDir, opened };
}

/** Read the first `count` SSE messages from /api/events. */
function readEvents(base, count) {
  return new Promise((resolve, reject) => {
    const messages = [];
    const req = http.get(`${base}/api/events?id=test&name=${encodeURIComponent('測試')}`, res => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', chunk => {
        buf += chunk;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const line = block.split('\n').find(l => l.startsWith('data: '));
          if (line) messages.push(JSON.parse(line.slice(6)));
          if (messages.length >= count) { req.destroy(); resolve(messages); return; }
        }
      });
    });
    req.on('error', err => { if (messages.length < count) reject(err); });
  });
}

test('serves the page, its scripts and the icons', async t => {
  const { base } = await startServer(t);
  for (const [p, type] of [['/', 'text/html'], ['/app.js', 'text/javascript'], ['/js/feed.js', 'text/javascript'],
    ['/style.css', 'text/css'], ['/icon-180.png', 'image/png']]) {
    const r = await fetch(base + p);
    assert.equal(r.status, 200, p);
    assert.ok(r.headers.get('content-type').startsWith(type), `${p}: ${r.headers.get('content-type')}`);
  }
});

test('static files cannot escape the public folder', async t => {
  const { base } = await startServer(t);
  for (const p of ['/../server.js', '/%2e%2e/server.js', '/js/../../lib/app.js']) {
    const r = await fetch(base + p);
    assert.notEqual(r.status, 200, p);
    assert.ok(!(await r.text()).includes('createApp'), p);
  }
});

test('manifest opens in Safari on iPhone/iPad and full-screen on Android', async t => {
  const { base } = await startServer(t);
  const display = async ua => (await (await fetch(`${base}/manifest.webmanifest`, { headers: { 'User-Agent': ua } })).json()).display;
  assert.equal(await display('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)'), 'browser');
  assert.equal(await display('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15'), 'browser');
  assert.equal(await display('Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile'), 'standalone');
});

test('text messages are saved and pushed to connected devices', async t => {
  const { base } = await startServer(t);
  const events = readEvents(base, 2); // presence, then the new item
  await new Promise(r => setTimeout(r, 100));
  const r = await fetch(`${base}/api/text`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: '你好 https://example.com', from: '手機', fromId: 'p1' }),
  });
  assert.equal(r.status, 200);
  const [presence, added] = await events;
  assert.equal(presence.type, 'presence');
  assert.deepEqual(presence.devices.map(d => d.name), ['測試']);
  assert.equal(added.type, 'add');
  assert.equal(added.item.text, '你好 https://example.com');

  const items = await (await fetch(`${base}/api/items`)).json();
  assert.equal(items.length, 1);
  assert.equal(items[0].from, '手機');
});

test('empty text is rejected', async t => {
  const { base } = await startServer(t);
  const r = await fetch(`${base}/api/text`, { method: 'POST', body: JSON.stringify({ text: '   ' }) });
  assert.equal(r.status, 400);
});

test('uploads are saved with a safe, unique name and can be downloaded (with Range)', async t => {
  const { base, saveDir } = await startServer(t);
  const send = name => fetch(`${base}/api/upload`, {
    method: 'POST', body: 'hello world 123',
    headers: { 'X-Filename': encodeURIComponent(name), 'X-From': encodeURIComponent('手機') },
  }).then(r => r.json());

  const a = await send('測試 檔案.txt');
  const b = await send('測試 檔案.txt');
  const evil = await send('../../evil.txt');
  assert.equal(a.name, '測試 檔案.txt');
  assert.equal(b.name, '測試 檔案 (1).txt');
  assert.equal(evil.name, '_.._evil.txt');
  assert.ok(fs.existsSync(path.join(saveDir, '_.._evil.txt')));
  assert.equal(a.size, 15);
  assert.equal(a.from, '手機');

  const dl = await fetch(`${base}/files/${a.id}`);
  assert.equal(await dl.text(), 'hello world 123');
  assert.match(dl.headers.get('content-disposition'), /^attachment;/);

  const part = await fetch(`${base}/files/${a.id}`, { headers: { Range: 'bytes=6-10' } });
  assert.equal(part.status, 206);
  assert.equal(await part.text(), 'world');

  const inline = await fetch(`${base}/files/${a.id}?inline`);
  assert.match(inline.headers.get('content-disposition'), /^inline;/);
});

test('remove and clear update the history', async t => {
  const { base } = await startServer(t);
  const post = text => fetch(`${base}/api/text`, { method: 'POST', body: JSON.stringify({ text }) }).then(r => r.json());
  const one = await post('one');
  await post('two');
  await fetch(`${base}/api/items/${one.id}`, { method: 'DELETE' });
  assert.deepEqual((await (await fetch(`${base}/api/items`)).json()).map(i => i.text), ['two']);
  await fetch(`${base}/api/items`, { method: 'DELETE' });
  assert.deepEqual(await (await fetch(`${base}/api/items`)).json(), []);
});

test('computer-only actions work from this computer', async t => {
  const { base, opened, saveDir } = await startServer(t);
  const r = await fetch(`${base}/api/open-folder`, { method: 'POST' });
  assert.equal(r.status, 200);
  assert.deepEqual(opened, [[saveDir]]);
  const info = await (await fetch(`${base}/api/info`)).json();
  assert.equal(info.local, true);
  assert.equal(info.saveDir, saveDir);
});

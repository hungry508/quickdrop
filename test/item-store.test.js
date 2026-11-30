'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ItemStore } = require('../lib/item-store');

function tempFile(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qd-store-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'history.json');
}

test('starts empty when there is no history file', t => {
  const store = new ItemStore(tempFile(t)).load();
  assert.equal(store.size, 0);
});

test('starts empty when the history file is broken', t => {
  const file = tempFile(t);
  fs.writeFileSync(file, '{not json');
  assert.equal(new ItemStore(file).load().size, 0);
});

test('add, get, remove and clear emit events', t => {
  const store = new ItemStore(tempFile(t)).load();
  const events = [];
  store.on('add', i => events.push(['add', i.id]));
  store.on('remove', id => events.push(['remove', id]));
  store.on('clear', () => events.push(['clear']));

  store.add({ id: 'a', type: 'text', text: 'hi' });
  store.add({ id: 'b', type: 'text', text: 'yo' });
  assert.equal(store.get('a').text, 'hi');
  assert.equal(store.remove('a'), true);
  assert.equal(store.remove('missing'), false);
  store.clear();

  assert.deepEqual(events, [['add', 'a'], ['add', 'b'], ['remove', 'a'], ['remove', 'missing'], ['clear']]);
  assert.equal(store.size, 0);
});

test('keeps only the newest `max` items', t => {
  const store = new ItemStore(tempFile(t), { max: 3 }).load();
  for (const id of ['1', '2', '3', '4', '5']) store.add({ id });
  assert.deepEqual(store.list().map(i => i.id), ['3', '4', '5']);
});

test('list() returns a copy', t => {
  const store = new ItemStore(tempFile(t)).load();
  store.add({ id: 'a' });
  store.list().pop();
  assert.equal(store.size, 1);
});

test('history survives a restart', t => {
  const file = tempFile(t);
  const first = new ItemStore(file).load();
  first.add({ id: 'a', type: 'text', text: '保存' });
  first.flush();
  const second = new ItemStore(file).load();
  assert.deepEqual(second.list(), [{ id: 'a', type: 'text', text: '保存' }]);
});

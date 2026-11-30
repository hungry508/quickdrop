'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { sanitizeName, uniquePath, decodeHeader, mimeOf, lanAddresses } = require('../lib/util');

test('sanitizeName strips path parts and Windows-illegal characters', () => {
  assert.equal(sanitizeName('../../evil.txt'), '_.._evil.txt');
  assert.equal(sanitizeName('a:b*c?"d<e>f|g.txt'), 'a_b_c__d_e_f_g.txt');
  assert.equal(sanitizeName('C:\\Windows\\x.dll'), 'C__Windows_x.dll');
});

test('sanitizeName keeps Chinese names and handles empty / reserved names', () => {
  assert.equal(sanitizeName('測試 檔案.txt'), '測試 檔案.txt');
  assert.equal(sanitizeName('   ...  '), 'file');
  assert.equal(sanitizeName('CON.txt'), '_CON.txt');
  assert.equal(sanitizeName('nul'), '_nul');
});

test('sanitizeName shortens very long names but keeps the extension', () => {
  const n = sanitizeName('a'.repeat(300) + '.jpeg');
  assert.ok(n.length <= 180);
  assert.ok(n.endsWith('.jpeg'));
});

test('uniquePath adds (1), (2) when the name is taken', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qd-util-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.equal(path.basename(uniquePath(dir, 'a.txt')), 'a.txt');
  fs.writeFileSync(path.join(dir, 'a.txt'), '');
  assert.equal(path.basename(uniquePath(dir, 'a.txt')), 'a (1).txt');
  fs.writeFileSync(path.join(dir, 'a (1).txt'), '');
  assert.equal(path.basename(uniquePath(dir, 'a.txt')), 'a (2).txt');
});

test('decodeHeader decodes URL-encoded values and falls back on bad input', () => {
  assert.equal(decodeHeader('%E6%89%8B%E6%A9%9F', 'x'), '手機');
  assert.equal(decodeHeader(undefined, 'x'), 'x');
  assert.equal(decodeHeader('%E0%A4%A', 'x'), 'x');
});

test('mimeOf maps common extensions', () => {
  assert.equal(mimeOf('photo.JPG'), 'image/jpeg');
  assert.equal(mimeOf('a.unknown'), 'application/octet-stream');
});

test('lanAddresses puts Wi-Fi first and skips loopback, IPv6 and link-local', () => {
  const result = lanAddresses({
    'vEthernet (WSL)': [{ family: 'IPv4', address: '172.30.0.1', internal: false }],
    'Wi-Fi': [
      { family: 'IPv4', address: '192.168.1.5', internal: false },
      { family: 'IPv6', address: 'fe80::1', internal: false },
    ],
    'Loopback': [{ family: 'IPv4', address: '127.0.0.1', internal: true }],
    'Ethernet': [{ family: 'IPv4', address: '169.254.3.3', internal: false }],
  });
  assert.deepEqual(result.map(a => a.address), ['192.168.1.5', '172.30.0.1']);
});

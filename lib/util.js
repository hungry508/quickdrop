'use strict';
// Small stateless helpers shared by the server modules.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.heic': 'image/heic', '.bmp': 'image/bmp', '.ico': 'image/x-icon',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4',
  '.wav': 'audio/wav', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.zip': 'application/zip',
};

function mimeOf(name) {
  return MIME[path.extname(name).toLowerCase()] || 'application/octet-stream';
}

function newId() {
  return Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
}

/** True when the request comes from this computer itself. */
function isLocalRequest(req) {
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
}

/** Decode a URL-encoded header value, falling back when it is missing or malformed. */
function decodeHeader(value, fallback) {
  if (!value) return fallback;
  try { return decodeURIComponent(value); } catch { return fallback; }
}

/** Make an uploaded file name safe to save on Windows (no paths, reserved names or bad characters). */
function sanitizeName(name) {
  let n = String(name).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^[\s.]+|[\s.]+$/g, '');
  if (!n) n = 'file';
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(n)) n = '_' + n;
  if (n.length > 180) {
    const ext = path.extname(n).slice(0, 20);
    n = n.slice(0, 180 - ext.length) + ext;
  }
  return n;
}

/** Path in `dir` for `name` that does not exist yet: "a.txt", then "a (1).txt", "a (2).txt", ... */
function uniquePath(dir, name) {
  const ext = path.extname(name);
  const base = name.slice(0, name.length - ext.length);
  let p = path.join(dir, name);
  for (let i = 1; fs.existsSync(p); i++) p = path.join(dir, `${base} (${i})${ext}`);
  return p;
}

/** Read a request body as UTF-8 text, rejecting bodies larger than `limit` bytes. */
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function sendJson(res, code, obj) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

/** IPv4 addresses a phone could use to reach this computer, best guess (Wi-Fi) first. */
function lanAddresses(interfaces = os.networkInterfaces()) {
  const out = [];
  for (const [name, list] of Object.entries(interfaces)) {
    for (const a of list || []) {
      if ((a.family !== 'IPv4' && a.family !== 4) || a.internal || a.address.startsWith('169.254.')) continue;
      let score = 1;
      if (/wi-?fi|wlan|wireless|無線/i.test(name)) score = 0;
      if (/vethernet|virtual|vmware|vbox|hyper-v|wsl|docker|loopback|bluetooth|藍牙|tailscale|zerotier|vpn/i.test(name)) score = 2;
      out.push({ name, address: a.address, score });
    }
  }
  return out.sort((a, b) => a.score - b.score).map(({ name, address }) => ({ name, address }));
}

module.exports = { mimeOf, newId, isLocalRequest, decodeHeader, sanitizeName, uniquePath, readBody, sendJson, lanAddresses };

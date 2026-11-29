'use strict';
// 快傳 QuickDrop — 同網路下電腦 ⇄ 手機 快速傳檔案 / 文字
// 只用 Node.js 內建模組，不需要 npm install。

const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const zlib = require('zlib');
const { pipeline } = require('stream/promises');
const { spawn } = require('child_process');

const PORT = Number(process.env.QUICKDROP_PORT) || 8765;
const SAVE_DIR = process.env.QUICKDROP_DIR || path.join(os.homedir(), 'Downloads', 'QuickDrop');
const DATA_FILE = path.join(SAVE_DIR, '.quickdrop-history.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const MAX_ITEMS = 300;
const MAX_TEXT = 1024 * 1024; // 1 MB of text per message

// ---------- icon generation (PNG / ICO, no dependencies) ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function iconCoverage(u, v) {
  // up arrow (left) and down arrow (right), coordinates in 0..1
  const hw = 0.14;
  const up = (Math.abs(u - 0.37) <= 0.045 && v >= 0.40 && v <= 0.76) ||
    (v >= 0.22 && v <= 0.45 && Math.abs(u - 0.37) <= hw * (v - 0.22) / 0.23);
  const down = (Math.abs(u - 0.63) <= 0.045 && v >= 0.24 && v <= 0.60) ||
    (v >= 0.55 && v <= 0.78 && Math.abs(u - 0.63) <= hw * (0.78 - v) / 0.23);
  return up || down;
}
function makePng(size) {
  const rowLen = size * 4 + 1;
  const raw = Buffer.alloc(rowLen * size);
  const S = 3; // supersampling
  for (let y = 0; y < size; y++) {
    raw[y * rowLen] = 0;
    for (let x = 0; x < size; x++) {
      let hit = 0;
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
        if (iconCoverage((x + (sx + 0.5) / S) / size, (y + (sy + 0.5) / S) / size)) hit++;
      }
      const a = hit / (S * S);
      const t = (x + y) / (2 * size); // diagonal gradient #4f46e5 -> #0ea5a4
      const br = 0x4f + (0x0e - 0x4f) * t, bg = 0x46 + (0xa5 - 0x46) * t, bb = 0xe5 + (0xa4 - 0xe5) * t;
      const o = y * rowLen + 1 + x * 4;
      raw[o] = Math.round(br + (255 - br) * a);
      raw[o + 1] = Math.round(bg + (255 - bg) * a);
      raw[o + 2] = Math.round(bb + (255 - bb) * a);
      raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}
function makeIco() {
  const png = makePng(256);
  const header = Buffer.from([0, 0, 1, 0, 1, 0]);
  const entry = Buffer.alloc(16);
  entry[0] = 0; entry[1] = 0; entry[2] = 0; entry[3] = 0;
  entry.writeUInt16LE(1, 4); entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(png.length, 8); entry.writeUInt32LE(22, 12);
  return Buffer.concat([header, entry, png]);
}

if (process.argv[2] === '--make-icon') {
  fs.writeFileSync(process.argv[3], makeIco());
  process.exit(0);
}

const ICONS = { '/icon-180.png': makePng(180), '/icon-512.png': makePng(512), '/icon-64.png': makePng(64) };

// ---------- state ----------
fs.mkdirSync(SAVE_DIR, { recursive: true });
let items = [];
try { items = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); if (!Array.isArray(items)) items = []; } catch { items = []; }
let saveTimer = null;
function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fsp.writeFile(DATA_FILE, JSON.stringify(items)).catch(e => console.error('save failed', e));
  }, 300);
}
function addItem(item) {
  items.push(item);
  if (items.length > MAX_ITEMS) items = items.slice(-MAX_ITEMS);
  saveSoon();
  broadcast({ type: 'add', item });
}

// ---------- SSE clients / presence ----------
const clients = new Map(); // res -> { id, name, local }
function broadcast(msg) {
  const data = `data: ${JSON.stringify(msg)}\n\n`;
  for (const res of clients.keys()) res.write(data);
}
function broadcastPresence() {
  const seen = new Map();
  for (const c of clients.values()) seen.set(c.id, { id: c.id, name: c.name, local: c.local });
  broadcast({ type: 'presence', devices: [...seen.values()] });
}
setInterval(() => { for (const res of clients.keys()) res.write(': ping\n\n'); }, 20000);

// ---------- helpers ----------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.heic': 'image/heic', '.bmp': 'image/bmp', '.ico': 'image/x-icon',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4',
  '.wav': 'audio/wav', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.zip': 'application/zip',
};
const mimeOf = name => MIME[path.extname(name).toLowerCase()] || 'application/octet-stream';
const isLocalReq = req => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
const newId = () => Date.now().toString(36) + crypto.randomBytes(4).toString('hex');

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}
function decodeHeader(v, fallback) {
  if (!v) return fallback;
  try { return decodeURIComponent(v); } catch { return fallback; }
}
function sanitizeName(name) {
  let n = String(name).replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^[\s.]+|[\s.]+$/g, '');
  if (!n) n = 'file';
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(n)) n = '_' + n;
  if (n.length > 180) { const ext = path.extname(n).slice(0, 20); n = n.slice(0, 180 - ext.length) + ext; }
  return n;
}
function uniquePath(name) {
  const ext = path.extname(name), base = name.slice(0, name.length - ext.length);
  let p = path.join(SAVE_DIR, name), i = 1;
  while (fs.existsSync(p)) p = path.join(SAVE_DIR, `${base} (${i++})${ext}`);
  return p;
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}
function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if ((a.family !== 'IPv4' && a.family !== 4) || a.internal || a.address.startsWith('169.254.')) continue;
      let score = 1;
      if (/wi-?fi|wlan|wireless|無線/i.test(name)) score = 0;
      if (/vethernet|virtual|vmware|vbox|hyper-v|wsl|docker|loopback|bluetooth|藍牙|tailscale|zerotier|vpn/i.test(name)) score = 2;
      out.push({ name, address: a.address, score });
    }
  }
  return out.sort((a, b) => a.score - b.score);
}
function openExplorer(args) {
  spawn('explorer.exe', args, { detached: true, stdio: 'ignore' }).unref();
}

async function serveStatic(res, file) {
  try {
    const data = await fsp.readFile(file);
    res.writeHead(200, { 'Content-Type': mimeOf(file), 'Cache-Control': 'no-cache' });
    res.end(data);
  } catch { res.writeHead(404); res.end('Not found'); }
}

async function serveFile(req, res, item, inline) {
  const full = path.join(SAVE_DIR, item.file);
  let stat;
  try { stat = await fsp.stat(full); } catch { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('檔案已不存在（可能被移動或刪除了）'); return; }
  const headers = {
    'Content-Type': mimeOf(item.name),
    'Accept-Ranges': 'bytes',
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${encodeURIComponent(item.name)}"; filename*=UTF-8''${encodeURIComponent(item.name)}`,
    'Cache-Control': 'private, max-age=3600',
  };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : stat.size - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : stat.size - 1;
    start = Math.max(0, start); end = Math.min(end, stat.size - 1);
    if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }); res.end(); return; }
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1 });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(full, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { ...headers, 'Content-Length': stat.size });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(full).pipe(res);
}

// ---------- routes ----------
async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const m = req.method;

  if (m === 'GET' && (p === '/' || p === '/index.html')) return serveStatic(res, path.join(PUBLIC_DIR, 'index.html'));
  if (m === 'GET' && p === '/manifest.webmanifest') {
    // iPhone / iPad (iPadOS reports itself as "Macintosh") cannot download files from a
    // home-screen web app in standalone mode, so on Apple devices the icon opens in Safari.
    const manifest = JSON.parse(await fsp.readFile(path.join(PUBLIC_DIR, 'manifest.webmanifest'), 'utf8'));
    if (/iPhone|iPad|iPod|Macintosh/i.test(req.headers['user-agent'] || '')) manifest.display = 'browser';
    res.writeHead(200, { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-cache', Vary: 'User-Agent' });
    return res.end(JSON.stringify(manifest));
  }
  if (m === 'GET' && ICONS[p]) { res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=86400' }); return res.end(ICONS[p]); }
  if (m === 'GET' && p === '/favicon.ico') { res.writeHead(200, { 'Content-Type': 'image/png' }); return res.end(ICONS['/icon-64.png']); }

  if (m === 'GET' && p === '/api/ping') return sendJson(res, 200, { ok: true, app: 'quickdrop' });

  if (m === 'GET' && p === '/api/info') {
    const local = isLocalReq(req);
    return sendJson(res, 200, {
      port: PORT, local, hostname: os.hostname(),
      addresses: local ? lanAddresses().map(({ name, address }) => ({ name, address })) : [],
      saveDir: local ? SAVE_DIR : undefined,
    });
  }

  if (m === 'GET' && p === '/api/items') return sendJson(res, 200, items);

  if (m === 'GET' && p === '/api/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 1500\n\n');
    clients.set(res, {
      id: (url.searchParams.get('id') || 'anon').slice(0, 64),
      name: (url.searchParams.get('name') || '裝置').slice(0, 40),
      local: isLocalReq(req),
    });
    broadcastPresence();
    req.on('close', () => { clients.delete(res); broadcastPresence(); });
    return;
  }

  if (m === 'POST' && p === '/api/text') {
    let body;
    try { body = JSON.parse(await readBody(req, MAX_TEXT + 4096)); } catch { return sendJson(res, 400, { error: 'bad request' }); }
    const text = String(body.text || '');
    if (!text.trim()) return sendJson(res, 400, { error: 'empty' });
    const item = { id: newId(), type: 'text', text: text.slice(0, MAX_TEXT), from: String(body.from || '裝置').slice(0, 40), fromId: String(body.fromId || '').slice(0, 64), time: Date.now() };
    addItem(item);
    return sendJson(res, 200, item);
  }

  if (m === 'POST' && p === '/api/upload') {
    const name = sanitizeName(decodeHeader(req.headers['x-filename'], 'file'));
    const tmp = path.join(SAVE_DIR, `.part-${newId()}`);
    try {
      await pipeline(req, fs.createWriteStream(tmp));
    } catch {
      fsp.unlink(tmp).catch(() => {});
      if (!res.headersSent && !res.destroyed) sendJson(res, 400, { error: 'upload aborted' });
      return;
    }
    const finalPath = uniquePath(name);
    fs.renameSync(tmp, finalPath);
    const size = fs.statSync(finalPath).size;
    const fileName = path.basename(finalPath);
    const item = {
      id: newId(), type: 'file', name: fileName, file: fileName, size, mime: mimeOf(fileName),
      from: decodeHeader(req.headers['x-from'], '裝置').slice(0, 40), fromId: decodeHeader(req.headers['x-from-id'], '').slice(0, 64), time: Date.now(),
    };
    addItem(item);
    console.log(`收到檔案 ${fileName} (${size} bytes) 來自 ${item.from}`);
    return sendJson(res, 200, item);
  }

  let mm;
  if ((m === 'GET' || m === 'HEAD') && (mm = /^\/files\/([\w-]+)$/.exec(p))) {
    const item = items.find(i => i.id === mm[1] && i.type === 'file');
    if (!item) { res.writeHead(404); return res.end('Not found'); }
    return serveFile(req, res, item, url.searchParams.has('inline'));
  }

  if (m === 'DELETE' && (mm = /^\/api\/items\/([\w-]+)$/.exec(p))) {
    items = items.filter(i => i.id !== mm[1]);
    saveSoon();
    broadcast({ type: 'remove', id: mm[1] });
    return sendJson(res, 200, { ok: true });
  }
  if (m === 'DELETE' && p === '/api/items') {
    items = [];
    saveSoon();
    broadcast({ type: 'clear' });
    return sendJson(res, 200, { ok: true });
  }

  // computer-only actions
  if (m === 'POST' && p === '/api/open-folder') {
    if (!isLocalReq(req)) return sendJson(res, 403, { error: 'forbidden' });
    openExplorer([SAVE_DIR]);
    return sendJson(res, 200, { ok: true });
  }
  if (m === 'POST' && (mm = /^\/api\/reveal\/([\w-]+)$/.exec(p))) {
    if (!isLocalReq(req)) return sendJson(res, 403, { error: 'forbidden' });
    const item = items.find(i => i.id === mm[1] && i.type === 'file');
    if (!item) return sendJson(res, 404, { error: 'not found' });
    openExplorer(['/select,', path.join(SAVE_DIR, item.file)]);
    return sendJson(res, 200, { ok: true });
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not found');
}

const server = http.createServer((req, res) => {
  handle(req, res).catch(err => {
    console.error(err);
    if (!res.headersSent) sendJson(res, 500, { error: 'server error' });
    else res.destroy();
  });
});
server.requestTimeout = 0; // allow very large uploads
server.on('error', err => {
  if (err.code === 'EADDRINUSE') { console.log(`快傳已經在執行中 (port ${PORT})`); process.exit(0); }
  throw err;
});
server.listen(PORT, '0.0.0.0', () => {
  console.log(`快傳 QuickDrop 已啟動`);
  console.log(`  電腦：http://localhost:${PORT}/`);
  for (const a of lanAddresses()) console.log(`  手機：http://${a.address}:${PORT}/   (${a.name})`);
  console.log(`  收到的檔案存在：${SAVE_DIR}`);
});

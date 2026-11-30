'use strict';
// HTTP routes. Each route is { method, path, handler(req, res, ctx, params, url) }.
// `path` is either an exact string or a RegExp whose groups become `params`.

const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const { pipeline } = require('stream/promises');
const { mimeOf, newId, isLocalRequest, decodeHeader, sanitizeName, uniquePath, readBody, sendJson } = require('./util');

const MAX_TEXT = 1024 * 1024; // 1 MB of text per message

// ---------- static files ----------

/** Serve a file from public/, refusing anything that resolves outside it. */
async function serveStatic(res, publicDir, relPath) {
  const root = path.resolve(publicDir);
  const file = path.resolve(root, '.' + path.posix.normalize('/' + relPath));
  if (!file.startsWith(root + path.sep)) { res.writeHead(404); return res.end('Not found'); }
  try {
    const data = await fsp.readFile(file);
    res.writeHead(200, { 'Content-Type': mimeOf(file), 'Cache-Control': 'no-cache' });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end('Not found');
  }
}

/** Stream a received file, with Range support (needed for video playback on iPhone). */
async function serveFile(req, res, saveDir, item, inline) {
  const full = path.join(saveDir, item.file);
  let stat;
  try { stat = await fsp.stat(full); } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('檔案已不存在（可能被移動或刪除了）');
  }
  const encoded = encodeURIComponent(item.name);
  const headers = {
    'Content-Type': mimeOf(item.name),
    'Accept-Ranges': 'bytes',
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${encoded}"; filename*=UTF-8''${encoded}`,
    'Cache-Control': 'private, max-age=3600',
  };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : stat.size - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : stat.size - 1;
    start = Math.max(0, start);
    end = Math.min(end, stat.size - 1);
    if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }); return res.end(); }
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Content-Length': end - start + 1 });
    if (req.method === 'HEAD') return res.end();
    return fs.createReadStream(full, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, 'Content-Length': stat.size });
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(full).pipe(res);
}

// ---------- handlers ----------

async function manifest(req, res, ctx) {
  // iPhone / iPad (iPadOS reports itself as "Macintosh") cannot download files from a
  // home-screen web app in standalone mode, so on Apple devices the icon opens in Safari.
  const data = JSON.parse(await fsp.readFile(path.join(ctx.publicDir, 'manifest.webmanifest'), 'utf8'));
  if (/iPhone|iPad|iPod|Macintosh/i.test(req.headers['user-agent'] || '')) data.display = 'browser';
  res.writeHead(200, { 'Content-Type': 'application/manifest+json', 'Cache-Control': 'no-cache', Vary: 'User-Agent' });
  res.end(JSON.stringify(data));
}

function icon(name) {
  return (req, res, ctx) => {
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=86400' });
    res.end(ctx.icons[name]);
  };
}

function info(req, res, ctx) {
  const local = isLocalRequest(req);
  sendJson(res, 200, {
    port: ctx.port,
    local,
    hostname: os.hostname(),
    addresses: local ? ctx.lanAddresses() : [],
    saveDir: local ? ctx.saveDir : undefined,
  });
}

function events(req, res, ctx, params, url) {
  ctx.hub.attach(req, res, {
    id: (url.searchParams.get('id') || 'anon').slice(0, 64),
    name: (url.searchParams.get('name') || '裝置').slice(0, 40),
    local: isLocalRequest(req),
  });
}

async function postText(req, res, ctx) {
  let body;
  try { body = JSON.parse(await readBody(req, MAX_TEXT + 4096)); } catch { return sendJson(res, 400, { error: 'bad request' }); }
  const text = String(body.text || '');
  if (!text.trim()) return sendJson(res, 400, { error: 'empty' });
  const item = ctx.store.add({
    id: newId(), type: 'text', text: text.slice(0, MAX_TEXT),
    from: String(body.from || '裝置').slice(0, 40), fromId: String(body.fromId || '').slice(0, 64), time: Date.now(),
  });
  sendJson(res, 200, item);
}

async function upload(req, res, ctx) {
  const name = sanitizeName(decodeHeader(req.headers['x-filename'], 'file'));
  const tmp = path.join(ctx.saveDir, `.part-${newId()}`);
  try {
    await pipeline(req, fs.createWriteStream(tmp));
  } catch {
    fsp.unlink(tmp).catch(() => {});
    if (!res.headersSent && !res.destroyed) sendJson(res, 400, { error: 'upload aborted' });
    return;
  }
  // pick the final name and rename synchronously, so two uploads can't claim the same name
  const finalPath = uniquePath(ctx.saveDir, name);
  fs.renameSync(tmp, finalPath);
  const fileName = path.basename(finalPath);
  const item = ctx.store.add({
    id: newId(), type: 'file', name: fileName, file: fileName, size: fs.statSync(finalPath).size, mime: mimeOf(fileName),
    from: decodeHeader(req.headers['x-from'], '裝置').slice(0, 40),
    fromId: decodeHeader(req.headers['x-from-id'], '').slice(0, 64),
    time: Date.now(),
  });
  ctx.log(`收到檔案 ${fileName} (${item.size} bytes) 來自 ${item.from}`);
  sendJson(res, 200, item);
}

function download(req, res, ctx, [id], url) {
  const item = ctx.store.get(id);
  if (!item || item.type !== 'file') { res.writeHead(404); return res.end('Not found'); }
  return serveFile(req, res, ctx.saveDir, item, url.searchParams.has('inline'));
}

/** Wrap a handler so only requests from this computer may call it. */
function localOnly(handler) {
  return (req, res, ...rest) => (isLocalRequest(req) ? handler(req, res, ...rest) : sendJson(res, 403, { error: 'forbidden' }));
}

const routes = [
  { method: 'GET', path: '/', handler: (req, res, ctx) => serveStatic(res, ctx.publicDir, 'index.html') },
  { method: 'GET', path: '/manifest.webmanifest', handler: manifest },
  { method: 'GET', path: '/icon-180.png', handler: icon(180) },
  { method: 'GET', path: '/icon-512.png', handler: icon(512) },
  { method: 'GET', path: '/icon-64.png', handler: icon(64) },
  { method: 'GET', path: '/favicon.ico', handler: icon(64) },

  { method: 'GET', path: '/api/ping', handler: (req, res) => sendJson(res, 200, { ok: true, app: 'quickdrop' }) },
  { method: 'GET', path: '/api/info', handler: info },
  { method: 'GET', path: '/api/items', handler: (req, res, ctx) => sendJson(res, 200, ctx.store.list()) },
  { method: 'GET', path: '/api/events', handler: events },
  { method: 'POST', path: '/api/text', handler: postText },
  { method: 'POST', path: '/api/upload', handler: upload },
  { method: ['GET', 'HEAD'], path: /^\/files\/([\w-]+)$/, handler: download },
  { method: 'DELETE', path: /^\/api\/items\/([\w-]+)$/, handler: (req, res, ctx, [id]) => { ctx.store.remove(id); sendJson(res, 200, { ok: true }); } },
  { method: 'DELETE', path: '/api/items', handler: (req, res, ctx) => { ctx.store.clear(); sendJson(res, 200, { ok: true }); } },

  // computer-only actions
  { method: 'POST', path: '/api/open-folder', handler: localOnly((req, res, ctx) => { ctx.openExplorer([ctx.saveDir]); sendJson(res, 200, { ok: true }); }) },
  {
    method: 'POST', path: /^\/api\/reveal\/([\w-]+)$/, handler: localOnly((req, res, ctx, [id]) => {
      const item = ctx.store.get(id);
      if (!item || item.type !== 'file') return sendJson(res, 404, { error: 'not found' });
      ctx.openExplorer(['/select,', path.join(ctx.saveDir, item.file)]);
      sendJson(res, 200, { ok: true });
    }),
  },
];

/** Find the route for a request. Returns { handler, params } or null. */
function matchRoute(method, pathname) {
  for (const r of routes) {
    const methods = Array.isArray(r.method) ? r.method : [r.method];
    if (!methods.includes(method)) continue;
    if (typeof r.path === 'string') {
      if (r.path === pathname) return { handler: r.handler, params: [] };
    } else {
      const m = r.path.exec(pathname);
      if (m) return { handler: r.handler, params: m.slice(1) };
    }
  }
  return null;
}

module.exports = { routes, matchRoute, serveStatic };

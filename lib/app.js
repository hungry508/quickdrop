'use strict';
// Wires the pieces together: history store + event hub + routes -> an http.Server.

const fs = require('fs');
const http = require('http');
const path = require('path');
const { spawn } = require('child_process');
const { ItemStore } = require('./item-store');
const { EventHub } = require('./event-hub');
const { matchRoute, serveStatic } = require('./routes');
const { makePng } = require('./icons');
const { sendJson, lanAddresses } = require('./util');

function openExplorer(args) {
  spawn('explorer.exe', args, { detached: true, stdio: 'ignore' }).unref();
}

/**
 * Create a QuickDrop server (not listening yet).
 * @param {object} opts
 * @param {string} opts.saveDir      where received files and the history file go
 * @param {number} opts.port         port shown to phones in /api/info
 * @param {string} [opts.publicDir]  web page files
 * @param {Function} [opts.log]      logger (console.log by default)
 * @param {Function} [opts.openExplorer] replaced in tests so no windows open
 * @returns {{ server: http.Server, store: ItemStore, hub: EventHub, close: Function }}
 */
function createApp({
  saveDir,
  port,
  publicDir = path.join(__dirname, '..', 'public'),
  log = console.log,
  openExplorer: open = openExplorer,
}) {
  fs.mkdirSync(saveDir, { recursive: true });
  const store = new ItemStore(path.join(saveDir, '.quickdrop-history.json')).load();
  const hub = new EventHub();

  // every change to the history is pushed to all open pages
  store.on('add', item => hub.broadcast({ type: 'add', item }));
  store.on('remove', id => hub.broadcast({ type: 'remove', id }));
  store.on('clear', () => hub.broadcast({ type: 'clear' }));

  const ctx = {
    store, hub, saveDir, publicDir, port, log,
    openExplorer: open,
    lanAddresses: () => lanAddresses(),
    icons: { 64: makePng(64), 180: makePng(180), 512: makePng(512) },
  };

  async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const route = matchRoute(req.method, url.pathname);
    if (route) return route.handler(req, res, ctx, route.params, url);
    // anything else under public/ (style.css, app.js, js/*.js)
    if (req.method === 'GET' && !url.pathname.startsWith('/api/')) return serveStatic(res, publicDir, url.pathname);
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('Not found');
  }

  const server = http.createServer((req, res) => {
    Promise.resolve(handle(req, res)).catch(err => {
      console.error(err);
      if (!res.headersSent) sendJson(res, 500, { error: 'server error' });
      else res.destroy();
    });
  });
  server.requestTimeout = 0; // allow very large uploads

  function close() {
    hub.close();
    store.flush();
    return new Promise(resolve => server.close(resolve));
  }

  return { server, store, hub, close };
}

module.exports = { createApp };

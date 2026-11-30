'use strict';
// Server-Sent Events: pushes changes to every open page and tracks which devices are online.

class EventHub {
  /** @param {object} [opts] @param {number} [opts.keepAliveMs=20000] ping interval so idle connections stay open */
  constructor({ keepAliveMs = 20000 } = {}) {
    this._clients = new Map(); // res -> { id, name, local }
    this._timer = setInterval(() => this._ping(), keepAliveMs);
    if (this._timer.unref) this._timer.unref();
  }

  /**
   * Turn a request into an event stream and register the device.
   * @param {object} device { id, name, local }
   */
  attach(req, res, device) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 1500\n\n');
    this._clients.set(res, device);
    this.broadcastPresence();
    req.on('close', () => {
      this._clients.delete(res);
      this.broadcastPresence();
    });
  }

  broadcast(message) {
    const data = `data: ${JSON.stringify(message)}\n\n`;
    for (const res of this._clients.keys()) res.write(data);
  }

  /** Online devices, one entry per device id (a device may have several tabs open). */
  devices() {
    const byId = new Map();
    for (const d of this._clients.values()) byId.set(d.id, { id: d.id, name: d.name, local: d.local });
    return [...byId.values()];
  }

  broadcastPresence() {
    this.broadcast({ type: 'presence', devices: this.devices() });
  }

  /** Close every stream and stop the keep-alive timer. */
  close() {
    clearInterval(this._timer);
    for (const res of this._clients.keys()) res.end();
    this._clients.clear();
  }

  _ping() {
    for (const res of this._clients.keys()) res.write(': ping\n\n');
  }
}

module.exports = { EventHub };

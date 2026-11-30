// Live connection to the computer (Server-Sent Events), reconnecting when the page comes back.

export class Connection {
  /**
   * @param {object} handlers
   * @param {() => string} handlers.url   builds the /api/events URL (device id + name)
   * @param {() => void} handlers.onOpen
   * @param {() => void} handlers.onError
   * @param {(msg: object) => void} handlers.onMessage
   */
  constructor({ url, onOpen, onError, onMessage }) {
    this._url = url;
    this._onOpen = onOpen;
    this._onError = onError;
    this._onMessage = onMessage;
    this._es = null;

    // phones suspend background pages; reconnect (or at least resync) when shown again
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return;
      if (this.closed) this.connect();
      else this._onOpen();
    });
  }

  get closed() {
    return !this._es || this._es.readyState === EventSource.CLOSED;
  }

  /** (Re)open the stream, e.g. after the device name changed. */
  connect() {
    this._es?.close();
    const es = new EventSource(this._url());
    es.onopen = () => this._onOpen();
    es.onerror = () => this._onError();
    es.onmessage = e => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      this._onMessage(msg);
    };
    this._es = es;
  }
}

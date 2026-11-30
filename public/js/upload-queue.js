// Uploads files one at a time and shows a progress bar for each.

import { el, fmtSize } from './util.js';

export class UploadQueue {
  /**
   * @param {HTMLElement} container  progress rows are added here
   * @param {object} opts
   * @param {() => {name: string, id: string}} opts.sender  who is sending (read at upload time)
   * @param {(file: File) => void} opts.onFail
   */
  constructor(container, { sender, onFail }) {
    this.container = container;
    this.sender = sender;
    this.onFail = onFail;
    this._queue = [];
    this._running = false;
  }

  /** @param {Iterable<File>} files */
  add(files) {
    for (const file of files) {
      const status = el('span', {}, '等待中');
      const bar = el('i');
      const row = el('div', { class: 'up' },
        el('div', { class: 'n' }, el('span', {}, file.name), status),
        el('div', { class: 'prog' }, bar));
      this.container.append(row);
      this._queue.push({ file, row, status, bar });
    }
    this._run();
  }

  async _run() {
    if (this._running) return;
    this._running = true;
    while (this._queue.length) {
      const job = this._queue.shift();
      if (await this._upload(job)) {
        job.row.remove();
      } else {
        job.status.textContent = '失敗';
        setTimeout(() => job.row.remove(), 4000);
        this.onFail(job.file);
      }
    }
    this._running = false;
  }

  /** @returns {Promise<boolean>} whether the upload succeeded */
  _upload({ file, status, bar }) {
    // XMLHttpRequest instead of fetch: it reports upload progress
    return new Promise(resolve => {
      const { name, id } = this.sender();
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/upload');
      xhr.setRequestHeader('X-Filename', encodeURIComponent(file.name || 'file'));
      xhr.setRequestHeader('X-From', encodeURIComponent(name));
      xhr.setRequestHeader('X-From-Id', encodeURIComponent(id));
      xhr.setRequestHeader('Content-Type', 'application/octet-stream');
      const t0 = performance.now();
      xhr.upload.onprogress = e => {
        if (!e.lengthComputable) return;
        const pct = e.loaded / e.total * 100;
        bar.style.width = pct + '%';
        const secs = (performance.now() - t0) / 1000;
        status.textContent = `${Math.floor(pct)}% · ${fmtSize(e.loaded / Math.max(secs, 0.1))}/s`;
      };
      xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
      xhr.onerror = xhr.onabort = () => resolve(false);
      xhr.send(file);
    });
  }
}

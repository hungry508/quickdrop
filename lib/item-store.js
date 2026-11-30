'use strict';
// Transfer history (texts and received files), kept in memory and saved to a JSON file.

const fs = require('fs');
const { EventEmitter } = require('events');

/**
 * Emits:
 *   'add'    (item)  after an item is added
 *   'remove' (id)    after an item is removed
 *   'clear'  ()      after the history is cleared
 */
class ItemStore extends EventEmitter {
  /**
   * @param {string} file     JSON file the history is saved to
   * @param {object} [opts]
   * @param {number} [opts.max=300]      oldest items are dropped beyond this
   * @param {number} [opts.saveDelay=300] ms to wait before writing, so bursts cause one write
   */
  constructor(file, { max = 300, saveDelay = 300 } = {}) {
    super();
    this.file = file;
    this.max = max;
    this.saveDelay = saveDelay;
    this._items = [];
    this._saveTimer = null;
  }

  /** Load the saved history; a missing or broken file starts an empty history. */
  load() {
    try {
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this._items = Array.isArray(data) ? data.slice(-this.max) : [];
    } catch {
      this._items = [];
    }
    return this;
  }

  /** All items, oldest first (a copy, so callers can't change the store by accident). */
  list() {
    return this._items.slice();
  }

  get size() {
    return this._items.length;
  }

  get(id) {
    return this._items.find(i => i.id === id);
  }

  add(item) {
    this._items.push(item);
    if (this._items.length > this.max) this._items = this._items.slice(-this.max);
    this._scheduleSave();
    this.emit('add', item);
    return item;
  }

  /** @returns {boolean} whether an item with this id existed */
  remove(id) {
    const before = this._items.length;
    this._items = this._items.filter(i => i.id !== id);
    const removed = this._items.length !== before;
    this._scheduleSave();
    this.emit('remove', id);
    return removed;
  }

  clear() {
    this._items = [];
    this._scheduleSave();
    this.emit('clear');
  }

  /** Write pending changes now (used on shutdown and in tests). */
  flush() {
    clearTimeout(this._saveTimer);
    this._saveTimer = null;
    fs.writeFileSync(this.file, JSON.stringify(this._items));
  }

  _scheduleSave() {
    clearTimeout(this._saveTimer);
    this._saveTimer = setTimeout(() => {
      this._saveTimer = null;
      fs.promises.writeFile(this.file, JSON.stringify(this._items)).catch(err => console.error('儲存紀錄失敗', err));
    }, this.saveDelay);
    if (this._saveTimer.unref) this._saveTimer.unref();
  }
}

module.exports = { ItemStore };

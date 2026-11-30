// The list of sent / received items, newest at the top.

import { api, copyText, el, fmtSize, fmtTime, linkify, toast } from './util.js';

const IMAGE_PREVIEW = /^image\/(png|jpe?g|gif|webp|bmp)/;

export class Feed {
  /**
   * @param {HTMLElement} container  where the cards go
   * @param {HTMLElement} countEl    shows "共 N 筆"
   * @param {object} opts
   * @param {string} opts.myId       this device's id (its own items are shown on the right)
   * @param {object} opts.device     from device.js
   */
  constructor(container, countEl, { myId, device }) {
    this.container = container;
    this.countEl = countEl;
    this.myId = myId;
    this.device = device;
    this.items = [];
  }

  get length() {
    return this.items.length;
  }

  /** Replace everything (after (re)connecting). */
  setItems(items) {
    this.items = items.slice();
    this.container.textContent = '';
    for (let i = this.items.length - 1; i >= 0; i--) this.container.append(this._render(this.items[i], false));
    this._updateEmptyAndCount();
  }

  /** @returns {boolean} false when the item was already shown */
  add(item) {
    if (this.items.some(x => x.id === item.id)) return false;
    this.items.push(item);
    this.container.querySelector('.empty')?.remove();
    this.container.prepend(this._render(item, true));
    this._updateEmptyAndCount();
    return true;
  }

  remove(id) {
    this.items = this.items.filter(i => i.id !== id);
    this.container.querySelector(`[data-id="${CSS.escape(id)}"]`)?.remove();
    this._updateEmptyAndCount();
  }

  clear() {
    this.setItems([]);
  }

  _updateEmptyAndCount() {
    this.countEl.textContent = this.items.length ? `共 ${this.items.length} 筆` : '';
    if (!this.items.length && !this.container.querySelector('.empty')) {
      this.container.append(el('div', { class: 'empty' }, this.device.isLocal
        ? '還沒有東西。拖曳檔案到視窗，或輸入文字傳給手機。'
        : '還沒有東西。選檔案或輸入文字傳給電腦。'));
    }
  }

  _render(item, isNew) {
    const mine = item.fromId === this.myId;
    const card = el('article', { class: 'card item' + (mine ? ' mine' : '') + (isNew ? ' new' : ''), 'data-id': item.id });
    card.append(el('div', { class: 'meta' }, `${mine ? '我' : item.from} · ${fmtTime(item.time)}`));
    card.append(el('button', {
      class: 'del', title: '從紀錄移除', 'aria-label': '移除',
      onclick: () => api(`/api/items/${item.id}`, { method: 'DELETE' }).catch(() => toast('移除失敗')),
    }, '×'));
    if (item.type === 'text') this._renderText(card, item);
    else this._renderFile(card, item);
    return card;
  }

  _renderText(card, item) {
    card.append(el('div', { class: 'txt' }, linkify(item.text)));
    card.append(el('div', { class: 'actions' },
      el('button', {
        class: 'btn primary',
        onclick: async () => toast(await copyText(item.text) ? '已複製 ✓' : '複製失敗，請長按文字手動複製'),
      }, '複製')));
  }

  _renderFile(card, item) {
    const href = `/files/${item.id}`;
    if (IMAGE_PREVIEW.test(item.mime || '')) {
      card.append(el('a', { href: href + '?inline', target: '_blank' },
        el('img', { class: 'thumb', src: href + '?inline', loading: 'lazy', alt: item.name })));
    }
    const ext = (item.name.split('.').pop() || '').slice(0, 4);
    card.append(el('div', { class: 'file' },
      el('div', { class: 'ficon' }, item.name.includes('.') ? ext : 'FILE'),
      el('div', {}, el('div', { class: 'fname' }, item.name), el('div', { class: 'fsize' }, fmtSize(item.size)))));

    const actions = el('div', { class: 'actions' });
    if (this.device.isLocal) {
      // the computer already has the file on disk
      actions.append(el('button', {
        class: 'btn primary',
        onclick: () => api(`/api/reveal/${item.id}`, { method: 'POST' }).catch(() => toast('找不到檔案')),
      }, '在資料夾中顯示'));
      actions.append(el('a', { class: 'btn', href: href + '?inline', target: '_blank' }, '開啟'));
    } else {
      actions.append(el('a', {
        class: 'btn primary', href, download: item.name,
        onclick: () => {
          if (!this.device.isIOS) return;
          toast(/^image\//.test(item.mime || '')
            ? '存到「檔案」App →「下載項目」；要存進相簿請長按圖片 →「加入照片」'
            : '存到「檔案」App →「下載項目」', 4000);
        },
      }, '下載'));
      actions.append(el('a', { class: 'btn', href: href + '?inline', target: '_blank' }, '預覽'));
    }
    card.append(actions);
  }
}

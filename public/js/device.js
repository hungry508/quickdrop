// What kind of device this page runs on, and its saved preferences.

import { storage } from './util.js';

const ua = navigator.userAgent;
const isIOS = /iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isAndroid = /Android/i.test(ua);

export const device = Object.freeze({
  /** page opened on the computer running the server */
  isLocal: ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname),
  isIOS,
  isAndroid,
  isPhone: isIOS || isAndroid,
  isStandalone: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
});

/** Per-device preferences remembered in localStorage. */
export class Settings {
  constructor() {
    let id = storage.get('qd-id');
    if (!id) {
      id = Math.random().toString(36).slice(2) + Date.now().toString(36);
      storage.set('qd-id', id);
    }
    /** random id that tells "my" messages apart from the other device's */
    this.id = id;
    this.name = storage.get('qd-name', device.isLocal ? '電腦' : isIOS ? 'iPhone' : isAndroid ? '手機' : '裝置');
    this.notify = storage.get('qd-notify', device.isLocal ? '1' : '0') === '1';
    this.autoDownload = storage.get('qd-autodl', '0') === '1';
  }

  save() {
    storage.set('qd-name', this.name);
    storage.set('qd-notify', this.notify ? '1' : '0');
    storage.set('qd-autodl', this.autoDownload ? '1' : '0');
  }
}

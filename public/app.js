// Page entry point: connects the pieces in js/ to the HTML in index.html.

import { $, api, copyText, el, storage, toast } from './js/util.js';
import { device, Settings } from './js/device.js';
import { Feed } from './js/feed.js';
import { Connection } from './js/connection.js';
import { UploadQueue } from './js/upload-queue.js';

const settings = new Settings();
const feed = new Feed($('#feed'), $('#count'), { myId: settings.id, device });
const uploads = new UploadQueue($('#uploads'), {
  sender: () => ({ name: settings.name, id: settings.id }),
  onFail: file => toast(`「${file.name}」傳送失敗`),
});

// ---------- connection status ----------
let devices = [];
let pairManual = false; // user opened/closed the QR panel themselves

function setStatus(state) {
  const dot = $('#dot'), txt = $('#statusText');
  dot.className = 'dot' + (state === 'on' ? ' on' : state === 'off' ? ' off' : '');
  if (state === 'off') { txt.textContent = device.isLocal ? '服務未啟動' : '連不到電腦，重試中…'; return; }
  if (state !== 'on') { txt.textContent = '連線中…'; return; }
  if (device.isLocal) {
    const phones = devices.filter(d => d.id !== settings.id && !d.local);
    txt.textContent = phones.length ? `已連線：${phones.map(d => d.name).join('、')}` : '等待手機連線';
    dot.className = 'dot' + (phones.length ? ' on' : '');
    if (!pairManual) togglePair(!phones.length); // show the QR code until a phone connects
  } else {
    txt.textContent = '已連線到電腦';
  }
}

async function loadItems() {
  try { feed.setItems(await api('/api/items')); } catch { /* shown by status */ }
}

const connection = new Connection({
  url: () => `/api/events?id=${encodeURIComponent(settings.id)}&name=${encodeURIComponent(settings.name)}`,
  onOpen: loadItems,
  onError: () => setStatus('off'),
  onMessage: msg => {
    switch (msg.type) {
      case 'add':
        if (feed.add(msg.item) && msg.item.fromId !== settings.id) onIncoming(msg.item);
        break;
      case 'remove': feed.remove(msg.id); break;
      case 'clear': feed.clear(); break;
      case 'presence': devices = msg.devices; setStatus('on'); break;
    }
  },
});

// ---------- incoming items: toast / notification / auto-download ----------
let unread = 0;
function onIncoming(item) {
  const label = item.type === 'text' ? item.text.slice(0, 80) : `📎 ${item.name}`;
  if (document.hidden || !document.hasFocus()) {
    unread++;
    document.title = `(${unread}) 快傳`;
    if (settings.notify && 'Notification' in window && Notification.permission === 'granted') {
      try {
        const n = new Notification(`來自 ${item.from}`, { body: label, icon: '/icon-180.png', tag: item.id });
        n.onclick = () => { window.focus(); n.close(); };
      } catch { /* ignore */ }
    }
  } else {
    toast(item.type === 'text' ? '收到文字' : `收到檔案：${item.name}`);
  }
  if (settings.autoDownload && item.type === 'file' && !device.isLocal) {
    const a = el('a', { href: `/files/${item.id}`, download: item.name });
    document.body.append(a);
    a.click();
    a.remove();
  }
}
function clearUnread() { unread = 0; document.title = '快傳'; }
window.addEventListener('focus', clearUnread);
document.addEventListener('visibilitychange', () => { if (!document.hidden) clearUnread(); });

// ---------- sending text ----------
const textEl = $('#text'), sendBtn = $('#send');
function autoGrow() {
  textEl.style.height = 'auto';
  textEl.style.height = Math.min(textEl.scrollHeight, innerHeight * 0.4) + 'px';
}
textEl.value = storage.get('qd-draft', '');
sendBtn.disabled = !textEl.value.trim();
textEl.addEventListener('input', () => {
  sendBtn.disabled = !textEl.value.trim();
  autoGrow();
  storage.set('qd-draft', textEl.value);
});
textEl.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !device.isPhone) { e.preventDefault(); sendText(); }
});
$('#hint').textContent = device.isPhone ? '' : 'Enter 送出 · Shift+Enter 換行 · Ctrl+V 可貼上檔案';
sendBtn.onclick = sendText;

async function sendText() {
  const text = textEl.value;
  if (!text.trim()) return;
  sendBtn.disabled = true;
  try {
    await api('/api/text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, from: settings.name, fromId: settings.id }),
    });
    textEl.value = '';
    storage.set('qd-draft', '');
    autoGrow();
  } catch {
    toast('傳送失敗，請確認連線');
    sendBtn.disabled = false;
  }
}

// ---------- sending files: picker, paste, drag & drop ----------
$('#pick').onclick = () => $('#file').click();
$('#file').onchange = e => {
  if (e.target.files.length) uploads.add([...e.target.files]);
  e.target.value = '';
};

document.addEventListener('paste', e => {
  const files = [...(e.clipboardData?.files || [])];
  if (!files.length) return;
  e.preventDefault();
  // screenshots arrive as "image.png"; give them a unique, readable name
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '');
  uploads.add(files.map((f, i) => (/^image\.\w+$/.test(f.name)
    ? new File([f], `貼上圖片-${stamp}${i ? '-' + i : ''}.${f.name.split('.').pop()}`, { type: f.type })
    : f)));
});

let dragDepth = 0;
const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; $('#drop').classList.add('show'); });
addEventListener('dragover', e => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('dragleave', e => {
  if (!hasFiles(e)) return;
  if (--dragDepth <= 0) { dragDepth = 0; $('#drop').classList.remove('show'); }
});
addEventListener('drop', e => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  $('#drop').classList.remove('show');
  const files = [...e.dataTransfer.files].filter(f => f.size > 0 || f.type);
  if (files.length) uploads.add(files); else toast('不支援直接拖資料夾，請先壓縮成 zip');
});

$('#clearAll').onclick = async () => {
  if (!feed.length || !confirm('清空所有紀錄？（已收到的檔案不會被刪除）')) return;
  try { await api('/api/items', { method: 'DELETE' }); } catch { toast('清空失敗'); }
};

// ---------- computer only: QR code panel ----------
function togglePair(show) {
  $('#pair').classList.toggle('show', show);
  $('#showPair').hidden = show || !device.isLocal;
}

function showQrCode(url) {
  const s = document.createElement('script');
  s.src = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
  s.onload = () => {
    $('#qr').textContent = '';
    new window.QRCode($('#qr'), { text: url, width: 280, height: 280, correctLevel: window.QRCode.CorrectLevel.M });
  };
  s.onerror = () => {
    $('#qr').textContent = '';
    $('#qr').append(el('span', { style: 'color:#666;font-size:12px;padding:8px;text-align:center' },
      '（離線無法產生 QR Code，請在手機手動輸入下方網址）'));
  };
  document.head.append(s);
}

async function initPairPanel() {
  if (!device.isLocal) return;
  const info = await api('/api/info');
  const addrs = info.addresses;
  if (!addrs.length) {
    $('#phoneUrl').textContent = '找不到網路，請先連上手機熱點或 Wi-Fi';
  } else {
    const url = `http://${addrs[0].address}:${info.port}/`;
    $('#phoneUrl').textContent = url;
    $('#copyUrl').onclick = async () => toast(await copyText(url) ? '已複製網址' : '複製失敗');
    $('#altIps').textContent = addrs.length > 1
      ? '連不上？試試：' + addrs.slice(1).map(a => `${a.address}（${a.name}）`).join('、')
      : '';
    showQrCode(url);
  }
  $('#openFolder').onclick = () => api('/api/open-folder', { method: 'POST' });
  $('#hidePair').onclick = () => { pairManual = true; togglePair(false); };
  $('#showPair').onclick = () => { pairManual = true; togglePair(true); };
}

// ---------- phone only: add-to-home-screen tip ----------
function initHomeScreenTip() {
  if (device.isIOS && device.isStandalone) {
    // icon added by an older version: it opens full-screen, where iOS can't download files
    $('#tip').querySelector('b').textContent = '這個圖示是舊版，無法下載檔案：';
    $('#tipText').textContent = '請長按主畫面上的「快傳」圖示 →「移除 App」，再用 Safari 打開這個網址 → 分享 →「加入主畫面」重新加入一次。';
    $('#tipClose').hidden = true;
    $('#tip').classList.add('show');
  } else if (device.isPhone && !device.isStandalone && storage.get('qd-tip-done') !== '1') {
    $('#tipText').textContent = device.isIOS
      ? '用 Safari 打開此頁 → 點「分享」按鈕 → 「加入主畫面」。之後從主畫面的「快傳」圖示打開即可。下載的檔案會在「檔案」App →「下載項目」。'
      : '點 Chrome 右上角「⋮」→「加到主畫面」（或「安裝應用程式」）。之後從主畫面的「快傳」圖示打開即可。';
    $('#tip').classList.add('show');
  }
  $('#tipClose').onclick = () => { storage.set('qd-tip-done', '1'); $('#tip').classList.remove('show'); };
}

// ---------- settings dialog ----------
function initSettingsDialog() {
  const dlg = $('#settings');
  $('#notifyRow').hidden = !device.isLocal;
  $('#autoDlChk').closest('label').hidden = device.isLocal; // the computer already saves everything to a folder
  $('#settingsBtn').onclick = () => {
    $('#nameInput').value = settings.name;
    $('#notifyChk').checked = settings.notify;
    $('#autoDlChk').checked = settings.autoDownload;
    dlg.showModal();
  };
  $('#cancelSettings').onclick = () => dlg.close();
  $('#saveSettings').onclick = async () => {
    const name = $('#nameInput').value.trim() || settings.name;
    const renamed = name !== settings.name;
    settings.name = name;
    settings.notify = $('#notifyChk').checked;
    settings.autoDownload = $('#autoDlChk').checked;
    settings.save();
    if (settings.notify && 'Notification' in window && Notification.permission === 'default') {
      try { await Notification.requestPermission(); } catch { /* ignore */ }
    }
    dlg.close();
    if (renamed) connection.connect(); // so the other device sees the new name
    toast('已儲存');
  };
  // the computer asks for notification permission after the first click (browsers require a gesture)
  if (device.isLocal && settings.notify && 'Notification' in window && Notification.permission === 'default') {
    addEventListener('click', () => { try { Notification.requestPermission(); } catch { /* ignore */ } }, { once: true });
  }
}

// ---------- start ----------
feed.setItems([]);
initHomeScreenTip();
initSettingsDialog();
initPairPanel().catch(() => {});
setStatus('wait');
connection.connect();
autoGrow();

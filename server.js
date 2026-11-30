'use strict';
// 快傳 QuickDrop — 同網路下電腦 ⇄ 手機 快速傳檔案 / 文字
// 只用 Node.js 內建模組，不需要 npm install。
//
//   node server.js                    啟動伺服器
//   node server.js --make-icon a.ico  產生桌面捷徑用的圖示（安裝程式會用到）

const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeIco } = require('./lib/icons');

if (process.argv[2] === '--make-icon') {
  fs.writeFileSync(process.argv[3], makeIco());
  process.exit(0);
}

const { createApp } = require('./lib/app');
const { lanAddresses } = require('./lib/util');

const PORT = Number(process.env.QUICKDROP_PORT) || 8765;
const SAVE_DIR = process.env.QUICKDROP_DIR || path.join(os.homedir(), 'Downloads', 'QuickDrop');

const app = createApp({ saveDir: SAVE_DIR, port: PORT });

app.server.on('error', err => {
  if (err.code === 'EADDRINUSE') {
    console.log(`快傳已經在執行中 (port ${PORT})`);
    process.exit(0);
  }
  throw err;
});

app.server.listen(PORT, '0.0.0.0', () => {
  console.log('快傳 QuickDrop 已啟動');
  console.log(`  電腦：http://localhost:${PORT}/`);
  for (const a of lanAddresses()) console.log(`  手機：http://${a.address}:${PORT}/   (${a.name})`);
  console.log(`  收到的檔案存在：${SAVE_DIR}`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => app.close().then(() => process.exit(0)));
}

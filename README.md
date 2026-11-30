# 快傳 QuickDrop

在同一個網路下，讓 **Windows 電腦 ⇄ 手機** 快速互傳檔案和文字。

- 電腦端：桌面捷徑一點就開，像小工具一樣的獨立視窗
- 手機端：掃一次 QR Code，加到主畫面，之後點圖示就能用，**手機不用安裝任何 App**
- 不用註冊、不用雲端、不用網路流量，檔案直接在區域網路內傳輸
- 只用 Node.js 內建模組，**沒有任何 npm 套件**

## 功能

| 功能 | 說明 |
| --- | --- |
| 傳文字 | 輸入後按 Enter（電腦）或「傳送」（手機），另一邊即時出現，一鍵複製 |
| 傳檔案 | 拖曳到視窗、按「傳檔案」選取、或 Ctrl+V 貼上截圖，支援多檔、大檔，有進度與速度顯示 |
| 即時同步 | 使用 Server-Sent Events，對方送出後立刻出現，不用重新整理 |
| 連線狀態 | 電腦上會顯示「已連線：iPhone」等目前在線的裝置 |
| 圖片預覽 | 圖片檔直接顯示縮圖 |
| 電腦通知 | 視窗不在前景時，收到東西會跳 Windows 通知 |
| 記住設定 | 裝置名稱、通知、自動下載等設定存在各裝置的瀏覽器裡 |
| 傳輸紀錄 | 保留最近 300 筆，重開也還在；可單筆移除或全部清空（不會刪掉實際檔案） |
| 開機自動啟動 | 可選，讓手機隨時都能直接連上 |

## 系統需求

- Windows 10 / 11
- [Node.js](https://nodejs.org) 16 以上（**沒有的話安裝程式會自動用 winget 幫你裝**）
- 手機：任何有瀏覽器的 iPhone / Android

## 安裝

### 方法一：下載安裝檔（最簡單）

1. 點這裡下載 👉 **[QuickDrop-Setup.cmd](https://github.com/hungry508/quickdrop/releases/latest/download/QuickDrop-Setup.cmd)**
2. 雙擊下載好的 `QuickDrop-Setup.cmd`
   - 如果出現「Windows 已保護您的電腦」，按「其他資訊」→「仍要執行」
3. 問「開機自動啟動」時建議按 `Y`
4. 跳出系統管理員視窗時按「是」

它會自動從 GitHub 下載最新版、需要時安裝 Node.js，然後完成安裝。

### 方法二：一行指令

打開 PowerShell，貼上後按 Enter：

```powershell
irm https://raw.githubusercontent.com/hungry508/quickdrop/main/web-install.ps1 | iex
```

### 方法三：手動

1. 下載或 clone 這個專案（下載 zip 的話要先**解壓縮**）
2. 雙擊 `install.bat`

### 安裝程式會做什麼

- 沒有 Node.js 時，用 `winget` 自動安裝 Node.js LTS（失敗時會打開下載頁面）
- 把程式複製到 `%USERPROFILE%\QuickDrop`
- 在桌面和開始功能表建立「快傳」捷徑
- （可選）在「啟動」資料夾建立背景服務捷徑
- 新增名為 `QuickDrop` 的防火牆輸入規則，開放 TCP 8765 讓手機連得進來（需要按一次系統管理員確認）

> 第一次啟動時如果跳出「Windows 安全性警示」詢問 Node.js 的網路存取，請勾選「私人」和「公用」並按「允許」。

## 使用方式

1. 電腦與手機連上**同一個網路**，例如筆電連上手機熱點
2. 點桌面「快傳」，電腦畫面會顯示 QR Code
3. 手機掃 QR Code 打開網頁，然後加到主畫面：
   - **iPhone**：Safari → 分享 → 加入主畫面
   - **Android**：Chrome → ⋮ → 加到主畫面
4. 之後兩邊都可以輸入文字或傳檔案

電腦收到的檔案存在 **`下載\QuickDrop`**。手機收到的檔案按「下載」存到手機。

## 解除安裝

執行 `uninstall.bat`，會移除程式、捷徑和防火牆規則。收到的檔案（`下載\QuickDrop`）會保留。

## 疑難排解

| 狀況 | 解法 |
| --- | --- |
| 手機打不開網頁 | 確認兩邊在同一個網路；在電腦畫面點「手機連線資訊」重新掃 QR Code（電腦的 IP 可能變了） |
| 手機一直顯示「連不到電腦，重試中」 | 檢查防火牆：Windows 安全性 → 防火牆 → 允許應用程式，確認 Node.js 沒被封鎖 |
| 電腦畫面沒有 QR Code | QR Code 產生器從 CDN 載入，需要網路；離線時請在手機手動輸入畫面上的網址 |
| 點捷徑沒反應 | 確認有安裝 Node.js，並在終端機執行 `node --version` 確認能用 |
| 改了程式沒生效 | 先結束背景的 Node.js 程序（工作管理員），再點捷徑重新啟動 |

## 專案結構

```
.
├── server.js                # 進入點：讀設定、啟動伺服器
├── lib/                     # 伺服器（Node.js，CommonJS）
│   ├── app.js               # createApp()：把下面的元件組成 http.Server
│   ├── item-store.js        # class ItemStore：傳輸紀錄（記憶體 + JSON 檔），變更時發出事件
│   ├── event-hub.js         # class EventHub：SSE 即時推播、在線裝置
│   ├── routes.js            # 路由表與各 API 的處理函式
│   ├── icons.js             # 用程式畫出 App 圖示（PNG / ICO）
│   └── util.js              # 檔名清理、MIME、區網 IP 等小工具
├── public/                  # 網頁（電腦和手機共用，ES modules）
│   ├── index.html           # 版面
│   ├── style.css            # 樣式（含深色模式）
│   ├── app.js               # 進入點：把各模組接到畫面上
│   ├── js/
│   │   ├── feed.js          # class Feed：紀錄清單的顯示
│   │   ├── upload-queue.js  # class UploadQueue：逐一上傳、進度條
│   │   ├── connection.js    # class Connection：SSE 連線與重新連線
│   │   ├── device.js        # 裝置判斷與 class Settings（記住的設定）
│   │   └── util.js          # DOM / 格式化小工具
│   └── manifest.webmanifest # 加到主畫面用的 Web App Manifest
├── test/                    # 自動測試（node:test）
├── QuickDrop.vbs            # 啟動器：背景啟動伺服器，再用 Edge App 模式開視窗
├── QuickDrop-Setup.cmd     # 單檔安裝程式（放在 Releases 給人下載）
├── web-install.ps1         # 線上安裝：下載最新版並執行 install.ps1
├── install.bat / .ps1      # 安裝程式
├── uninstall.bat / .ps1    # 解除安裝程式
└── 使用說明.txt             # 給一般使用者的簡易說明
```

## 開發

直接執行伺服器（不需要 `npm install`，沒有任何套件）：

```powershell
npm start
```

然後用瀏覽器開 `http://localhost:8765/`。

執行自動測試（需要 Node.js 18 以上）：

```powershell
npm test
```

測試會在暫存資料夾啟動一個真的伺服器，檢查傳文字、傳檔案、下載、即時推播、檔名安全性等功能。

### 架構

- 伺服器：`ItemStore` 管資料，每次新增 / 刪除都會發出事件；`app.js` 把這些事件接到 `EventHub`，推播給所有開著的頁面。路由只需要呼叫 `store.add()`，不用知道推播的細節。
- 網頁：`app.js` 建立 `Feed`、`UploadQueue`、`Connection`、`Settings`，再把按鈕和事件接上去。每個 class 只負責畫面的一塊。

可用環境變數調整：

| 變數 | 預設 | 說明 |
| --- | --- | --- |
| `QUICKDROP_PORT` | `8765` | 監聽的 port（注意 `QuickDrop.vbs` 和防火牆規則寫死 8765） |
| `QUICKDROP_DIR` | `~/Downloads/QuickDrop` | 收到的檔案與紀錄存放位置 |

### API

| 方法 | 路徑 | 說明 |
| --- | --- | --- |
| GET | `/api/items` | 取得傳輸紀錄 |
| GET | `/api/events?id=&name=` | SSE 即時事件（`add` / `remove` / `clear` / `presence`） |
| POST | `/api/text` | 傳文字，JSON `{ text, from, fromId }` |
| POST | `/api/upload` | 傳檔案，body 為檔案原始內容；標頭 `X-Filename`、`X-From`、`X-From-Id`（URL 編碼） |
| GET | `/files/:id` | 下載檔案（加 `?inline` 為預覽；支援 Range） |
| DELETE | `/api/items/:id` | 從紀錄移除一筆 |
| DELETE | `/api/items` | 清空紀錄 |
| GET | `/api/info` | 電腦的區網 IP 等資訊（只有本機才會回傳 IP） |
| POST | `/api/open-folder`、`/api/reveal/:id` | 在檔案總管開啟資料夾 / 顯示檔案（只限本機呼叫） |

## 安全性說明

- 沒有密碼或配對機制，**同一個網路上的任何人**都能打開頁面、看到紀錄並傳檔案。建議只在自己的手機熱點或家用網路使用，不要在公共 Wi-Fi 使用。
- 傳輸使用 HTTP，未加密。
- 上傳的檔名會經過清理，避免路徑穿越；開啟檔案總管等操作只允許電腦本機呼叫。

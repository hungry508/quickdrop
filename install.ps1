# 快傳 QuickDrop 安裝程式
# 會做的事：
#   1. 把程式複製到 %USERPROFILE%\QuickDrop
#   2. 在桌面建立「快傳」捷徑
#   3. （可選）開機自動在背景啟動，手機隨時連得上
#   4. 新增防火牆規則，允許手機連到 port 8765（會跳出系統管理員確認）
param([switch]$Yes, [switch]$NoAutoNode)
$ErrorActionPreference = 'Stop'
$src = Split-Path -Parent $MyInvocation.MyCommand.Path
# not under AppData: packaged apps (e.g. the Claude desktop app) get AppData writes redirected
$dest = Join-Path $env:USERPROFILE 'QuickDrop'

$nodeDownload = 'https://nodejs.org/zh-tw/download'
function Get-NodeProblem {
  if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    return '這台電腦還沒安裝 Node.js，快傳需要它才能執行。'
  }
  $nodeVer = (& node --version) -replace '^v', ''
  $nodeMajor = 0
  [void][int]::TryParse(($nodeVer -split '\.')[0], [ref]$nodeMajor)
  if ($nodeMajor -lt 16) { return "目前的 Node.js 版本是 $nodeVer，太舊了，快傳需要 16 以上。" }
  return $null
}
$nodeProblem = Get-NodeProblem

# try to install / upgrade Node.js automatically with winget (built into Windows 10/11)
if ($nodeProblem -and -not $NoAutoNode -and (Get-Command winget -ErrorAction SilentlyContinue)) {
  Write-Host $nodeProblem -ForegroundColor Yellow
  Write-Host '正在自動安裝 Node.js LTS（約 1～3 分鐘，若跳出系統管理員視窗請按「是」）...'
  & winget install --id OpenJS.NodeJS.LTS -e --silent --accept-package-agreements --accept-source-agreements
  # pick up the new PATH without reopening the window
  $env:PATH = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
  $nodeProblem = Get-NodeProblem
  if (-not $nodeProblem) { Write-Host "Node.js 安裝完成（$(& node --version)）" -ForegroundColor Green }
}

if ($nodeProblem) {
  Write-Host ''
  Write-Host $nodeProblem -ForegroundColor Red
  Write-Host ''
  Write-Host '無法自動安裝，已經幫你打開 Node.js 下載頁面：'
  Write-Host "  1. 下載「LTS」版本的 Windows 安裝程式（.msi）"
  Write-Host '  2. 安裝時一路按「Next」即可'
  Write-Host '  3. 裝好後，再執行一次快傳安裝程式'
  Write-Host ''
  Write-Host "（如果瀏覽器沒有自動打開，請手動前往 $nodeDownload）"
  try { Start-Process $nodeDownload } catch {}
  if (-not $Yes) { Read-Host '按 Enter 結束' }
  exit 1
}

# stop an older running copy so the new files take effect
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -like '*QuickDrop*server.js*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

Write-Host "安裝到 $dest ..."
New-Item -ItemType Directory -Force $dest | Out-Null
# replace the program folders completely so files removed in a new version don't linger
foreach ($dir in 'lib', 'public') {
  Remove-Item (Join-Path $dest $dir) -Recurse -Force -ErrorAction SilentlyContinue
  Copy-Item (Join-Path $src $dir) (Join-Path $dest $dir) -Recurse -Force
}
Copy-Item (Join-Path $src 'server.js'), (Join-Path $src 'package.json'), (Join-Path $src 'QuickDrop.vbs'), (Join-Path $src 'uninstall.ps1'), (Join-Path $src 'uninstall.bat') $dest -Force
& node (Join-Path $dest 'server.js') --make-icon (Join-Path $dest 'quickdrop.ico')

$ws = New-Object -ComObject WScript.Shell
function New-QuickDropShortcut($path, $extra) {
  $l = $ws.CreateShortcut($path)
  $l.TargetPath = Join-Path $env:WINDIR 'System32\wscript.exe'
  $l.Arguments = "`"$(Join-Path $dest 'QuickDrop.vbs')`" $extra"
  $l.WorkingDirectory = $dest
  $l.IconLocation = Join-Path $dest 'quickdrop.ico'
  $l.Description = '快傳：電腦與手機互傳檔案、文字'
  $l.Save()
}
$desktop = [Environment]::GetFolderPath('Desktop')
New-QuickDropShortcut (Join-Path $desktop '快傳.lnk') ''
New-QuickDropShortcut (Join-Path ([Environment]::GetFolderPath('Programs')) '快傳.lnk') ''
Write-Host '已建立桌面捷徑「快傳」（開始功能表也找得到）' -ForegroundColor Green

$startupLnk = Join-Path ([Environment]::GetFolderPath('Startup')) '快傳 背景服務.lnk'
$ans = if ($Yes) { 'y' } else { Read-Host '要開機自動在背景啟動嗎？這樣手機隨時都能直接連上 (Y/n)' }
if ($ans -notmatch '^[nN]') {
  New-QuickDropShortcut $startupLnk '/server'
  Write-Host '已設定開機自動啟動' -ForegroundColor Green
} elseif (Test-Path $startupLnk) { Remove-Item $startupLnk }

if (Get-NetFirewallRule -DisplayName QuickDrop -ErrorAction SilentlyContinue) {
  Write-Host '防火牆規則已存在（port 8765）' -ForegroundColor Green
} else {
Write-Host '設定防火牆（請在跳出的視窗按「是」）...'
$fw = 'Remove-NetFirewallRule -DisplayName QuickDrop -ErrorAction SilentlyContinue; New-NetFirewallRule -DisplayName QuickDrop -Direction Inbound -Protocol TCP -LocalPort 8765 -Action Allow -Profile Any | Out-Null'
try {
  Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile', '-Command', $fw
  Write-Host '防火牆已開放 port 8765' -ForegroundColor Green
} catch {
  Write-Host '防火牆設定被取消。之後第一次啟動若跳出 Windows 安全性警示，請勾選「私人」和「公用」網路並按「允許」。' -ForegroundColor Yellow
}
}

Start-Process wscript.exe -ArgumentList "`"$(Join-Path $dest 'QuickDrop.vbs')`""
Write-Host ''
Write-Host '完成！快傳視窗已打開，用手機掃畫面上的 QR Code 即可連線。' -ForegroundColor Green
Write-Host '收到的檔案會存在：下載\QuickDrop'
if (-not $Yes) { Read-Host '按 Enter 關閉' }

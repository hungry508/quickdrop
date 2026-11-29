# 快傳 QuickDrop 線上安裝：從 GitHub 下載最新版並執行安裝程式
#   irm https://raw.githubusercontent.com/hungry508/quickdrop/main/web-install.ps1 | iex
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'   # Invoke-WebRequest is much faster without the progress bar
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  $zipUrl = 'https://github.com/hungry508/quickdrop/archive/refs/heads/main.zip'
  $work = Join-Path $env:TEMP ('quickdrop-setup-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
  try {
    Write-Host ''
    Write-Host '=== 快傳 QuickDrop 安裝 ===' -ForegroundColor Cyan
    Write-Host '正在從 GitHub 下載最新版...'
    New-Item -ItemType Directory -Force $work | Out-Null
    $zip = Join-Path $work 'quickdrop.zip'
    Invoke-WebRequest -UseBasicParsing $zipUrl -OutFile $zip
    Expand-Archive $zip -DestinationPath $work -Force
    $installer = Get-ChildItem $work -Recurse -Filter 'install.ps1' | Select-Object -First 1
    if (-not $installer) { throw '下載的檔案裡找不到 install.ps1' }
    & powershell -NoProfile -ExecutionPolicy Bypass -File $installer.FullName
  } catch {
    Write-Host "安裝失敗：$($_.Exception.Message)" -ForegroundColor Red
    Write-Host '請確認網路連線正常後再試一次。'
    Read-Host '按 Enter 結束'
  } finally {
    Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
  }
}

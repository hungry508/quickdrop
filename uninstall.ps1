# 快傳 QuickDrop 解除安裝（收到的檔案 下載\QuickDrop 會保留）
$dest = Join-Path $env:USERPROFILE 'QuickDrop'
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -like '*QuickDrop*server.js*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
Remove-Item (Join-Path ([Environment]::GetFolderPath('Desktop')) '快傳.lnk') -ErrorAction SilentlyContinue
Remove-Item (Join-Path ([Environment]::GetFolderPath('Programs')) '快傳.lnk') -ErrorAction SilentlyContinue
Remove-Item (Join-Path ([Environment]::GetFolderPath('Startup')) '快傳 背景服務.lnk') -ErrorAction SilentlyContinue
Remove-Item $dest -Recurse -Force -ErrorAction SilentlyContinue
try { Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile', '-Command', 'Remove-NetFirewallRule -DisplayName QuickDrop -ErrorAction SilentlyContinue' } catch {}
Write-Host '已解除安裝。收到的檔案仍保留在 下載\QuickDrop。'
Read-Host '按 Enter 關閉'

@echo off
rem QuickDrop one-file installer: downloads the latest version from GitHub and installs it.
title QuickDrop Setup
powershell -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor 3072; $s = [Text.Encoding]::UTF8.GetString((New-Object Net.WebClient).DownloadData('https://raw.githubusercontent.com/hungry508/quickdrop/main/web-install.ps1')).TrimStart([char]0xFEFF); Invoke-Expression $s"

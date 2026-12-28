@echo off
setlocal
cd /d "%~dp0"
title TV PC - Setup iPhone
echo Dang mo trang thiet lap iPhone...
start "" "%~dp0YouTubeTV.exe" --remote-only
powershell.exe -NoProfile -NonInteractive -Command "$url='http://localhost:8547/setup-iphone'; for($i=0;$i -lt 45;$i++){try{$page=Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 2; if($page.Content.Contains('setup-iphone.js')){Start-Process $url;exit 0}}catch{};Start-Sleep -Seconds 1};exit 1"
if errorlevel 1 (
  echo Chua mo duoc trang setup. Hay khoi dong lai TV PC va mo http://localhost:8547/setup-iphone
  pause
)

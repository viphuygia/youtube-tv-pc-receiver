@echo off
setlocal
cd /d "%~dp0"
title TV PC - Setup iPhone
echo TV PC - http://127.0.0.1:8547/setup-iphone
echo Neu tieu de co chu Select, bam Esc de tiep tuc.
set "NODE=node.exe"
if exist "bin\node.exe" set "NODE=%~dp0bin\node.exe"
if exist "node.exe" set "NODE=%~dp0node.exe"
"%NODE%" "%~dp0setup-iphone.cjs"
if errorlevel 1 (
  echo Kiem tra phien ban TV PC va log tai "%TEMP%\YouTubeTV_server.log"
  pause
  exit /b 1
)
start "" "http://127.0.0.1:8547/setup-iphone"
if errorlevel 1 pause

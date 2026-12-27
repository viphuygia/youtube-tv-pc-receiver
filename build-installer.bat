@echo off
cd /d "%~dp0"
call npm run build:remote || exit /b 1
call npm run build || exit /b 1
node portable.mjs --installer

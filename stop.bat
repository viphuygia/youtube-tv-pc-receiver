@echo off
curl.exe --silent --fail --max-time 3 -X POST http://127.0.0.1:8547/api/quit >nul
if errorlevel 1 echo TV PC is not responding.

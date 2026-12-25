@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ============================================================
echo   KARAOKE TET — CHAM DIEM & MC BOT (GOOGLE TV / WINDOWS)
echo ============================================================

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [LOI] Khong tim thay Node.js. Hay cai dat Node.js truoc khi chay.
    pause
    exit /b 1
)

if not exist node_modules (
    echo [1/3] Dang cai dat thu vien...
    call npm install --legacy-peer-deps
)

if not exist "dist\index.html" (
    echo [2/3] Dang build giao dien Karaoke Tet...
    call npm run build
    if %errorlevel% neq 0 (
        echo [LOI] Build giao dien that bai!
        pause
        exit /b 1
    )
)

curl -s -f http://127.0.0.1:8547/api/karaoke/state >nul 2>&1
if %errorlevel% neq 0 (
    echo [3/3] Dang khoi dong may chu Karaoke Tet tren cong 8547...
    powershell -NoProfile -WindowStyle Hidden -Command "$env:NODE_ENV='production'; Start-Process -FilePath 'cmd.exe' -ArgumentList '/c npx tsx server.ts' -WorkingDirectory '%~dp0' -WindowStyle Hidden"

    set /a WAIT_COUNT=0
    :WAIT_KARAOKE
    curl -s -f http://127.0.0.1:8547/api/karaoke/state >nul 2>&1
    if %errorlevel% neq 0 (
        set /a WAIT_COUNT+=1
        if %WAIT_COUNT% gtr 30 (
            echo [LOI] May chu khong phan hoi sau 30 giay.
            pause
            exit /b 1
        )
        ping 127.0.0.1 -n 2 >nul
        goto WAIT_KARAOKE
    )
)

set "CHROME_PATH="
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" set "CHROME_PATH=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" set "CHROME_PATH=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if exist "%LocalAppData%\Google\Chrome\Application\chrome.exe" set "CHROME_PATH=%LocalAppData%\Google\Chrome\Application\chrome.exe"

set "EDGE_PATH="
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" set "EDGE_PATH=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" set "EDGE_PATH=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"

set "K_URL=http://127.0.0.1:8547/karaoke"
set "K_FLAGS=--autoplay-policy=no-user-gesture-required --start-fullscreen --app=%K_URL%"

if defined CHROME_PATH (
    start "" "%CHROME_PATH%" %K_FLAGS%
    exit /b 0
)

if defined EDGE_PATH (
    start "" "%EDGE_PATH%" %K_FLAGS%
    exit /b 0
)

start "" "%K_URL%"
exit /b 0

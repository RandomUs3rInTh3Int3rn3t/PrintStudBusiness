@echo off
setlocal
title PH ID Studio - Local Server
cd /d "%~dp0"

echo ============================================================
echo   PH ID Studio - Offline Photo Prep ^& 300 DPI Print Layout
echo ============================================================
echo.

REM 1. Verify Node.js is installed
where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js is not installed on this PC.
    echo.
    echo Please install Node.js LTS ^(v18 or newer^) from:
    echo   https://nodejs.org/
    echo Then double-click this file again.
    echo.
    pause
    exit /b 1
)

REM 2. If PH ID Studio is already running on port 4173, just open the browser
node -e "fetch('http://localhost:4173/',{signal:AbortSignal.timeout(500)}).then(r=>r.text()).then(t=>process.exit(t.includes('PH ID Studio')?0:1)).catch(()=>process.exit(1))" >nul 2>&1
if not errorlevel 1 (
    echo PH ID Studio is already running! Opening browser...
    start "" "http://localhost:4173/"
    timeout /t 2 /nobreak >nul
    exit /b 0
)

REM 3. Check GitHub for updates automatically (skips instantly if offline or not a Git clone)
if exist "scripts\auto-update.mjs" (
    node "scripts\auto-update.mjs"
    echo.
)

REM 4. Install dependencies automatically if node_modules was not copied
if not exist "node_modules\" (
    echo [Setup 1/3] node_modules not found. Running npm install...
    echo ^(Requires internet the first time after cloning.^)
    echo.
    call npm.cmd install
    if errorlevel 1 (
        echo.
        echo [ERROR] npm install failed. Check your internet connection or copy node_modules from your main PC.
        pause
        exit /b 1
    )
)

REM 5. Download offline AI models automatically if public/models is missing (e.g. fresh GitHub clone)
if not exist "public\models\mediapipe\face_landmarker.task" (
    echo [Setup 2/3] Offline AI models not found. Bundling models into public\models\...
    echo ^(One-time download of ~773 MB for 100%% offline AI operation.^)
    echo.
    call npm.cmd run bundle-models
    if errorlevel 1 (
        echo.
        echo [ERROR] Failed to bundle offline models. Check your internet connection or copy public\models\ from your main PC.
        pause
        exit /b 1
    )
)

REM 6. Build production bundle automatically if dist/index.html is missing
if not exist "dist\index.html" (
    echo [Setup 3/3] Production build not found. Building dist/...
    echo.
    call npm.cmd run build
    if errorlevel 1 (
        echo.
        echo [ERROR] Production build failed.
        pause
        exit /b 1
    )
)

echo Starting PH ID Studio at http://localhost:4173/ ...
echo.
echo   Keep this window open ^(you can minimize it^) while using the app.
echo   Close this window or press Ctrl+C to stop the server.
echo.

call npm.cmd run preview -- --port 4173 --open
if errorlevel 1 (
    echo.
    echo [ERROR] Server stopped unexpectedly.
    pause
    exit /b 1
)

endlocal

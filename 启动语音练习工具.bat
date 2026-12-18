@echo off
chcp 65001 >nul
title EchoScene 听景 · 英语语音练习本地服务
cd /d "%~dp0app"

echo =======================================================
echo   EchoScene 听景 · 英语盲听语音打卡练习室
echo   本地访问地址：http://127.0.0.1:8765
echo   提示：保持此窗口开启以正常使用浏览器麦克风语音识别
echo =======================================================
echo.

where python >nul 2>&1
if %errorlevel%==0 (
    start "" cmd /c "timeout /t 1 /nobreak >nul & start """" http://127.0.0.1:8765"
    python -m http.server 8765 --bind 127.0.0.1
    pause
    goto :eof
)

where py >nul 2>&1
if %errorlevel%==0 (
    start "" cmd /c "timeout /t 1 /nobreak >nul & start """" http://127.0.0.1:8765"
    py -m http.server 8765 --bind 127.0.0.1
    pause
    goto :eof
)

where npx >nul 2>&1
if %errorlevel%==0 (
    start "" cmd /c "timeout /t 2 /nobreak >nul & start """" http://127.0.0.1:8765"
    npx --yes serve -l 8765 .
    pause
    goto :eof
)

echo 未检测到 Python 或 Node.js，将直接打开 index.html（盲听自检与朗读可正常使用）。
start "" "%~dp0app\index.html"
pause

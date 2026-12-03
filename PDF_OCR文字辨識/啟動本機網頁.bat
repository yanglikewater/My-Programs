@echo off
chcp 65001 >nul
cd /d "%~dp0"
set PORT=8765
echo ============================================
echo   DocSight OCR - 本機網頁伺服器啟動中...
echo   網址：http://localhost:%PORT%
echo   關閉此視窗即可停止伺服器
echo ============================================
start "" "http://localhost:%PORT%"
python -m http.server %PORT% --bind 127.0.0.1
pause

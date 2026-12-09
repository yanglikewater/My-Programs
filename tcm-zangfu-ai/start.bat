@echo off
REM 一鍵啟動（Windows）：建立 venv、安裝依賴、啟動伺服器
cd /d %~dp0
if not exist .env (
  echo 尚未設定 .env：請先 copy .env.example .env 並填入 NVIDIA_API_KEY
  pause
  exit /b 1
)
if not exist .venv (
  python -m venv .venv
)
.venv\Scripts\pip install -q -r requirements.txt
echo 啟動中：http://127.0.0.1:8000 （Ctrl+C 停止）
.venv\Scripts\python app.py
pause

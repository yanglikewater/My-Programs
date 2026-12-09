#!/usr/bin/env bash
# 一鍵啟動（macOS / Linux）：建立 venv、安裝依賴、啟動伺服器
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -f .env ]; then
  echo "尚未設定 .env：請先 cp .env.example .env 並填入 NVIDIA_API_KEY"
  exit 1
fi
if [ ! -d .venv ]; then
  python3 -m venv .venv
fi
.venv/bin/pip install -q -r requirements.txt
echo "啟動中：http://127.0.0.1:8000 （Ctrl+C 停止）"
exec .venv/bin/python app.py

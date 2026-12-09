# AI 輔助中醫臟腑辨證系統

FastAPI 後端 + 單頁 HTML/TailwindCSS 前端，串接 NVIDIA NIM OpenAI 相容 API
（`https://integrate.api.nvidia.com/v1`），依《中醫診斷學》臟腑辨證標準輸出結構化分析。

> **本系統為中醫學習與輔助決策工具，分析結果僅供參考，不可替代執業中醫師之面診與處方。**

## 本地一鍵啟動

1. 到 https://build.nvidia.com 登入，開啟任一模型頁點 **Generate API Key**
（勾選 Public API Endpoints），複製 `nvapi-...` key。
2. 複製環境檔並填入 key：
- macOS / Linux：`cp.env.example.env`
- Windows：`copy.env.example.env`
3. 啟動：
- macOS / Linux：`./start.sh`
- Windows：雙擊 `start.bat`
4. 瀏覽器開 http://127.0.0.1:8000

啟動腳本會自動建立 `.venv` 並安裝 `requirements.txt` 依賴，之後每次啟動直接運行。

## 功能

- **四診合參表單**：主訴、現病史、年齡性別、補充說明，及依十問歌設計的快速勾選區
（寒熱、汗出、頭身胸腹、飲食口味、二便、睡眠情志、舌象、脈象）。
- **AI 辨證推論**：嚴謹 System Prompt 要求資深中醫內科專家角色，強制輸出
（含信心度）、、、
、五段結構；資料不足標示待補問，
紅旗症狀提醒立即就醫，不給個人化劑量。
- **模型可選**：Nemotron 3.5 Lightning 30B（快，預設）或 Nemotron 3 Ultra 550B
（強，但免費 endpoint 尖峰常排隊數分鐘甚至斷線）。
- **安全警語**：頁面頂部與結果區頂部固定紅色警語。

## API

- `GET /` 前端頁面
- `GET /api/health` 健康檢查（回報 key 是否已設定）
- `POST /api/analyze` 辨證分析，JSON 欄位：`chief_complaint`、`history`、
`age_sex`、`symptoms`（群組→症狀陣列）、`tongue`、`pulse`、`extra_notes`、`model`

## 線上部署（供線上測試）

GitHub Pages 只能放靜態頁面，跑不了 FastAPI 後端，也不能把 API Key 放在前端。
線上測試請把後端部署到支援 Python 的平台，key 只放在平台的環境變數：

- **Render**：New Web Service → 連結本 repo → Root Directory 填 `tcm-zangfu-ai`，
  或直接用 repo 內的 `render.yaml` Blueprint；環境變數加 `NVIDIA_API_KEY`。
- **Docker 平台**（Railway、Fly.io、Hugging Face Spaces 等）：用附的 `Dockerfile`，
  同樣設定 `NVIDIA_API_KEY` 環境變數，平台會注入 `PORT`。

部署完成後開啟平台給的網址即可線上測試。公開部署等於任何人都能用你的
NVIDIA 免費額度，建議只在測試期間開啟，或加平台的存取控制。

## 注意

- NVIDIA 免費 endpoint 為開發者試用額度，有速率限制，尖峰可能排隊或逾時；
不適合當長期生產基礎設施。
- 請勿輸入可識別個人身分的病患資料；trial 用途的請求可能被記錄用於改善服務。
- `.env` 已列入 `.gitignore`，切勿把 API Key commit 或分享。

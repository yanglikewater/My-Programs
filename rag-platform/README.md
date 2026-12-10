# 中醫知識庫 RAG 平台（內部試用版）

以 Google Drive「中醫知識庫」五科辨證 JSON（婦科、男科、兒科、精神科、癌症腫瘤科）
建立的 RAG 查詢平台：使用者輸入通關密碼後提問，系統從知識庫檢索最相關段落，
交給 NVIDIA Nemotron 模型依原文回答並附引用出處。

## 內容
- `app.py` FastAPI 後端（通關密碼、速率限制、向量檢索、NVIDIA 呼叫）
- `index.html` 單頁前端
- `rag.db` 向量索引（1,043 段：396 證型＋345 症狀＋302 複合詞，含原文，請勿公開上傳）
- `build_index.py` 重建索引腳本（讀 `data_src/*.json`）
- `data_src/` 五科 JSON 原始檔（自 Drive 下載）
- `Dockerfile` / `render.yaml` 雲端部署設定

## 本地啟動
1. `cp .env.example .env`，填入 `NVIDIA_API_KEY` 與自訂 `ACCESS_CODE`
2. `./start.sh`，開 http://127.0.0.1:8000

## 部署到 Render（遠端存取）
1. 將本資料夾推到 GitHub（注意：`rag.db` 含知識庫原文，建議用私人 repo）
2. Render 建立 Web Service，Root Directory 設 `rag-platform`
3. 環境變數填 `NVIDIA_API_KEY` 與 `ACCESS_CODE`（不要寫進程式碼）
4. 部署完成後把網址與通關密碼給內部使用者

## 更新知識庫
Drive 有新版 JSON 時，覆蓋 `data_src/` 對應檔案後執行：
`NVIDIA_API_KEY=... python3 build_index.py`，再重新部署。

## 注意
- NVIDIA 免費 endpoint 尖峰會排隊，回答可能需要一分鐘；正式對外服務建議換付費 API。
- 回答僅供專業人員參考，不取代中醫師臨床判斷。

# PromptLens · AI 繪圖逆向工程（Image-to-Prompt 反推提示詞）

純前端網頁應用程式，無需安裝後端或編譯環境，直接以瀏覽器開啟 `index.html` 即可使用。

## 核心功能

1. **五大核心面向結構化拆解**
   - **藝術風格與媒材 (Style & Medium)**：媒介類型、流派與時代、藝術家/工作室參考
   - **核心主體 (Subject)**：人物特徵、服裝與配件材質、動作與姿態、物體與生物狀態
   - **環境與背景 (Environment & Background)**：場景地點、天氣季節與背景細節、景深處理
   - **光影與色彩 (Lighting & Color)**：光源類型、光影效果、色彩基調
   - **構圖與鏡頭參數 (Composition & Camera)**：景別、拍攝視角、構圖法則、相機與鏡頭質感

2. **實戰權重套用公式與多平台輸出**
   - 預設依黃金權重公式由高到低組裝：`[風格與媒材] + [核心主體與動作] + [環境與背景] + [光影與色彩] + [構圖與鏡頭參數]`
   - 支援自由調整權重順序、各面向單獨開關與加權滑桿
   - 一鍵切換 **通用（Flux / Imagen / DALL·E）**、**Midjourney v6+（自動帶入 `--ar` / `--v` / `--s` / `--no`）**、**Stable Diffusion / ComfyUI（`(text:weight)` 語法）**
   - 五色視覺高亮對應英文 Prompt 與繁體中文語意拆解

3. **預設整合 Google Gemini 3.8 Flash（`models/gemini-3.8-flash`）與自動備援**
   - **最新 Gemini 3.8 Flash 引擎**：預設採用 `models/gemini-3.8-flash`，自動依據「精簡／均衡／極致」反推精細度對應最新 `thinkingConfig.thinkingLevel`（`LOW` / `MEDIUM` / `HIGH`），並移除舊版棄用的 `temperature` 參數；若遇到限流或滿載（429/503/404）會自動備援切換 `models/gemini-2.5-flash`
   - **安全免重複輸入**：API Key 僅儲存在瀏覽器本機 `localStorage`（絕不寫進公開 GitHub），並支援「上傳／貼上圖片後自動反推」、一鍵測試連線與「個人專屬免輸入書籤連結（`#gk=...`）」
   - **亦支援 OpenAI / 自訂相容端點**（GPT-4o、OpenRouter、Ollama、LM Studio）
   - **無 API Key 工作流**：
     - 瀏覽器本地 Canvas 即時提取 5 組主色票、明暗鍵值、色溫、飽和度、對比度與建議 `--ar`
     - 一鍵「複製外部 AI 反推指令」貼給 ChatGPT / Gemini / Claude，再透過「匯入外部 AI 結果」自動解析填入五大面向
     - 內建五大面向中英對照專業詞庫與 4 組經典範例

4. **局部元素微調替換與紀錄管理**
   - 鎖定其他四個面向、僅針對單一面向進行局部替換或 AI 智慧改寫
   - 支援 `Ctrl+V` 直接貼上剪貼簿截圖、本機歷史紀錄保存與 Markdown 筆記匯出

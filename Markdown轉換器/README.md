# MarkFlow — 萬用檔案與文字轉 Markdown 工具

純前端、免後端、重視隱私的網頁版 Markdown 轉換工具。所有檔案解析與格式轉換皆在瀏覽器本機完成，支援多種常見文件格式與即時預覽。

## 線上使用（GitHub Pages）

開啟 GitHub Pages 後，即可透過瀏覽器直接遠端使用：
`https://yanglikewater.github.io/My-Programs/Markdown%E8%BD%89%E6%8F%9B%E5%99%A8/`

## 主要功能

- **多格式檔案拖曳與批次上傳**：支援 `.docx`（Word）、`.pdf`、`.xlsx` / `.xls`（Excel）、`.html` / `.htm`、`.csv` / `.tsv`、`.json`、`.rtf`、`.txt` 及常見程式碼檔案。
- **多檔合併匯出**：可個別檢視每個檔案的轉換結果，或一鍵合併為單一 `.md` 檔案下載。
- **富文本貼上**：直接從 Word、Google Docs、Notion 或網頁複製貼上，保留標題、粗斜體、連結、清單、引言與表格。
- **純文字智慧排版**：自動辨識中英文章節標題、條列清單、網址與 Excel 貼上的表格。
- **即時預覽與雙欄對照**：內建免外部依賴的 Markdown 渲染引擎，支援深色／淺色雙主題切換。
- **自訂轉換設定**：支援調整清單符號、JSON 轉換模式（表格／大綱／程式碼）、程式碼圍欄、自動加上檔名標題與 YAML Front Matter。

## 本機執行

直接雙擊開啟 `index.html`，或在資料夾內執行：

```bash
python -m http.server 8080
```

接著在瀏覽器開啟 `http://localhost:8080` 即可使用。

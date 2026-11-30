/**
 * MarkFlow Interactive UI Controller
 */
(function () {
  'use strict';

  const C = window.MarkFlowConverters;
  if (!C) {
    console.error('MarkFlowConverters not loaded.');
    return;
  }

  /* ========================================================================
   * State
   * ======================================================================== */
  const state = {
    inputMode: 'file', // 'file' | 'richtext' | 'text' | 'html'
    outputView: 'markdown', // 'markdown' | 'preview' | 'split'
    rawFormat: 'auto', // 'auto' | 'html' | 'csv' | 'json'
    files: [], // Array of { id, file, name, ext, size, status, markdown, error }
    activeFileId: null,
    mergedMode: false,
    outputFilename: 'converted.md'
  };

  /* ========================================================================
   * DOM Elements
   * ======================================================================== */
  const els = {
    html: document.documentElement,
    btnThemeToggle: document.getElementById('btnThemeToggle'),
    btnOptionsToggle: document.getElementById('btnOptionsToggle'),
    optionsDrawer: document.getElementById('optionsDrawer'),
    btnSampleToggle: document.getElementById('btnSampleToggle'),
    sampleMenu: document.getElementById('sampleMenu'),

    // Options
    optBullet: document.getElementById('optBullet'),
    optJsonMode: document.getElementById('optJsonMode'),
    optCodeFence: document.getElementById('optCodeFence'),
    optSmartText: document.getElementById('optSmartText'),
    optAutoLink: document.getElementById('optAutoLink'),
    optAddFilename: document.getElementById('optAddFilename'),
    optFrontMatter: document.getElementById('optFrontMatter'),
    optKeepImages: document.getElementById('optKeepImages'),

    // Input Tabs & Views
    inputTabs: document.querySelectorAll('[data-input-mode]'),
    modeFile: document.getElementById('modeFile'),
    modeRichtext: document.getElementById('modeRichtext'),
    modeText: document.getElementById('modeText'),
    modeHtml: document.getElementById('modeHtml'),
    btnClearInput: document.getElementById('btnClearInput'),

    // File Upload Elements
    dropZone: document.getElementById('dropZone'),
    fileInput: document.getElementById('fileInput'),
    fileQueueContainer: document.getElementById('fileQueueContainer'),
    fileQueueCount: document.getElementById('fileQueueCount'),
    fileQueueList: document.getElementById('fileQueueList'),
    btnAddMoreFiles: document.getElementById('btnAddMoreFiles'),
    btnMergeAll: document.getElementById('btnMergeAll'),
    fileMetaBar: document.getElementById('fileMetaBar'),
    fileMetaInfo: document.getElementById('fileMetaInfo'),

    // Text / Rich / Raw Inputs
    richTextEditor: document.getElementById('richTextEditor'),
    plainTextInput: document.getElementById('plainTextInput'),
    rawDataInput: document.getElementById('rawDataInput'),
    rawFormatBtns: document.querySelectorAll('[data-raw-format]'),
    detectedFormatBadge: document.getElementById('detectedFormatBadge'),

    // Output Elements
    outputTabs: document.querySelectorAll('[data-output-view]'),
    outputBody: document.getElementById('outputBody'),
    markdownOutput: document.getElementById('markdownOutput'),
    markdownPreview: document.getElementById('markdownPreview'),
    btnCopyMd: document.getElementById('btnCopyMd'),
    btnDownloadMd: document.getElementById('btnDownloadMd'),

    // Status & Stats
    inputStatus: document.getElementById('inputStatus'),
    libReadyBadge: document.getElementById('libReadyBadge'),
    statLines: document.getElementById('statLines'),
    statWords: document.getElementById('statWords'),
    statChars: document.getElementById('statChars'),
    outputFilename: document.getElementById('outputFilename'),
    toastContainer: document.getElementById('toastContainer')
  };

  /* ========================================================================
   * Helpers
   * ======================================================================== */

  function getOptions() {
    return {
      bullet: els.optBullet.value,
      jsonMode: els.optJsonMode.value,
      codeFence: els.optCodeFence.value,
      smartText: els.optSmartText.checked,
      autoLink: els.optAutoLink.checked,
      addFilename: els.optAddFilename.checked,
      frontMatter: els.optFrontMatter.checked,
      keepImages: els.optKeepImages.checked
    };
  }

  function showToast(message, isError) {
    const toast = document.createElement('div');
    toast.className = 'toast' + (isError ? ' toast-error' : '');
    toast.textContent = message;
    els.toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 0.25s ease';
      setTimeout(() => toast.remove(), 260);
    }, 2400);
  }

  function formatBytes(bytes) {
    if (!bytes) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    const val = bytes / Math.pow(1024, i);
    return `${val < 10 && i > 0 ? val.toFixed(1) : Math.round(val)} ${units[i]}`;
  }

  function setOutput(markdown, filename) {
    els.markdownOutput.value = markdown || '';
    if (filename) {
      state.outputFilename = filename;
      els.outputFilename.textContent = filename;
    }
    updatePreviewAndStats();
  }

  function updatePreviewAndStats() {
    const md = els.markdownOutput.value || '';

    // Stats
    const lines = md ? md.split('\n').length : 0;
    const chars = md.length;
    // Count CJK characters + English words
    const cjkCount = (md.match(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g) || []).length;
    const latinWords = (md.replace(/[\u4e00-\u9fff\u3400-\u4dbf\uf900-\ufaff]/g, ' ').match(/[A-Za-z0-9_'-]+/g) || []).length;
    const words = cjkCount + latinWords;

    els.statLines.textContent = `${lines} 行`;
    els.statWords.textContent = `${words} 字`;
    els.statChars.textContent = `${chars} 字元`;

    // Render Preview
    if (!md.trim()) {
      els.markdownPreview.innerHTML =
        '<div class="empty-preview"><p>尚未有內容</p><span>在左側上傳檔案或貼上文字，即可即時預覽渲染結果</span></div>';
    } else {
      els.markdownPreview.innerHTML = C.renderMarkdownToHtml(md);
    }
  }

  function setStatus(text) {
    els.inputStatus.textContent = text;
  }

  function checkExternalLibs() {
    const ready = [];
    if (typeof mammoth !== 'undefined') ready.push('DOCX');
    if (typeof pdfjsLib !== 'undefined') ready.push('PDF');
    if (typeof XLSX !== 'undefined') ready.push('Excel');

    if (ready.length === 3) {
      els.libReadyBadge.textContent = '完整引擎就緒 (DOCX · PDF · Excel)';
    } else if (ready.length > 0) {
      els.libReadyBadge.textContent = `引擎就緒 (${ready.join(' · ')})`;
    } else {
      els.libReadyBadge.textContent = '離線引擎就緒 (HTML · CSV · JSON · 文字)';
    }
  }

  /* ========================================================================
   * Theme Handling
   * ======================================================================== */

  function initTheme() {
    const saved = localStorage.getItem('markflow-theme');
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const theme = saved || (prefersDark ? 'dark' : 'light');
    els.html.setAttribute('data-theme', theme);
  }

  function toggleTheme() {
    const current = els.html.getAttribute('data-theme');
    const next = current === 'dark' ? 'light' : 'dark';
    els.html.setAttribute('data-theme', next);
    localStorage.setItem('markflow-theme', next);
  }

  /* ========================================================================
   * Mode & View Switching
   * ======================================================================== */

  function switchInputMode(mode) {
    state.inputMode = mode;
    els.inputTabs.forEach(btn => {
      const isActive = btn.dataset.inputMode === mode;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
    });

    els.modeFile.classList.toggle('active', mode === 'file');
    els.modeRichtext.classList.toggle('active', mode === 'richtext');
    els.modeText.classList.toggle('active', mode === 'text');
    els.modeHtml.classList.toggle('active', mode === 'html');

    reconvertActiveMode();
  }

  function switchOutputView(view) {
    state.outputView = view;
    els.outputTabs.forEach(btn => {
      const isActive = btn.dataset.outputView === view;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
    });

    els.outputBody.classList.remove('view-markdown', 'view-preview', 'view-split');
    els.outputBody.classList.add(`view-${view}`);
  }

  /* ========================================================================
   * Conversion Runners
   * ======================================================================== */

  function convertRichText() {
    const html = els.richTextEditor.innerHTML;
    const plain = els.richTextEditor.textContent || '';
    if (!plain.trim() && !/<img\b/i.test(html)) {
      setOutput('', 'richtext.md');
      setStatus('富文本模式 · 等待貼上內容');
      return;
    }
    const opts = getOptions();
    let md = C.htmlToMarkdown(html, opts);
    if (opts.frontMatter) {
      md = C.applyDocumentWrappers(md, '', Object.assign({}, opts, { addFilename: false }));
    }
    setOutput(md, 'richtext.md');
    setStatus('已將富文本轉換為 Markdown');
  }

  function convertPlainText() {
    const text = els.plainTextInput.value;
    if (!text.trim()) {
      setOutput('', 'document.md');
      setStatus('純文字模式 · 等待輸入');
      return;
    }
    const opts = getOptions();
    let md = C.plainTextToMarkdown(text, opts);
    if (opts.frontMatter) {
      md = C.applyDocumentWrappers(md, '', Object.assign({}, opts, { addFilename: false }));
    }
    setOutput(md, 'document.md');
    setStatus(opts.smartText ? '已完成純文字智慧排版轉換' : '已轉換純文字');
  }

  function convertRawData() {
    const text = els.rawDataInput.value;
    if (!text.trim()) {
      els.detectedFormatBadge.textContent = '待輸入';
      setOutput('', 'converted.md');
      setStatus('原始資料模式 · 等待貼上');
      return;
    }

    const opts = getOptions();
    const format = state.rawFormat === 'auto' ? C.detectRawFormat(text) : state.rawFormat;

    const formatLabels = {
      html: 'HTML',
      csv: 'CSV / TSV',
      json: 'JSON',
      text: '純文字'
    };
    els.detectedFormatBadge.textContent =
      (state.rawFormat === 'auto' ? '自動偵測：' : '指定格式：') + (formatLabels[format] || '純文字');

    try {
      let md = '';
      if (format === 'html') {
        md = C.htmlToMarkdown(text, opts);
      } else if (format === 'csv') {
        md = C.csvToMarkdown(text, 'auto');
      } else if (format === 'json') {
        md = C.jsonToMarkdown(text, opts);
      } else {
        md = C.plainTextToMarkdown(text, opts);
      }
      if (opts.frontMatter) {
        md = C.applyDocumentWrappers(md, '', Object.assign({}, opts, { addFilename: false }));
      }
      setOutput(md, `${format === 'text' ? 'document' : format}-converted.md`);
      setStatus(`已成功轉換 ${formatLabels[format] || '文字'} 資料`);
    } catch (err) {
      setStatus(`轉換失敗：${err.message}`);
      showToast(`轉換失敗：${err.message}`, true);
    }
  }

  /* ========================================================================
   * File Upload & Batch Queue Handling
   * ======================================================================== */

  async function processFiles(fileList) {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;

    const opts = getOptions();
    state.mergedMode = false;

    for (const file of incoming) {
      const extMatch = file.name.match(/\.([^.]+)$/);
      const ext = extMatch ? extMatch[1].toLowerCase() : 'txt';
      const entry = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        name: file.name,
        ext,
        size: file.size,
        status: 'converting',
        markdown: '',
        error: ''
      };
      state.files.push(entry);
      state.activeFileId = entry.id;
    }

    renderFileQueue();

    // Convert newly added entries
    const pending = state.files.filter(f => f.status === 'converting');
    setStatus(`正在轉換 ${pending.length} 個檔案...`);

    for (const entry of pending) {
      try {
        entry.markdown = await C.convertFile(entry.file, opts);
        entry.status = 'done';
        entry.error = '';
      } catch (err) {
        entry.status = 'error';
        entry.error = err.message || '不支援的格式或解析失敗';
        entry.markdown = '';
      }
      renderFileQueue();
    }

    displayActiveFile();

    const successCount = pending.filter(p => p.status === 'done').length;
    const errorCount = pending.length - successCount;
    if (errorCount > 0) {
      showToast(`轉換完成：${successCount} 成功，${errorCount} 失敗`, true);
    } else {
      showToast(`已成功轉換 ${successCount} 個檔案`);
    }
  }

  async function reconvertAllFiles() {
    if (!state.files.length) return;
    const opts = getOptions();
    setStatus('正在套用新設定重新轉換...');
    for (const entry of state.files) {
      try {
        entry.markdown = await C.convertFile(entry.file, opts);
        entry.status = 'done';
        entry.error = '';
      } catch (err) {
        entry.status = 'error';
        entry.error = err.message || '轉換失敗';
      }
    }
    renderFileQueue();
    displayActiveFile();
  }

  function renderFileQueue() {
    const hasFiles = state.files.length > 0;
    els.dropZone.classList.toggle('compact', hasFiles);
    els.fileQueueContainer.classList.toggle('hidden', !hasFiles);
    els.btnMergeAll.classList.toggle('active-toggle', state.mergedMode);
    els.btnMergeAll.disabled = state.files.length < 2;

    els.fileQueueCount.textContent = `已載入 ${state.files.length} 個檔案`;
    els.fileQueueList.innerHTML = '';

    for (const entry of state.files) {
      const li = document.createElement('li');
      li.className = 'file-item' + (!state.mergedMode && entry.id === state.activeFileId ? ' active' : '');
      li.dataset.fileId = entry.id;

      const statusText =
        entry.status === 'converting'
          ? '轉換中...'
          : entry.status === 'error'
            ? entry.error
            : `${formatBytes(entry.size)} · 轉換完成`;

      li.innerHTML = `
        <div class="file-item-main">
          <span class="file-ext-pill">${entry.ext}</span>
          <div class="file-info">
            <span class="file-name"></span>
            <span class="file-sub${entry.status === 'error' ? ' error' : ''}"></span>
          </div>
        </div>
        <button type="button" class="file-remove-btn" title="移除檔案" aria-label="移除檔案">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      `;

      li.querySelector('.file-name').textContent = entry.name;
      li.querySelector('.file-sub').textContent = statusText;

      li.addEventListener('click', (e) => {
        if (e.target.closest('.file-remove-btn')) return;
        state.mergedMode = false;
        state.activeFileId = entry.id;
        renderFileQueue();
        displayActiveFile();
      });

      li.querySelector('.file-remove-btn').addEventListener('click', () => {
        removeFile(entry.id);
      });

      els.fileQueueList.appendChild(li);
    }
  }

  function removeFile(id) {
    state.files = state.files.filter(f => f.id !== id);
    if (state.activeFileId === id) {
      state.activeFileId = state.files.length ? state.files[0].id : null;
    }
    if (state.files.length < 2) {
      state.mergedMode = false;
    }
    renderFileQueue();
    displayActiveFile();
  }

  function displayActiveFile() {
    if (!state.files.length) {
      els.fileMetaBar.classList.add('hidden');
      setOutput('', 'converted.md');
      setStatus('就緒 · 等待上傳檔案');
      return;
    }

    if (state.mergedMode) {
      const doneFiles = state.files.filter(f => f.status === 'done');
      const combined = doneFiles.map(f => f.markdown).join('\n\n---\n\n');
      setOutput(combined, 'merged-documents.md');
      els.fileMetaBar.classList.remove('hidden');
      els.fileMetaInfo.textContent = `合併檢視中：共 ${doneFiles.length} 個檔案`;
      setStatus(`已合併 ${doneFiles.length} 個檔案的 Markdown 結果`);
      return;
    }

    const active = state.files.find(f => f.id === state.activeFileId) || state.files[0];
    state.activeFileId = active.id;

    const mdName = active.name.replace(/\.[^.]+$/, '') + '.md';
    els.fileMetaBar.classList.remove('hidden');

    if (active.status === 'error') {
      els.fileMetaInfo.textContent = `${active.name} — 轉換錯誤`;
      setOutput(`> ⚠️ **${active.name}** 轉換失敗：${active.error}`, mdName);
      setStatus(`轉換失敗：${active.error}`);
    } else if (active.status === 'converting') {
      els.fileMetaInfo.textContent = `${active.name} — 轉換中...`;
      setStatus(`正在處理 ${active.name}...`);
    } else {
      els.fileMetaInfo.textContent = `目前檢視：${active.name} (${formatBytes(active.size)})`;
      setOutput(active.markdown, mdName);
      setStatus(`已轉換 ${active.name}`);
    }
  }

  function reconvertActiveMode() {
    if (state.inputMode === 'file') {
      if (state.files.length) {
        reconvertAllFiles();
      } else {
        setStatus('就緒 · 等待上傳檔案');
      }
    } else if (state.inputMode === 'richtext') {
      convertRichText();
    } else if (state.inputMode === 'text') {
      convertPlainText();
    } else if (state.inputMode === 'html') {
      convertRawData();
    }
  }

  /* ========================================================================
   * Export & Clipboard
   * ======================================================================== */

  async function copyMarkdown() {
    const md = els.markdownOutput.value;
    if (!md.trim()) {
      showToast('目前沒有可複製的 Markdown 內容', true);
      return;
    }
    try {
      await navigator.clipboard.writeText(md);
      showToast('已複製 Markdown 到剪貼簿');
    } catch (_) {
      // Fallback for file:// or older browsers
      els.markdownOutput.select();
      document.execCommand('copy');
      showToast('已複製 Markdown 到剪貼簿');
    }
  }

  function downloadMarkdown() {
    const md = els.markdownOutput.value;
    if (!md.trim()) {
      showToast('目前沒有可下載的 Markdown 內容', true);
      return;
    }
    const filename = state.outputFilename || 'converted.md';
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename.endsWith('.md') ? filename : `${filename}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(`已下載 ${a.download}`);
  }

  /* ========================================================================
   * Sample Data Loader
   * ======================================================================== */

  const SAMPLES = {
    text: `專案啟動會議紀錄

第一章 專案目標
本次專案旨在打造一個純前端的萬用 Markdown 轉換工具，讓團隊成員能快速整理文件。
參考規格書：https://commonmark.org/help/

一、核心功能需求
• 支援拖曳多個檔案進行批次轉換
• 支援 Word (.docx)、Excel (.xlsx)、PDF 與 CSV
• 即時預覽渲染結果並可一鍵下載 .md 檔案

二、執行步驟
1、完成核心解析器與表格轉換引擎
2、實作深色與淺色雙主題介面
3、進行跨格式整合測試與優化`,

    richtext: `<h1>產品週報 — 2026 Q4</h1>
<p>本週團隊完成了 <strong>Markdown 轉換核心</strong> 與 <em>即時渲染預覽</em> 模組，整體進度超前預期。</p>
<h2>重點進度</h2>
<ul>
  <li>完成 <code>HTML → Markdown</code> 巢狀清單與表格轉換</li>
  <li>新增 <a href="https://github.com">GitHub 風格</a> 預覽樣式</li>
  <li><del>舊版手動排版流程</del> 已正式汰除</li>
</ul>
<blockquote>好工具應該安靜地把繁瑣的格式轉換做好，讓人專注在內容本身。</blockquote>
<h2>模組狀態總覽</h2>
<table>
  <thead><tr><th>模組名稱</th><th>負責人</th><th>狀態</th></tr></thead>
  <tbody>
    <tr><td>檔案解析器</td><td>Alice</td><td>已完成</td></tr>
    <tr><td>即時預覽</td><td>Bob</td><td>已完成</td></tr>
    <tr><td>批次匯出</td><td>Carol</td><td>測試中</td></tr>
  </tbody>
</table>`,

    html: `<article>
  <h1>快速開始指南</h1>
  <p>安裝完成後，只要執行以下指令即可啟動專案：</p>
  <pre><code class="language-bash">npm install
npm run dev</code></pre>
  <h2>支援的功能清單</h2>
  <ul>
    <li><input type="checkbox" checked /> 自動保留程式碼語言標籤</li>
    <li><input type="checkbox" checked /> 支援 <strong>粗體</strong>、<em>斜體</em> 與 <code>行內程式碼</code></li>
    <li><input type="checkbox" /> 自訂匯出範本</li>
  </ul>
</article>`,

    csv: `產品編號,品名,分類,單價 (NT$),庫存狀態
P-101,無線機械鍵盤,周邊配件,3280,現貨供應
P-102,人體工學垂直滑鼠,周邊配件,1650,現貨供應
P-103,"27 吋 4K 螢幕, 霧面護眼",顯示器,12900,少量庫存
P-104,USB-C 多功能擴充座,連接線材,1490,補貨中`,

    json: `{
  "project": "MarkFlow",
  "version": "1.0.0",
  "offlineReady": true,
  "supportedFormats": ["docx", "pdf", "xlsx", "html", "csv", "json", "rtf", "txt"],
  "team": [
    { "name": "王小明", "role": "前端架構", "status": "Active" },
    { "name": "林佳穎", "role": "解析引擎", "status": "Active" },
    { "name": "陳宇軒", "role": "介面設計", "status": "Active" }
  ]
}`
  };

  function loadSample(type) {
    els.sampleMenu.classList.add('hidden');
    if (type === 'text') {
      switchInputMode('text');
      els.plainTextInput.value = SAMPLES.text;
      convertPlainText();
    } else if (type === 'richtext') {
      switchInputMode('richtext');
      els.richTextEditor.innerHTML = SAMPLES.richtext;
      convertRichText();
    } else if (type === 'html' || type === 'csv' || type === 'json') {
      switchInputMode('html');
      state.rawFormat = 'auto';
      updateRawFormatButtons();
      els.rawDataInput.value = SAMPLES[type];
      convertRawData();
    }
    showToast('已載入範例資料');
  }

  function updateRawFormatButtons() {
    els.rawFormatBtns.forEach(btn => {
      btn.classList.toggle('active', btn.dataset.rawFormat === state.rawFormat);
    });
  }

  function clearCurrentInput() {
    if (state.inputMode === 'file') {
      state.files = [];
      state.activeFileId = null;
      state.mergedMode = false;
      els.fileInput.value = '';
      renderFileQueue();
      displayActiveFile();
    } else if (state.inputMode === 'richtext') {
      els.richTextEditor.innerHTML = '';
      convertRichText();
    } else if (state.inputMode === 'text') {
      els.plainTextInput.value = '';
      convertPlainText();
    } else if (state.inputMode === 'html') {
      els.rawDataInput.value = '';
      convertRawData();
    }
    showToast('已清空內容');
  }

  /* ========================================================================
   * Event Listeners
   * ======================================================================== */

  function bindEvents() {
    // Theme toggle
    els.btnThemeToggle.addEventListener('click', toggleTheme);

    // Options drawer toggle
    els.btnOptionsToggle.addEventListener('click', () => {
      const isHidden = els.optionsDrawer.classList.toggle('hidden');
      els.btnOptionsToggle.setAttribute('aria-expanded', String(!isHidden));
      els.btnOptionsToggle.classList.toggle('active-toggle', !isHidden);
    });

    // Sample dropdown
    els.btnSampleToggle.addEventListener('click', (e) => {
      e.stopPropagation();
      els.sampleMenu.classList.toggle('hidden');
    });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('.sample-dropdown')) {
        els.sampleMenu.classList.add('hidden');
      }
    });

    els.sampleMenu.querySelectorAll('[data-sample]').forEach(btn => {
      btn.addEventListener('click', () => loadSample(btn.dataset.sample));
    });

    // Input mode tabs
    els.inputTabs.forEach(btn => {
      btn.addEventListener('click', () => switchInputMode(btn.dataset.inputMode));
    });

    // Output view tabs
    els.outputTabs.forEach(btn => {
      btn.addEventListener('click', () => switchOutputView(btn.dataset.outputView));
    });

    // Clear input
    els.btnClearInput.addEventListener('click', clearCurrentInput);

    // Options change -> reconvert
    const optionInputs = [
      els.optBullet,
      els.optJsonMode,
      els.optCodeFence,
      els.optSmartText,
      els.optAutoLink,
      els.optAddFilename,
      els.optFrontMatter,
      els.optKeepImages
    ];
    optionInputs.forEach(el => el.addEventListener('change', reconvertActiveMode));

    // File Upload: click & keyboard
    els.dropZone.addEventListener('click', () => els.fileInput.click());
    els.dropZone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        els.fileInput.click();
      }
    });
    els.btnAddMoreFiles.addEventListener('click', () => els.fileInput.click());

    els.fileInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files.length) {
        processFiles(e.target.files);
        e.target.value = '';
      }
    });

    // Drag & Drop on DropZone + whole window convenience
    ['dragenter', 'dragover'].forEach(evtName => {
      els.dropZone.addEventListener(evtName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        els.dropZone.classList.add('dragover');
      });
    });
    ['dragleave', 'drop'].forEach(evtName => {
      els.dropZone.addEventListener(evtName, (e) => {
        e.preventDefault();
        e.stopPropagation();
        els.dropZone.classList.remove('dragover');
      });
    });
    els.dropZone.addEventListener('drop', (e) => {
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        processFiles(e.dataTransfer.files);
      }
    });

    // Allow dropping files anywhere on the window to switch to File mode and convert
    window.addEventListener('dragover', (e) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files')) {
        e.preventDefault();
      }
    });
    window.addEventListener('drop', (e) => {
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        e.preventDefault();
        if (state.inputMode !== 'file') {
          switchInputMode('file');
        }
        processFiles(e.dataTransfer.files);
      }
    });

    // Merge All button
    els.btnMergeAll.addEventListener('click', () => {
      if (state.files.length < 2) return;
      state.mergedMode = !state.mergedMode;
      renderFileQueue();
      displayActiveFile();
    });

    // Rich Text input & paste
    els.richTextEditor.addEventListener('input', convertRichText);
    els.richTextEditor.addEventListener('paste', () => {
      setTimeout(convertRichText, 20);
    });

    // Plain Text input
    els.plainTextInput.addEventListener('input', convertPlainText);

    // Raw HTML / CSV / JSON input & format selector
    els.rawDataInput.addEventListener('input', convertRawData);
    els.rawFormatBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        state.rawFormat = btn.dataset.rawFormat;
        updateRawFormatButtons();
        convertRawData();
      });
    });

    // Direct editing on Markdown output updates preview & stats live
    els.markdownOutput.addEventListener('input', updatePreviewAndStats);

    // Copy & Download
    els.btnCopyMd.addEventListener('click', copyMarkdown);
    els.btnDownloadMd.addEventListener('click', downloadMarkdown);

    // Ctrl+S / Cmd+S shortcut to download .md
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        downloadMarkdown();
      }
    });
  }

  /* ========================================================================
   * Init
   * ======================================================================== */

  initTheme();
  bindEvents();
  updatePreviewAndStats();
  window.addEventListener('load', checkExternalLibs);
  checkExternalLibs();
})();

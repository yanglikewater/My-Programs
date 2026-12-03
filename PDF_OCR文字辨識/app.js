/* =========================================================
   DocSight OCR — Main Interactive Controller
   Auto-starts sequential page-by-page OCR on file upload
   ========================================================= */

(function () {
  'use strict';

  const STORAGE_KEY = 'docsight_ocr_prefs_v1';

  const { OcrEngine } = window.OcrEngineModule;
  const Exporters = window.ExportersModule;

  const engine = new OcrEngine();

  // Application State
  const state = {
    jobToken: 0,
    isRunning: false,
    isPaused: false,
    pauseResolver: null,
    fileName: '',
    baseName: 'ocr_result',
    pages: [], // { pageNumber, status, text, confidence, previewUrl, thumbUrl, rotation, error }
    activePageIndex: 0,
    userSelectedPage: false,
    viewMode: 'combined', // 'combined' | 'perpage'
    customCombinedText: null,
    timerInterval: null,
    startTimeMs: 0,
    prefs: {
      theme: 'light',
      lang: 'chi_tra+eng',
      scale: '2',
      enhanceImage: true,
      cleanCjkSpaces: true,
      includePageMarkers: true,
      docxPageBreak: true
    }
  };

  // DOM Elements
  const el = {
    html: document.documentElement,
    ocrLangSelect: document.getElementById('ocrLangSelect'),
    btnSettingsToggle: document.getElementById('btnSettingsToggle'),
    settingsDrawer: document.getElementById('settingsDrawer'),
    btnThemeToggle: document.getElementById('btnThemeToggle'),
    fileProtocolNotice: document.getElementById('fileProtocolNotice'),

    optScale: document.getElementById('optScale'),
    optEnhanceImage: document.getElementById('optEnhanceImage'),
    optCleanCjkSpaces: document.getElementById('optCleanCjkSpaces'),
    optPageMarkers: document.getElementById('optPageMarkers'),
    optDocxPageBreak: document.getElementById('optDocxPageBreak'),

    fileInput: document.getElementById('fileInput'),
    uploadHero: document.getElementById('uploadHero'),
    dropZone: document.getElementById('dropZone'),
    btnSelectFile: document.getElementById('btnSelectFile'),
    globalDragOverlay: document.getElementById('globalDragOverlay'),

    workspace: document.getElementById('workspace'),
    jobStatusDot: document.getElementById('jobStatusDot'),
    jobFileName: document.getElementById('jobFileName'),
    jobPageBadge: document.getElementById('jobPageBadge'),
    jobTimer: document.getElementById('jobTimer'),
    jobStatusText: document.getElementById('jobStatusText'),
    overallProgressBar: document.getElementById('overallProgressBar'),
    overallProgressFill: document.getElementById('overallProgressFill'),

    btnPauseResume: document.getElementById('btnPauseResume'),
    btnStop: document.getElementById('btnStop'),
    btnReRunAll: document.getElementById('btnReRunAll'),
    btnUploadNew: document.getElementById('btnUploadNew'),

    pageCountSummary: document.getElementById('pageCountSummary'),
    btnRotateLeft: document.getElementById('btnRotateLeft'),
    btnRotateRight: document.getElementById('btnRotateRight'),
    btnReRunPage: document.getElementById('btnReRunPage'),
    pageThumbList: document.getElementById('pageThumbList'),
    activePageImage: document.getElementById('activePageImage'),
    pageViewerPlaceholder: document.getElementById('pageViewerPlaceholder'),
    activePageLabel: document.getElementById('activePageLabel'),
    activePageConfidence: document.getElementById('activePageConfidence'),

    tabCombined: document.getElementById('tabCombined'),
    tabPerPage: document.getElementById('tabPerPage'),
    btnSyncFromPages: document.getElementById('btnSyncFromPages'),
    btnCopyAll: document.getElementById('btnCopyAll'),

    btnExportTxt: document.getElementById('btnExportTxt'),
    btnExportDocx: document.getElementById('btnExportDocx'),
    btnExportMd: document.getElementById('btnExportMd'),

    combinedView: document.getElementById('combinedView'),
    combinedTextArea: document.getElementById('combinedTextArea'),
    perPageView: document.getElementById('perPageView'),

    statPages: document.getElementById('statPages'),
    statChars: document.getElementById('statChars'),
    statLines: document.getElementById('statLines'),
    statAvgConf: document.getElementById('statAvgConf'),
    exportBaseName: document.getElementById('exportBaseName'),

    toastContainer: document.getElementById('toastContainer')
  };

  /* =========================================================
     Preferences & Initialization
     ========================================================= */

  function loadPrefs() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        Object.assign(state.prefs, parsed);
      }
    } catch (_) {
      // Ignore storage errors
    }

    applyTheme(state.prefs.theme);
    el.ocrLangSelect.value = state.prefs.lang;
    el.optScale.value = String(state.prefs.scale);
    el.optEnhanceImage.checked = Boolean(state.prefs.enhanceImage);
    el.optCleanCjkSpaces.checked = Boolean(state.prefs.cleanCjkSpaces);
    el.optPageMarkers.checked = Boolean(state.prefs.includePageMarkers);
    el.optDocxPageBreak.checked = Boolean(state.prefs.docxPageBreak);
  }

  function savePrefs() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.prefs));
    } catch (_) {
      // Ignore storage errors
    }
  }

  function applyTheme(theme) {
    const t = theme === 'dark' ? 'dark' : 'light';
    state.prefs.theme = t;
    el.html.setAttribute('data-theme', t);
  }

  function showToast(message, type) {
    const toast = document.createElement('div');
    toast.className = `toast ${type || ''}`.trim();
    toast.textContent = message;
    el.toastContainer.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transition = 'opacity 200ms ease';
      setTimeout(() => toast.remove(), 220);
    }, 3200);
  }

  /* =========================================================
     Timer Helpers
     ========================================================= */

  function formatDuration(ms) {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const min = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const sec = String(totalSec % 60).padStart(2, '0');
    return `${min}:${sec}`;
  }

  function startTimer() {
    stopTimer();
    state.startTimeMs = Date.now();
    el.jobTimer.textContent = '00:00';
    state.timerInterval = setInterval(() => {
      el.jobTimer.textContent = formatDuration(Date.now() - state.startTimeMs);
    }, 500);
  }

  function stopTimer() {
    if (state.timerInterval) {
      clearInterval(state.timerInterval);
      state.timerInterval = null;
    }
  }

  /* =========================================================
     Progress & Status UI
     ========================================================= */

  function setJobProgress(percent, statusText, statusState) {
    const pct = Math.max(0, Math.min(100, Math.round(percent)));
    el.overallProgressFill.style.width = `${pct}%`;
    el.overallProgressBar.setAttribute('aria-valuenow', String(pct));
    el.overallProgressFill.classList.toggle('done', statusState === 'done');

    if (typeof statusText === 'string') {
      el.jobStatusText.textContent = statusText;
    }

    if (statusState) {
      el.jobStatusDot.className = `status-dot ${statusState}`;
    }
  }

  function updateControlButtons() {
    const hasPages = state.pages.length > 0;
    const hasAnyText =
      (typeof state.customCombinedText === 'string' && state.customCombinedText.trim().length > 0) ||
      state.pages.some((p) => p.status === 'done' || (p.text && p.text.trim().length > 0));

    el.btnPauseResume.disabled = !state.isRunning;
    el.btnStop.disabled = !state.isRunning;
    el.btnReRunAll.disabled = !hasPages || state.isRunning;
    el.btnReRunPage.disabled = !hasPages || state.isRunning;
    el.btnRotateLeft.disabled = !hasPages || state.isRunning;
    el.btnRotateRight.disabled = !hasPages || state.isRunning;

    el.btnExportTxt.disabled = !hasAnyText;
    el.btnExportDocx.disabled = !hasAnyText;
    el.btnExportMd.disabled = !hasAnyText;
    el.btnCopyAll.disabled = !hasAnyText;

    el.btnSyncFromPages.classList.toggle('hidden', state.customCombinedText === null);

    // Update Pause / Resume button label & icon
    if (state.isPaused) {
      el.btnPauseResume.innerHTML =
        '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 3 19 12 5 21 5 3"/></svg><span>繼續</span>';
    } else {
      el.btnPauseResume.innerHTML =
        '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg><span>暫停</span>';
    }
  }

  /* =========================================================
     Page Thumbnails, Image Preview & Text Synchronization
     ========================================================= */

  function getStatusLabel(status) {
    switch (status) {
      case 'processing':
        return '辨識中';
      case 'done':
        return '完成';
      case 'error':
        return '錯誤';
      default:
        return '等待中';
    }
  }

  function renderThumbnailList() {
    el.pageThumbList.innerHTML = '';
    const fragment = document.createDocumentFragment();

    state.pages.forEach((page, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `thumb-card${idx === state.activePageIndex ? ' active' : ''}`;
      btn.dataset.pageIndex = String(idx);

      const imgWrap = document.createElement('div');
      imgWrap.className = 'thumb-img-wrap';
      if (page.thumbUrl) {
        const img = document.createElement('img');
        img.src = page.thumbUrl;
        img.alt = `第 ${page.pageNumber} 頁縮圖`;
        imgWrap.appendChild(img);
      } else {
        const sk = document.createElement('span');
        sk.className = 'thumb-skeleton';
        sk.textContent = `P.${page.pageNumber}`;
        imgWrap.appendChild(sk);
      }

      const meta = document.createElement('div');
      meta.className = 'thumb-meta';

      const numSpan = document.createElement('span');
      numSpan.className = 'thumb-page-num';
      numSpan.textContent = `第 ${page.pageNumber} 頁`;

      const statusSpan = document.createElement('span');
      statusSpan.className = `thumb-status ${page.status}`;
      statusSpan.textContent = getStatusLabel(page.status);

      meta.appendChild(numSpan);
      meta.appendChild(statusSpan);
      btn.appendChild(imgWrap);
      btn.appendChild(meta);

      btn.addEventListener('click', () => {
        state.userSelectedPage = true;
        selectPage(idx, true);
      });

      fragment.appendChild(btn);
    });

    el.pageThumbList.appendChild(fragment);
  }

  function updateThumbnailCard(idx) {
    const page = state.pages[idx];
    if (!page) return;
    const card = el.pageThumbList.querySelector(`.thumb-card[data-page-index="${idx}"]`);
    if (!card) return;

    const imgWrap = card.querySelector('.thumb-img-wrap');
    if (page.thumbUrl) {
      let img = imgWrap.querySelector('img');
      if (!img) {
        imgWrap.innerHTML = '';
        img = document.createElement('img');
        img.alt = `第 ${page.pageNumber} 頁縮圖`;
        imgWrap.appendChild(img);
      }
      if (img.src !== page.thumbUrl) {
        img.src = page.thumbUrl;
      }
    }

    const statusSpan = card.querySelector('.thumb-status');
    if (statusSpan) {
      statusSpan.className = `thumb-status ${page.status}`;
      statusSpan.textContent = getStatusLabel(page.status);
    }
  }

  function renderPerPageCards() {
    el.perPageView.innerHTML = '';
    const fragment = document.createDocumentFragment();

    state.pages.forEach((page, idx) => {
      const card = document.createElement('article');
      card.className = `page-text-card${idx === state.activePageIndex ? ' active' : ''}`;
      card.dataset.pageIndex = String(idx);

      const header = document.createElement('div');
      header.className = 'page-text-card-header';
      header.addEventListener('click', () => {
        state.userSelectedPage = true;
        selectPage(idx, false);
      });

      const titleGroup = document.createElement('div');
      titleGroup.className = 'page-text-card-title';

      const titleText = document.createElement('span');
      titleText.textContent = `第 ${page.pageNumber} 頁`;

      const statusBadge = document.createElement('span');
      statusBadge.className = `thumb-status ${page.status}`;
      statusBadge.textContent = getStatusLabel(page.status);

      titleGroup.appendChild(titleText);
      titleGroup.appendChild(statusBadge);

      const actions = document.createElement('div');
      actions.className = 'page-text-card-actions';

      const confSpan = document.createElement('span');
      confSpan.className = 'muted-label';
      confSpan.textContent = page.status === 'done' ? `信心度 ${page.confidence}%` : '';

      const copyPageBtn = document.createElement('button');
      copyPageBtn.type = 'button';
      copyPageBtn.className = 'btn btn-ghost btn-sm';
      copyPageBtn.textContent = '複製本頁';
      copyPageBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        copyTextToClipboard(page.text || '', `已複製第 ${page.pageNumber} 頁文字`);
      });

      actions.appendChild(confSpan);
      actions.appendChild(copyPageBtn);
      header.appendChild(titleGroup);
      header.appendChild(actions);

      const ta = document.createElement('textarea');
      ta.className = 'page-card-textarea';
      ta.spellcheck = false;
      ta.placeholder =
        page.status === 'processing'
          ? `正在辨識第 ${page.pageNumber} 頁...`
          : `第 ${page.pageNumber} 頁等待辨識...`;
      ta.value = page.text || '';

      ta.addEventListener('focus', () => {
        state.userSelectedPage = true;
        selectPage(idx, false);
      });

      ta.addEventListener('input', () => {
        page.text = ta.value;
        state.customCombinedText = null;
        syncCombinedTextArea();
        updateStats();
        updateControlButtons();
      });

      card.appendChild(header);
      card.appendChild(ta);
      fragment.appendChild(card);
    });

    el.perPageView.appendChild(fragment);
  }

  function updatePerPageCard(idx) {
    const page = state.pages[idx];
    if (!page) return;
    const card = el.perPageView.querySelector(`.page-text-card[data-page-index="${idx}"]`);
    if (!card) return;

    const statusBadge = card.querySelector('.thumb-status');
    if (statusBadge) {
      statusBadge.className = `thumb-status ${page.status}`;
      statusBadge.textContent = getStatusLabel(page.status);
    }

    const confSpan = card.querySelector('.page-text-card-actions .muted-label');
    if (confSpan) {
      confSpan.textContent = page.status === 'done' ? `信心度 ${page.confidence}%` : '';
    }

    const ta = card.querySelector('.page-card-textarea');
    if (ta && document.activeElement !== ta) {
      ta.value = page.text || '';
      if (page.status === 'processing') {
        ta.placeholder = `正在辨識第 ${page.pageNumber} 頁...`;
      } else if (page.status === 'done' && !page.text) {
        ta.placeholder = '（此頁未偵測到文字，可手動輸入或嘗試旋轉/調整對比後重辨）';
      } else if (page.status === 'error') {
        ta.placeholder = `辨識失敗：${page.error || '未知錯誤'}`;
      }
    }
  }

  function selectPage(idx, scrollPerPageIntoView) {
    if (idx < 0 || idx >= state.pages.length) return;
    state.activePageIndex = idx;
    const page = state.pages[idx];

    // Highlight active thumbnail
    el.pageThumbList.querySelectorAll('.thumb-card').forEach((card) => {
      card.classList.toggle('active', Number(card.dataset.pageIndex) === idx);
    });
    const activeThumb = el.pageThumbList.querySelector(`.thumb-card[data-page-index="${idx}"]`);
    if (activeThumb) {
      activeThumb.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }

    // Highlight active per-page text card
    el.perPageView.querySelectorAll('.page-text-card').forEach((card) => {
      card.classList.toggle('active', Number(card.dataset.pageIndex) === idx);
    });
    if (scrollPerPageIntoView && state.viewMode === 'perpage') {
      const activeTextCard = el.perPageView.querySelector(`.page-text-card[data-page-index="${idx}"]`);
      if (activeTextCard) {
        activeTextCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }

    // Update main image preview
    el.pageCountSummary.textContent = `第 ${page.pageNumber} / ${state.pages.length} 頁`;
    el.activePageLabel.textContent =
      `第 ${page.pageNumber} 頁` + (page.rotation ? `（已旋轉 ${page.rotation}°）` : '');

    if (page.previewUrl) {
      el.activePageImage.src = page.previewUrl;
      el.activePageImage.classList.remove('hidden');
      el.pageViewerPlaceholder.classList.add('hidden');
    } else {
      el.activePageImage.classList.add('hidden');
      el.pageViewerPlaceholder.classList.remove('hidden');
      el.pageViewerPlaceholder.textContent =
        page.status === 'processing'
          ? `正在將第 ${page.pageNumber} 頁轉為高解析影像...`
          : `第 ${page.pageNumber} 頁尚未渲染`;
    }

    if (page.status === 'done') {
      el.activePageConfidence.textContent = `信心度 ${page.confidence}%`;
      el.activePageConfidence.className = 'confidence-pill';
      if (page.confidence < 60) el.activePageConfidence.classList.add('low');
      else if (page.confidence < 80) el.activePageConfidence.classList.add('medium');
    } else {
      el.activePageConfidence.classList.add('hidden');
    }
  }

  function syncCombinedTextArea() {
    if (state.customCombinedText !== null) {
      el.combinedTextArea.value = state.customCombinedText;
      return;
    }

    // Only include pages that have finished or have text, preserving strict page order
    const readyPages = state.pages.filter((p) => p.status === 'done' || (p.text && p.text.length > 0));
    if (readyPages.length === 0) {
      el.combinedTextArea.value = '';
      return;
    }

    el.combinedTextArea.value = Exporters.buildPlainText(readyPages, {
      includePageMarkers: state.prefs.includePageMarkers
    });
  }

  function updateStats() {
    const total = state.pages.length;
    const donePages = state.pages.filter((p) => p.status === 'done');
    const text = el.combinedTextArea.value || '';
    const charCount = text.replace(/\s+/g, '').length;
    const lineCount = text.trim() ? text.split('\n').length : 0;

    el.statPages.textContent = `完成 ${donePages.length} / ${total} 頁`;
    el.statChars.textContent = `${charCount.toLocaleString()} 字`;
    el.statLines.textContent = `${lineCount.toLocaleString()} 行`;

    if (donePages.length > 0) {
      const avg = Math.round(
        donePages.reduce((sum, p) => sum + (p.confidence || 0), 0) / donePages.length
      );
      el.statAvgConf.textContent = `平均信心度 ${avg}%`;
    } else {
      el.statAvgConf.textContent = '平均信心度 --%';
    }
  }

  /* =========================================================
     File Upload & Immediate Sequential OCR Execution
     ========================================================= */

  function classifyUploadedFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return null;

    const pdfFile = files.find(
      (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name)
    );
    if (pdfFile) {
      return { kind: 'pdf', file: pdfFile };
    }

    const imageFiles = files.filter(
      (f) =>
        /^image\/(png|jpeg|jpg|webp|bmp)$/i.test(f.type) ||
        /\.(png|jpe?g|webp|bmp)$/i.test(f.name)
    );
    if (imageFiles.length > 0) {
      return { kind: 'images', files: imageFiles };
    }

    return { kind: 'unsupported' };
  }

  async function handleFilesSelected(fileList) {
    const classified = classifyUploadedFiles(fileList);
    if (!classified) return;
    if (classified.kind === 'unsupported') {
      showToast('請上傳 PDF 檔或 PNG / JPG / WebP 圖片檔', 'error');
      return;
    }

    // Cancel any existing job immediately
    await cancelCurrentJob(true);

    // Reveal workspace immediately
    el.uploadHero.classList.add('hidden');
    el.workspace.classList.remove('hidden');

    const myToken = ++state.jobToken;
    state.isRunning = true;
    state.isPaused = false;
    state.userSelectedPage = false;
    state.customCombinedText = null;
    state.activePageIndex = 0;

    if (classified.kind === 'pdf') {
      state.fileName = classified.file.name;
      state.baseName = Exporters.sanitizeFilename(classified.file.name);
    } else {
      state.fileName =
        classified.files.length === 1
          ? classified.files[0].name
          : `${classified.files[0].name} 等 ${classified.files.length} 張圖片`;
      state.baseName = Exporters.sanitizeFilename(classified.files[0].name);
    }

    el.jobFileName.textContent = state.fileName;
    el.exportBaseName.textContent = state.baseName;
    el.jobPageBadge.textContent = '載入中...';
    setJobProgress(2, '正在解析檔案頁面結構，即將自動啟動 OCR...', 'running');
    startTimer();
    updateControlButtons();

    try {
      let info;
      if (classified.kind === 'pdf') {
        info = await engine.loadPdfFile(classified.file);
      } else {
        info = await engine.loadImageFiles(classified.files);
      }

      if (myToken !== state.jobToken) return;

      const pageCount = info.pageCount;
      el.jobPageBadge.textContent = `共 ${pageCount} 頁`;

      // Initialize ordered page entries (Page 1 -> Page N)
      state.pages = Array.from({ length: pageCount }, (_, i) => ({
        pageNumber: i + 1,
        status: 'pending',
        text: '',
        confidence: 0,
        previewUrl: '',
        thumbUrl: '',
        rotation: 0,
        error: null
      }));

      renderThumbnailList();
      renderPerPageCards();
      selectPage(0, false);
      syncCombinedTextArea();
      updateStats();

      // Immediately start sequential OCR from Page 1 to Page N
      await runSequentialOcr(myToken);
    } catch (err) {
      if (myToken !== state.jobToken) return;
      state.isRunning = false;
      stopTimer();
      const msg = err && err.message ? err.message : '檔案讀取失敗，請確認 PDF 未損毀或未加密。';
      setJobProgress(0, `錯誤：${msg}`, 'error');
      showToast(msg, 'error');
      updateControlButtons();
    }
  }

  async function waitIfPaused(token) {
    while (state.isPaused && token === state.jobToken) {
      setJobProgress(
        computeOverallProgress(getCompletedCount(), 0),
        '已暫停辨識，點擊「繼續」即可接續下一頁',
        'paused'
      );
      await new Promise((resolve) => {
        state.pauseResolver = resolve;
      });
    }
  }

  function getCompletedCount() {
    return state.pages.filter((p) => p.status === 'done' || p.status === 'error').length;
  }

  function computeOverallProgress(donePages, currentPageFraction) {
    const total = Math.max(1, state.pages.length);
    return ((donePages + (currentPageFraction || 0)) / total) * 100;
  }

  async function runSequentialOcr(token) {
    const total = state.pages.length;
    const lang = state.prefs.lang;
    const renderOpts = {
      scale: Number(state.prefs.scale) || 2.0,
      enhanceImage: state.prefs.enhanceImage
    };
    const textOpts = {
      cleanCjkSpaces: state.prefs.cleanCjkSpaces
    };

    state.isRunning = true;
    state.isPaused = false;
    updateControlButtons();

    try {
      // Pre-initialize Tesseract worker once for the whole sequential job
      setJobProgress(3, '正在啟動 OCR 引擎與語言模型...', 'running');
      await engine.ensureWorker(lang, (progressInfo) => {
        if (token !== state.jobToken) return;
        const pct = Math.min(8, Math.round((progressInfo.progress || 0) * 8));
        setJobProgress(pct, progressInfo.statusText, 'running');
      });

      if (token !== state.jobToken) return;

      for (let i = 0; i < total; i++) {
        await waitIfPaused(token);
        if (token !== state.jobToken) return;

        const page = state.pages[i];
        page.status = 'processing';
        page.error = null;
        updateThumbnailCard(i);
        updatePerPageCard(i);

        // Auto-follow the page currently being processed unless user clicked another page
        if (!state.userSelectedPage) {
          selectPage(i, false);
        }

        setJobProgress(
          computeOverallProgress(i, 0.08),
          `第 ${page.pageNumber} / ${total} 頁：正在將頁面轉成高解析圖檔...`,
          'running'
        );

        try {
          const rendered = await engine.renderPage(page.pageNumber, {
            scale: renderOpts.scale,
            enhanceImage: renderOpts.enhanceImage,
            rotation: page.rotation
          });
          if (token !== state.jobToken) return;

          page.previewUrl = rendered.previewUrl;
          page.thumbUrl = rendered.thumbUrl;
          updateThumbnailCard(i);
          if (state.activePageIndex === i) {
            selectPage(i, false);
          }

          const ocrResult = await engine.recognizeCanvas(
            rendered.ocrCanvas,
            lang,
            textOpts,
            (progressInfo) => {
              if (token !== state.jobToken) return;
              const pagePct = Math.round((progressInfo.progress || 0) * 100);
              const overall = computeOverallProgress(i, 0.1 + (progressInfo.progress || 0) * 0.9);
              setJobProgress(
                overall,
                `第 ${page.pageNumber} / ${total} 頁：${progressInfo.statusText} (${pagePct}%)`,
                'running'
              );
            }
          );

          if (token !== state.jobToken) return;

          page.text = ocrResult.text;
          page.confidence = ocrResult.confidence;
          page.status = 'done';
        } catch (pageErr) {
          if (token !== state.jobToken) return;
          page.status = 'error';
          page.error = pageErr && pageErr.message ? pageErr.message : '本頁辨識失敗';
        }

        updateThumbnailCard(i);
        updatePerPageCard(i);
        if (state.activePageIndex === i) {
          selectPage(i, false);
        }
        syncCombinedTextArea();
        updateStats();
        updateControlButtons();
      }

      if (token !== state.jobToken) return;

      state.isRunning = false;
      stopTimer();
      const elapsed = formatDuration(Date.now() - state.startTimeMs);
      const errCount = state.pages.filter((p) => p.status === 'error').length;
      if (errCount === 0) {
        setJobProgress(
          100,
          `全部 ${total} 頁已依序辨識完成（耗時 ${elapsed}）！可立即選擇存成 TXT、DOCX 或 MD 檔。`,
          'done'
        );
        showToast(`全部 ${total} 頁辨識完成，可選擇匯出格式！`, 'success');
      } else {
        setJobProgress(
          100,
          `辨識完成（成功 ${total - errCount} 頁，失敗 ${errCount} 頁 · 耗時 ${elapsed}）`,
          'done'
        );
        showToast(`辨識完成，但有 ${errCount} 頁發生錯誤`, 'error');
      }
      updateControlButtons();
    } catch (err) {
      if (token !== state.jobToken) return;
      state.isRunning = false;
      stopTimer();
      const msg = err && err.message ? err.message : 'OCR 執行過程發生錯誤';
      setJobProgress(computeOverallProgress(getCompletedCount(), 0), `錯誤：${msg}`, 'error');
      showToast(msg, 'error');
      updateControlButtons();
    }
  }

  async function reRunSinglePage(idx) {
    const page = state.pages[idx];
    if (!page || state.isRunning) return;

    const token = ++state.jobToken;
    state.isRunning = true;
    state.isPaused = false;
    page.status = 'processing';
    page.error = null;
    updateThumbnailCard(idx);
    updatePerPageCard(idx);
    updateControlButtons();
    startTimer();

    try {
      setJobProgress(15, `正在重新辨識第 ${page.pageNumber} 頁...`, 'running');
      const rendered = await engine.renderPage(page.pageNumber, {
        scale: Number(state.prefs.scale) || 2.0,
        enhanceImage: state.prefs.enhanceImage,
        rotation: page.rotation
      });
      if (token !== state.jobToken) return;

      page.previewUrl = rendered.previewUrl;
      page.thumbUrl = rendered.thumbUrl;
      updateThumbnailCard(idx);
      if (state.activePageIndex === idx) selectPage(idx, false);

      const ocrResult = await engine.recognizeCanvas(
        rendered.ocrCanvas,
        state.prefs.lang,
        { cleanCjkSpaces: state.prefs.cleanCjkSpaces },
        (info) => {
          if (token !== state.jobToken) return;
          const pct = Math.round((info.progress || 0) * 100);
          setJobProgress(20 + pct * 0.8, `重辨第 ${page.pageNumber} 頁：${info.statusText} (${pct}%)`, 'running');
        }
      );
      if (token !== state.jobToken) return;

      page.text = ocrResult.text;
      page.confidence = ocrResult.confidence;
      page.status = 'done';
      state.customCombinedText = null;

      updateThumbnailCard(idx);
      updatePerPageCard(idx);
      selectPage(idx, false);
      syncCombinedTextArea();
      updateStats();

      state.isRunning = false;
      stopTimer();
      setJobProgress(100, `第 ${page.pageNumber} 頁已重新辨識完成！`, 'done');
      showToast(`第 ${page.pageNumber} 頁辨識已更新`, 'success');
      updateControlButtons();
    } catch (err) {
      if (token !== state.jobToken) return;
      page.status = 'error';
      page.error = err && err.message ? err.message : '重新辨識失敗';
      state.isRunning = false;
      stopTimer();
      updateThumbnailCard(idx);
      updatePerPageCard(idx);
      setJobProgress(0, `第 ${page.pageNumber} 頁錯誤：${page.error}`, 'error');
      showToast(page.error, 'error');
      updateControlButtons();
    }
  }

  async function reRunAllPages() {
    if (!state.pages.length || state.isRunning) return;
    const token = ++state.jobToken;
    state.customCombinedText = null;
    state.userSelectedPage = false;

    state.pages.forEach((p) => {
      p.status = 'pending';
      p.text = '';
      p.confidence = 0;
      p.error = null;
    });

    renderThumbnailList();
    renderPerPageCards();
    selectPage(0, false);
    syncCombinedTextArea();
    updateStats();
    startTimer();

    await runSequentialOcr(token);
  }

  async function rotateActivePage(deltaDeg) {
    const idx = state.activePageIndex;
    const page = state.pages[idx];
    if (!page || state.isRunning) return;

    page.rotation = ((page.rotation || 0) + deltaDeg + 360) % 360;
    try {
      const rendered = await engine.renderPage(page.pageNumber, {
        scale: Number(state.prefs.scale) || 2.0,
        enhanceImage: false,
        rotation: page.rotation
      });
      page.previewUrl = rendered.previewUrl;
      page.thumbUrl = rendered.thumbUrl;
      updateThumbnailCard(idx);
      selectPage(idx, false);
      showToast(`第 ${page.pageNumber} 頁已旋轉至 ${page.rotation}°，點擊「重辨此頁」即可更新文字`);
    } catch (err) {
      showToast(err.message || '旋轉頁面失敗', 'error');
    }
  }

  async function cancelCurrentJob(silent) {
    const wasRunning = state.isRunning;
    state.jobToken++;
    state.isRunning = false;
    state.isPaused = false;
    if (state.pauseResolver) {
      state.pauseResolver();
      state.pauseResolver = null;
    }
    stopTimer();

    if (wasRunning) {
      await engine.terminateWorker();
      state.pages.forEach((p, idx) => {
        if (p.status === 'processing') {
          p.status = 'pending';
          updateThumbnailCard(idx);
          updatePerPageCard(idx);
        }
      });
      if (!silent) {
        const doneCount = state.pages.filter((p) => p.status === 'done').length;
        setJobProgress(
          computeOverallProgress(doneCount, 0),
          `已停止辨識（保留已完成之 ${doneCount} 頁結果，仍可直接匯出）`,
          'paused'
        );
        showToast('已停止 OCR 辨識');
      }
      updateControlButtons();
    }
  }

  function togglePauseResume() {
    if (!state.isRunning) return;
    if (state.isPaused) {
      state.isPaused = false;
      if (state.pauseResolver) {
        const fn = state.pauseResolver;
        state.pauseResolver = null;
        fn();
      }
      setJobProgress(computeOverallProgress(getCompletedCount(), 0), '繼續辨識中...', 'running');
    } else {
      state.isPaused = true;
      showToast('本頁辨識完成後將暫停');
    }
    updateControlButtons();
  }

  /* =========================================================
     Export & Clipboard Actions
     ========================================================= */

  function getExportOptions() {
    return {
      title: state.baseName,
      includePageMarkers: state.prefs.includePageMarkers,
      docxPageBreak: state.prefs.docxPageBreak,
      customCombinedText: state.customCombinedText
    };
  }

  function handleExport(format) {
    const readyPages = state.pages.filter((p) => p.status === 'done' || (p.text && p.text.length > 0));
    if (readyPages.length === 0 && !state.customCombinedText) {
      showToast('尚未有可匯出的辨識文字', 'error');
      return;
    }

    const opts = getExportOptions();
    const pagesToExport = readyPages.length > 0 ? readyPages : state.pages;

    try {
      let res;
      if (format === 'txt') {
        res = Exporters.exportAsTxt(pagesToExport, opts);
      } else if (format === 'docx') {
        res = Exporters.exportAsDocx(pagesToExport, opts);
      } else if (format === 'md') {
        res = Exporters.exportAsMd(pagesToExport, opts);
      }
      if (res) {
        showToast(`已成功下載：${res.filename}`, 'success');
      }
    } catch (err) {
      showToast(`匯出失敗：${err.message || '未知錯誤'}`, 'error');
    }
  }

  async function copyTextToClipboard(text, successMsg) {
    if (!text) {
      showToast('沒有可複製的文字內容', 'error');
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast(successMsg || '已複製全部文字至剪貼簿', 'success');
    } catch (_) {
      // Fallback copy
      const tmp = document.createElement('textarea');
      tmp.value = text;
      tmp.style.position = 'fixed';
      tmp.style.opacity = '0';
      document.body.appendChild(tmp);
      tmp.select();
      document.execCommand('copy');
      document.body.removeChild(tmp);
      showToast(successMsg || '已複製全部文字至剪貼簿', 'success');
    }
  }

  /* =========================================================
     Event Wiring
     ========================================================= */

  function setViewMode(mode) {
    state.viewMode = mode === 'perpage' ? 'perpage' : 'combined';
    const isCombined = state.viewMode === 'combined';

    el.tabCombined.classList.toggle('active', isCombined);
    el.tabCombined.setAttribute('aria-selected', String(isCombined));
    el.tabPerPage.classList.toggle('active', !isCombined);
    el.tabPerPage.setAttribute('aria-selected', String(!isCombined));

    el.combinedView.classList.toggle('hidden', !isCombined);
    el.perPageView.classList.toggle('hidden', isCombined);
  }

  function bindEvents() {
    // Check file:// protocol notice
    if (window.location.protocol === 'file:') {
      el.fileProtocolNotice.classList.remove('hidden');
    }

    // Theme Toggle
    el.btnThemeToggle.addEventListener('click', () => {
      applyTheme(state.prefs.theme === 'dark' ? 'light' : 'dark');
      savePrefs();
    });

    // Settings Drawer Toggle
    el.btnSettingsToggle.addEventListener('click', () => {
      const isHidden = el.settingsDrawer.classList.toggle('hidden');
      el.btnSettingsToggle.setAttribute('aria-expanded', String(!isHidden));
    });

    // Language & Settings Controls
    el.ocrLangSelect.addEventListener('change', () => {
      state.prefs.lang = el.ocrLangSelect.value;
      savePrefs();
      if (state.pages.length > 0 && !state.isRunning) {
        showToast('已切換 OCR 語言，點擊「全部重辨」或「重辨此頁」即可套用');
      }
    });

    el.optScale.addEventListener('change', () => {
      state.prefs.scale = el.optScale.value;
      savePrefs();
    });

    el.optEnhanceImage.addEventListener('change', () => {
      state.prefs.enhanceImage = el.optEnhanceImage.checked;
      savePrefs();
    });

    el.optCleanCjkSpaces.addEventListener('change', () => {
      state.prefs.cleanCjkSpaces = el.optCleanCjkSpaces.checked;
      savePrefs();
    });

    el.optPageMarkers.addEventListener('change', () => {
      state.prefs.includePageMarkers = el.optPageMarkers.checked;
      savePrefs();
      if (state.customCombinedText === null) {
        syncCombinedTextArea();
        updateStats();
      }
    });

    el.optDocxPageBreak.addEventListener('change', () => {
      state.prefs.docxPageBreak = el.optDocxPageBreak.checked;
      savePrefs();
    });

    // Upload Triggers
    el.btnSelectFile.addEventListener('click', (e) => {
      e.stopPropagation();
      el.fileInput.click();
    });

    el.dropZone.addEventListener('click', () => {
      el.fileInput.click();
    });

    el.dropZone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        el.fileInput.click();
      }
    });

    el.btnUploadNew.addEventListener('click', () => {
      el.fileInput.click();
    });

    el.fileInput.addEventListener('change', () => {
      if (el.fileInput.files && el.fileInput.files.length > 0) {
        const files = Array.from(el.fileInput.files);
        el.fileInput.value = ''; // Allow re-selecting the same file
        handleFilesSelected(files);
      }
    });

    // Drag & Drop on Hero Dropzone
    ['dragenter', 'dragover'].forEach((evt) => {
      el.dropZone.addEventListener(evt, (e) => {
        e.preventDefault();
        el.dropZone.classList.add('drag-active');
      });
    });

    ['dragleave', 'drop'].forEach((evt) => {
      el.dropZone.addEventListener(evt, (e) => {
        e.preventDefault();
        el.dropZone.classList.remove('drag-active');
      });
    });

    el.dropZone.addEventListener('drop', (e) => {
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        handleFilesSelected(e.dataTransfer.files);
      }
    });

    // Global Window Drag & Drop (allows dropping new files while in workspace)
    let dragDepth = 0;
    window.addEventListener('dragenter', (e) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types).includes('Files')) return;
      e.preventDefault();
      dragDepth++;
      if (!el.workspace.classList.contains('hidden')) {
        el.globalDragOverlay.classList.remove('hidden');
      }
    });

    window.addEventListener('dragover', (e) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types).includes('Files')) return;
      e.preventDefault();
    });

    window.addEventListener('dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) {
        el.globalDragOverlay.classList.add('hidden');
      }
    });

    window.addEventListener('drop', (e) => {
      e.preventDefault();
      dragDepth = 0;
      el.globalDragOverlay.classList.add('hidden');
      if (
        !el.workspace.classList.contains('hidden') &&
        e.dataTransfer &&
        e.dataTransfer.files &&
        e.dataTransfer.files.length > 0
      ) {
        handleFilesSelected(e.dataTransfer.files);
      }
    });

    // Clipboard Paste Image Support
    window.addEventListener('paste', (e) => {
      if (!e.clipboardData || !e.clipboardData.files || e.clipboardData.files.length === 0) return;
      const activeTag = document.activeElement && document.activeElement.tagName;
      if (activeTag === 'TEXTAREA' || activeTag === 'INPUT') return;
      handleFilesSelected(e.clipboardData.files);
    });

    // Job Controls
    el.btnPauseResume.addEventListener('click', togglePauseResume);
    el.btnStop.addEventListener('click', () => cancelCurrentJob(false));
    el.btnReRunAll.addEventListener('click', reRunAllPages);

    // Page Controls
    el.btnRotateLeft.addEventListener('click', () => rotateActivePage(-90));
    el.btnRotateRight.addEventListener('click', () => rotateActivePage(90));
    el.btnReRunPage.addEventListener('click', () => reRunSinglePage(state.activePageIndex));

    // View Tabs
    el.tabCombined.addEventListener('click', () => setViewMode('combined'));
    el.tabPerPage.addEventListener('click', () => setViewMode('perpage'));

    // Manual editing of combined text
    el.combinedTextArea.addEventListener('input', () => {
      state.customCombinedText = el.combinedTextArea.value;
      updateStats();
      updateControlButtons();
    });

    el.btnSyncFromPages.addEventListener('click', () => {
      state.customCombinedText = null;
      syncCombinedTextArea();
      updateStats();
      updateControlButtons();
      showToast('已重新同步為各頁辨識文字');
    });

    // Copy & Export Buttons
    el.btnCopyAll.addEventListener('click', () => {
      copyTextToClipboard(el.combinedTextArea.value, '已複製全部順序文字至剪貼簿');
    });

    el.btnExportTxt.addEventListener('click', () => handleExport('txt'));
    el.btnExportDocx.addEventListener('click', () => handleExport('docx'));
    el.btnExportMd.addEventListener('click', () => handleExport('md'));
  }

  // Boot
  loadPrefs();
  bindEvents();
  updateControlButtons();
})();

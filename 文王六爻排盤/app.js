/**
 * app.js
 * 文王六爻排盤系統 — 前端互動與盤面渲染控制器
 */
(function () {
  'use strict';

  const Cal = window.WenWangCalendar;
  const Data = window.IChingData;
  const Engine = window.WenWangEngine;
  const AI = window.WenWangAIClassifier;
  const Cloud = window.WenWangCloudSync;

  const STORAGE_HISTORY_KEY = 'wenwang_gua_history_v1';
  const STORAGE_THEME_KEY = 'wenwang_gua_theme_v1';

  // 應用程式狀態
  const state = {
    timeMode: 'now',          // 'now' | 'custom' | 'ganzhi'
    activeMethod: 'computer', // 'computer' | 'manualCoins' | 'selectHex' | 'number'
    activeResultView: 'visual',
    aiTypeLabel: '綜合運勢',
    aiTypeSource: 'default',  // 'default' | 'local' | 'gemini' | 'manual'
    aiTypeQuestion: '',
    aiDebounceTimer: null,
    aiReqSeq: 0,
    cloudModalMode: 'appsScript',
    manualLineValues: [7, 7, 7, 7, 7, 7], // index 0=初爻 .. 5=上爻
    stepTosses: [],
    currentChart: null,
    lastInputContext: null,   // 保留最後一次排盤輸入，切換進階設定時可即時重算
    history: []
  };

  // DOM 參考快取
  const el = {};
  function cacheElements() {
    const ids = [
      'liveGanzhiText', 'btnOpenCloudModal', 'cloudNavDot', 'cloudNavLabel',
      'btnToggleHistory', 'historyCount', 'btnToggleTheme',
      'questionInput', 'scopeChecker', 'scopeHintText',
      'btnToggleAiConfig', 'aiTypeCard', 'aiTypePill', 'aiTypeSpark',
      'aiTypeValue', 'aiTypeSource', 'btnReclassifyType', 'btnEditTypeManual',
      'aiManualRow', 'aiTypeManualInput', 'btnApplyManualType', 'btnResumeAiType',
      'filenamePreviewText', 'aiConfigPanel', 'inputGeminiKey', 'selectGeminiModel',
      'aiCfgStatus', 'btnTestAiKey', 'btnSaveAiConfig',
      'genderSelect', 'querentInput',
      'customTimePanel', 'customDate', 'customTime',
      'manualGanzhiPanel', 'gzYear', 'gzMonth', 'gzDay', 'gzHour',
      'btnResetDefaults', 'paramVerifyBanner', 'paramVerifyText',
      'naJiaSelect', 'fuShenSelect', 'ziRolloverSelect',
      'chkShowAnalysisBadges', 'chkShowExtendedShenSha',
      'coinStage', 'coinsRow', 'stepTossStatus', 'stepPips',
      'btnComputerDivine', 'btnStepToss', 'stepTossLabel', 'btnResetStepToss',
      'manualLinesGrid', 'btnManualBuild', 'btnManualRandom',
      'selectHexDirect', 'selectUpperTri', 'selectLowerTri', 'selectMovingToggles', 'btnSelectHexBuild',
      'numUpper', 'numLower', 'numMoving', 'btnNumberBuild', 'btnTimeNumbers',
      'emptyState', 'btnQuickDivine', 'btnLoadSample',
      'chartResult', 'chartParamPills', 'btnCopyText', 'btnCopyAIPrompt',
      'btnDownloadMd', 'btnUploadDriveNow', 'btnPrintChart',
      'cloudSyncBar', 'cloudSyncIcon', 'cloudSyncTitle', 'cloudSyncSub', 'cloudSyncActions',
      'chartQuestionBox', 'chartQuestionText', 'chartMetaLine', 'pillarsGrid', 'shenShaBox',
      'hexTitlesBar', 'hexTableBody', 'destinyTextPre', 'btnCopyText2', 'btnCopyAIPrompt2',
      'chartDetailsGrid', 'mdPreviewFilename', 'markdownPreviewPre', 'btnCopyMd', 'btnDownloadMd2',
      'historyDrawer', 'drawerBackdrop', 'btnCloseHistory', 'historySearch',
      'historyList', 'btnSyncAllUnsynced', 'btnExportHistory', 'btnClearHistory',
      'cloudModal', 'cloudModalBackdrop', 'btnCloseCloudModal', 'btnCancelCloudModal',
      'chkAutoUploadDrive', 'cloudPaneAppsScript', 'cloudPaneOAuth',
      'btnCopyGasCode', 'inputAppsScriptUrl', 'inputFolderName', 'inputSecretToken',
      'inputOAuthClientId', 'cloudTestResult', 'btnTestCloudConn', 'btnSaveCloudConfig',
      'toast'
    ];
    for (const id of ids) {
      el[id] = document.getElementById(id);
    }
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  let toastTimer = null;
  function showToast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.classList.remove('show');
    }, 2400);
  }

  async function copyToClipboard(text, successMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        showToast(successMsg);
        return;
      }
    } catch (_) {
      // Fallback below
    }
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast(successMsg);
    } catch (_) {
      showToast('複製失敗，請手動選取文字複製');
    }
    document.body.removeChild(ta);
  }

  /* ------------------------------------------------------------------------
     初始化下拉選單與時間介面
     ------------------------------------------------------------------------ */
  function initSelectors() {
    // 1. 手動干支選單（六十甲子）
    const jiazi = Cal.getSixtyJiazi();
    const nowFp = Cal.getFourPillars(Cal.getTaiwanNow(), getCurrentSettings());
    const defaults = [
      nowFp.pillars.year.text,
      nowFp.pillars.month.text,
      nowFp.pillars.day.text,
      nowFp.pillars.hour.text
    ];
    [el.gzYear, el.gzMonth, el.gzDay, el.gzHour].forEach((sel, idx) => {
      sel.innerHTML = jiazi
        .map((gz) => `<option value="${gz}" ${gz === defaults[idx] ? 'selected' : ''}>${gz}</option>`)
        .join('');
    });

    // 2. 自訂日期時間預設為目前台灣時間
    const tw = Cal.getTaiwanNow();
    const pad = (n) => String(n).padStart(2, '0');
    el.customDate.value = `${tw.year}-${pad(tw.month)}-${pad(tw.day)}`;
    el.customTime.value = `${pad(tw.hour)}:${pad(tw.minute)}`;

    // 3. 八卦選單（上卦／下卦）
    const triOptions = Data.PALACE_ORDER.map((k) => {
      const t = Data.TRIGRAMS[k];
      return `<option value="${k}">${t.symbol} ${t.name}（${t.nature}・${t.element}）</option>`;
    }).join('');
    el.selectUpperTri.innerHTML = triOptions;
    el.selectLowerTri.innerHTML = triOptions;

    // 4. 六十四卦依八宮分組選單
    el.selectHexDirect.innerHTML = Data.PALACE_ORDER.map((pk) => {
      const palace = Data.PALACES[pk];
      const opts = palace.members
        .map(
          (h) =>
            `<option value="${h.key}">${h.symbol} 第${h.number}卦 ${h.name}（${h.rankShortLabel}・世在${Engine.LINE_NAMES[h.shiLine - 1]}）</option>`
        )
        .join('');
      return `<optgroup label="${palace.name}宮（屬${palace.element}）">${opts}</optgroup>`;
    }).join('');
    syncTrigramsFromDirectHex();

    // 5. 手動指定六爻列（由上爻 5 至初爻 0 排列，符合讀盤視覺，並標明初爻起擲）
    renderManualLinesPicker();
  }

  function renderManualLinesPicker() {
    const choices = [
      { val: 7, title: '少陽 ⚊', sub: '一背兩字' },
      { val: 8, title: '少陰 ⚋', sub: '兩背一字' },
      { val: 9, title: '老陽 ○', sub: '三背動', moving: true },
      { val: 6, title: '老陰 ×', sub: '三字動', moving: true }
    ];
    let html = '';
    for (let i = 5; i >= 0; i--) {
      html += `<div class="manual-line-row" data-line-idx="${i}">`;
      html += `<span class="manual-line-label">${Engine.LINE_NAMES[i]}</span>`;
      for (const ch of choices) {
        const isSel = state.manualLineValues[i] === ch.val;
        html += `<button type="button" class="yao-pick-btn ${isSel ? 'selected' : ''} ${ch.moving ? 'is-moving' : ''}" data-line="${i}" data-val="${ch.val}">${ch.title}<br><small>${ch.sub}</small></button>`;
      }
      html += `</div>`;
    }
    el.manualLinesGrid.innerHTML = html;
  }

  function syncTrigramsFromDirectHex() {
    const hexKey = el.selectHexDirect.value;
    if (!hexKey || hexKey.length !== 6) return;
    el.selectLowerTri.value = hexKey.slice(0, 3);
    el.selectUpperTri.value = hexKey.slice(3, 6);
  }

  function syncDirectHexFromTrigrams() {
    const hexKey = el.selectLowerTri.value + el.selectUpperTri.value;
    if (Data.HEXAGRAMS[hexKey]) {
      el.selectHexDirect.value = hexKey;
    }
  }

  /* ------------------------------------------------------------------------
     即時台灣干支時鐘與進階參數核對
     ------------------------------------------------------------------------ */
  function updateLiveGanzhi() {
    const tw = Cal.getTaiwanNow();
    const fp = Cal.getFourPillars(tw, { ziHourRollover: el.ziRolloverSelect.value });
    const p = fp.pillars;
    const pad = (n) => String(n).padStart(2, '0');
    el.liveGanzhiText.textContent =
      `${tw.year}/${pad(tw.month)}/${pad(tw.day)} ${pad(tw.hour)}:${pad(tw.minute)} ｜ ` +
      `${p.year.text}年 ${p.month.text}月 ${p.day.text}日 ${p.hour.text}時（${fp.shenSha.kongWang.text}空）`;
  }

  function getCurrentSettings() {
    return {
      naJiaSystem: el.naJiaSelect.value,
      fuShenSystem: el.fuShenSelect.value,
      ziHourRollover: el.ziRolloverSelect.value,
      showAnalysisBadges: el.chkShowAnalysisBadges.checked,
      showExtendedShenSha: el.chkShowExtendedShenSha.checked
    };
  }

  function updateParamVerificationBanner() {
    const s = getCurrentSettings();
    const isStandard =
      s.naJiaSystem === 'jingfang' && s.fuShenSystem === 'bushizhengzong';
    if (isStandard) {
      el.paramVerifyBanner.classList.remove('is-custom');
      el.paramVerifyText.textContent =
        '已核對符合台灣傳統文王卦標準：京房易之納甲法 × 王洪緒之《卜筮正宗》';
    } else {
      el.paramVerifyBanner.classList.add('is-custom');
      const nj = s.naJiaSystem === 'jingfang' ? '京房易之納甲法' : '京房易之乾卦自午起';
      const fs = s.fuShenSystem === 'bushizhengzong' ? '王洪緒之《卜筮正宗》' : '京房之《京房易卦》';
      el.paramVerifyText.textContent = `目前為對照設定（${nj} × ${fs}），可點「恢復預設」切回台灣傳統標準`;
    }
  }

  function updateScopeChecker() {
    const q = el.questionInput.value.trim();
    if (!q) {
      el.scopeChecker.classList.remove('is-good');
      el.scopeHintText.textContent =
        '建議包含「主題對象＋明確時間範圍」（如三個月內、今年底前），斷卦更精準。';
      return;
    }
    const hasTimeHint = /(今|明|近|未來|個月|週|周|年|季|月內|日前|之前|這次|本次|近期|年底|半年)/.test(q);
    if (q.length >= 8 && hasTimeHint) {
      el.scopeChecker.classList.add('is-good');
      el.scopeHintText.textContent = '問題主題與時限範圍明確，符合文王卦「一事一占」原則！';
    } else if (q.length >= 6) {
      el.scopeChecker.classList.remove('is-good');
      el.scopeHintText.textContent = '已填寫主題，若能補上明確「時間範圍」（如未來三個月內），應期判斷會更精準。';
    } else {
      el.scopeChecker.classList.remove('is-good');
      el.scopeHintText.textContent = '問題略簡短，建議補充清楚詢問的對象、事件與預期時間範圍。';
    }
  }

  /* ------------------------------------------------------------------------
     解析起卦時間資訊
     ------------------------------------------------------------------------ */
  function resolveTimeInfo(settings) {
    if (state.timeMode === 'ganzhi') {
      const pillars = {
        year: Cal.parsePillarText(el.gzYear.value),
        month: Cal.parsePillarText(el.gzMonth.value),
        day: Cal.parsePillarText(el.gzDay.value),
        hour: Cal.parsePillarText(el.gzHour.value)
      };
      return {
        isManualGanzhi: true,
        datetime: Cal.getTaiwanNow(),
        ziRollover: settings.ziHourRollover,
        pillars,
        shenSha: Cal.calculateShenSha(pillars),
        solarTerm: null
      };
    }

    if (state.timeMode === 'custom') {
      const dateStr = el.customDate.value;
      const timeStr = el.customTime.value || '12:00';
      if (dateStr) {
        const [y, m, d] = dateStr.split('-').map(Number);
        const [hh, mm] = timeStr.split(':').map(Number);
        return Cal.getFourPillars(
          { year: y, month: m, day: d, hour: hh || 0, minute: mm || 0, second: 0 },
          { ziHourRollover: settings.ziHourRollover }
        );
      }
    }

    return Cal.getFourPillars(Cal.getTaiwanNow(), {
      ziHourRollover: settings.ziHourRollover
    });
  }

  /* ------------------------------------------------------------------------
     銅錢動畫視覺控制
     ------------------------------------------------------------------------ */
  function animateCoins(coinFaces) {
    const coins = el.coinsRow.querySelectorAll('.coin');
    coins.forEach((cEl, idx) => {
      cEl.classList.remove('tossing', 'is-back');
      void cEl.offsetWidth; // trigger reflow
      cEl.classList.add('tossing');
      const isBack = coinFaces && coinFaces[idx] === 1;
      if (isBack) cEl.classList.add('is-back');
      const charEl = cEl.querySelector('.coin-char');
      if (charEl) {
        charEl.textContent = isBack ? '滿紋' : '通寶';
      }
    });
  }

  function updateStepPips() {
    const pips = el.stepPips.querySelectorAll('.pip');
    pips.forEach((pip, idx) => {
      pip.classList.remove('done', 'is-moving');
      const toss = state.stepTosses[idx];
      if (toss) {
        pip.classList.add('done');
        if (toss.value === 6 || toss.value === 9) pip.classList.add('is-moving');
        const sym = toss.value === 9 ? '○' : toss.value === 6 ? '×' : toss.value === 7 ? '⚊' : '⚋';
        pip.textContent = `${['初', '二', '三', '四', '五', '上'][idx]}${sym}`;
      } else {
        pip.textContent = ['初', '二', '三', '四', '五', '上'][idx];
      }
    });

    const nextIdx = state.stepTosses.length;
    if (nextIdx === 0) {
      el.stepTossLabel.textContent = '擲初爻';
      el.btnResetStepToss.classList.add('hidden');
      el.stepTossStatus.textContent = '準備就緒 · 可一鍵起卦，或改採「逐爻擲錢」分六次完成';
    } else if (nextIdx < 6) {
      el.stepTossLabel.textContent = `擲${Engine.LINE_NAMES[nextIdx]}`;
      el.btnResetStepToss.classList.remove('hidden');
      const last = state.stepTosses[nextIdx - 1];
      el.stepTossStatus.textContent = `已擲完${Engine.LINE_NAMES[nextIdx - 1]}：${last.label}（尚餘 ${6 - nextIdx} 次）`;
    } else {
      el.stepTossLabel.textContent = '重新逐爻起卦';
      el.btnResetStepToss.classList.remove('hidden');
      el.stepTossStatus.textContent = '六爻已全數擲畢，完整文王六爻盤面已生成！';
    }
  }

  /* ------------------------------------------------------------------------
     占卜類型 AI 自動生成與 Markdown 歸檔檔名即時預覽
     ------------------------------------------------------------------------ */
  function getSelectedDivinationType() {
    return AI.sanitizeLabel(state.aiTypeLabel || '綜合運勢');
  }

  function applyDivinationTypeUI({ label, source, sourceLabel, thinking = false }) {
    if (label) {
      state.aiTypeLabel = AI.sanitizeLabel(label);
    }
    if (source) {
      state.aiTypeSource = source;
    }
    el.aiTypeCard.classList.toggle('is-thinking', Boolean(thinking));
    el.aiTypePill.classList.toggle('is-gemini', state.aiTypeSource === 'gemini');
    el.aiTypeSpark.textContent = thinking ? '⏳' : state.aiTypeSource === 'gemini' ? '🤖' : '✨';
    el.aiTypeValue.textContent = state.aiTypeLabel;
    if (sourceLabel !== undefined) {
      el.aiTypeSource.textContent = sourceLabel;
    }
    updateFilenamePreview();
  }

  async function runAutoClassify(question, { forceGemini = false } = {}) {
    const q = String(question || '').trim();
    const mySeq = ++state.aiReqSeq;

    // 1. 先以本地語意 AI 即時給出零延遲結果
    const localRes = AI.classifyLocal(q);
    state.aiTypeQuestion = q;
    applyDivinationTypeUI({
      label: localRes.label,
      source: localRes.source,
      sourceLabel: localRes.sourceLabel,
      thinking: Boolean(q && AI.hasGeminiKey())
    });

    // 2. 若已設定個人 Gemini API Key，背景以生成式 AI 精準命名
    if (q && (AI.hasGeminiKey() || forceGemini)) {
      if (!AI.hasGeminiKey()) return localRes.label;
      el.aiTypeSource.textContent = 'Gemini AI 語意判讀中…';
      const aiRes = await AI.classify(q, { timeoutMs: 3800 });
      if (mySeq !== state.aiReqSeq) return state.aiTypeLabel;
      state.aiTypeQuestion = q;
      applyDivinationTypeUI({
        label: aiRes.label,
        source: aiRes.source,
        sourceLabel: aiRes.fallbackFromGemini ? 'AI 語意自動判定（Gemini 回退）' : aiRes.sourceLabel,
        thinking: false
      });
      return aiRes.label;
    }

    return localRes.label;
  }

  function scheduleAutoClassify(question) {
    const q = String(question || '').trim();
    clearTimeout(state.aiDebounceTimer);

    // 即時更新本機語意 AI（零延遲）
    const localRes = AI.classifyLocal(q);
    state.aiTypeQuestion = q;
    applyDivinationTypeUI({
      label: localRes.label,
      source: localRes.source,
      sourceLabel: q && AI.hasGeminiKey() ? 'AI 語意初判（停頓後由 Gemini 精準命名）' : localRes.sourceLabel,
      thinking: false
    });

    // 若已設定 Gemini API Key，於停頓 700ms 後自動呼叫 Gemini 生成最終標籤
    if (q && AI.hasGeminiKey()) {
      state.aiDebounceTimer = setTimeout(() => {
        runAutoClassify(q);
      }, 700);
    }
  }

  /**
   * 正式占卜歸檔前確保占卜類型已完成 AI 判定
   */
  async function resolveDivinationTypeForArchive(question) {
    const q = String(question || '').trim();
    if (state.aiTypeSource === 'manual' && state.aiTypeLabel) {
      return getSelectedDivinationType();
    }
    if (!q) {
      applyDivinationTypeUI({
        label: '綜合運勢',
        source: 'default',
        sourceLabel: '尚未填寫問題（預設）',
        thinking: false
      });
      return '綜合運勢';
    }
    // 若已由 Gemini 判定同一問題則直接複用；否則立即執行 AI 判定
    if (state.aiTypeQuestion === q && (!AI.hasGeminiKey() || state.aiTypeSource === 'gemini')) {
      return getSelectedDivinationType();
    }
    return runAutoClassify(q);
  }

  function initAiConfigUI() {
    const cfg = AI.loadConfig();
    el.inputGeminiKey.value = cfg.geminiApiKey || '';
    el.selectGeminiModel.value = cfg.model || AI.DEFAULT_MODEL;
    el.btnToggleAiConfig.textContent = AI.hasGeminiKey(cfg) ? '🤖 Gemini AI 已啟用' : '⚙️ AI 引擎';
  }

  function updateFilenamePreview() {
    let dateStr;
    if (state.timeMode === 'custom' && el.customDate.value) {
      dateStr = el.customDate.value;
    } else {
      const tw = Cal.getTaiwanNow();
      const pad = (n) => String(n).padStart(2, '0');
      dateStr = `${tw.year}-${pad(tw.month)}-${pad(tw.day)}`;
    }
    const safeType = getSelectedDivinationType();
    el.filenamePreviewText.textContent = `${dateStr}_文王六爻_${safeType}.md`;
  }

  /* ------------------------------------------------------------------------
     執行排盤並渲染結果（每次占卜後 AI 判定類型並自動歸檔至 Google 雲端硬碟）
     ------------------------------------------------------------------------ */
  async function executeDivination({
    lineValues,
    methodLabel,
    tosses = null,
    overrideTimeInfo = null,
    overrideDivinationType = null,
    saveToHistory = true,
    existingCloudStatus = null
  }) {
    const settings = getCurrentSettings();
    const timeInfo = overrideTimeInfo || resolveTimeInfo(settings);
    const questionText = el.questionInput.value.trim();
    const divinationType =
      overrideDivinationType || (await resolveDivinationTypeForArchive(questionText));

    const inputContext = {
      lineValues: [...lineValues],
      question: questionText,
      divinationType,
      gender: el.genderSelect.value,
      querent: el.querentInput.value.trim(),
      methodLabel,
      tosses,
      timeInfo,
      settings
    };

    state.lastInputContext = inputContext;
    const chart = Engine.buildChart(inputContext);
    state.currentChart = chart;

    renderChart(chart);

    if (saveToHistory) {
      addHistoryEntry(chart);
      // 每次正式占卜完成後，自動觸發雲端硬碟 .md 歸檔上傳
      handlePostDivinationCloudSync(chart);
    } else if (existingCloudStatus) {
      renderCloudSyncBar(existingCloudStatus, chart);
    } else {
      renderCloudSyncBar({ state: 'preview' }, chart);
    }

    // 行動裝置自動平順捲動至盤面
    if (window.innerWidth <= 1120) {
      el.chartResult.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function rebuildCurrentChartWithNewSettings() {
    if (!state.lastInputContext) return;
    const settings = getCurrentSettings();
    let timeInfo = state.lastInputContext.timeInfo;
    // 若非手動干支，依據新的換日基準重算四柱
    if (timeInfo && !timeInfo.isManualGanzhi && timeInfo.datetime) {
      timeInfo = Cal.getFourPillars(timeInfo.datetime, {
        ziHourRollover: settings.ziHourRollover
      });
    }
    const updatedCtx = {
      ...state.lastInputContext,
      question: el.questionInput.value.trim() || state.lastInputContext.question,
      divinationType: getSelectedDivinationType(),
      timeInfo,
      settings
    };
    state.lastInputContext = updatedCtx;
    state.currentChart = Engine.buildChart(updatedCtx);
    renderChart(state.currentChart);
    renderCloudSyncBar({ state: 'idle' }, state.currentChart);
  }

  /* ------------------------------------------------------------------------
     盤面完整渲染
     ------------------------------------------------------------------------ */
  function renderChart(chart) {
    const settings = getCurrentSettings();
    el.emptyState.classList.add('hidden');
    el.chartResult.classList.remove('hidden');

    // 1. 系統參數核對徽章
    const naJiaLabel =
      chart.settings.naJiaSystem === 'jingfang' ? '京房易之納甲法' : '京房易之乾卦自午起';
    const fuShenLabel =
      chart.settings.fuShenSystem === 'bushizhengzong' ? '王洪緒之《卜筮正宗》' : '京房之《京房易卦》';
    el.chartParamPills.innerHTML = `
      <span class="param-pill">納甲：${naJiaLabel}</span>
      <span class="param-pill">伏神：${fuShenLabel}</span>
      <span class="param-pill is-gold">${escapeHtml(chart.methodLabel)}</span>
    `;

    // 2. 問事欄位
    if (chart.question) {
      el.chartQuestionText.textContent = chart.question;
    } else {
      el.chartQuestionText.textContent = '（未填寫具體問題——建議於左側「問題」欄位寫下明確範圍以利斷卦）';
    }

    // 3. 時間、節氣與占者中繼列
    const metaItems = [];
    if (chart.timeInfo.isManualGanzhi) {
      metaItems.push('<span>📅 手動指定干支起盤</span>');
    } else {
      const curJie = chart.timeInfo.solarTerm.current;
      const nxtJie = chart.timeInfo.solarTerm.next;
      metaItems.push(`<span>📅 ${Cal.formatTwDateTime(chart.timeInfo.datetime)}</span>`);
      metaItems.push(
        `<span>🌿 節氣：<strong>${curJie.name}</strong>後（${Cal.formatShortDateTime(curJie.tw)}）～ <strong>${nxtJie.name}</strong>前（${Cal.formatShortDateTime(nxtJie.tw)}）</span>`
      );
    }
    if (chart.gender && chart.gender !== '未指定') {
      metaItems.push(`<span>👤 性別：${escapeHtml(chart.gender)}</span>`);
    }
    if (chart.querent) {
      metaItems.push(`<span>占者：${escapeHtml(chart.querent)}</span>`);
    }
    el.chartMetaLine.innerHTML = metaItems.join('');

    // 4. 四柱干支（突顯月建、日辰與旬空）
    const p = chart.timeInfo.pillars;
    const ss = chart.timeInfo.shenSha;
    el.pillarsGrid.innerHTML = `
      <div class="pillar-card">
        <div class="pillar-label">年柱（太歲）</div>
        <div class="pillar-value">${p.year.text}</div>
        <div class="pillar-sub">${p.year.stemElement}${p.year.branchElement}</div>
      </div>
      <div class="pillar-card is-commander">
        <div class="pillar-label">月建（當令提綱）</div>
        <div class="pillar-value">${p.month.text}</div>
        <div class="pillar-sub">${p.month.branch}${p.month.branchElement}月</div>
      </div>
      <div class="pillar-card is-commander">
        <div class="pillar-label">日辰（六爻主宰）</div>
        <div class="pillar-value">${p.day.text}</div>
        <div class="pillar-sub">${p.day.stem}日起${Engine.getLiuShouArray(p.day.stem)[0]}</div>
      </div>
      <div class="pillar-card">
        <div class="pillar-label">時柱</div>
        <div class="pillar-value">${p.hour.text}</div>
        <div class="pillar-sub">${p.hour.branch}時</div>
      </div>
      <div class="pillar-card is-kong">
        <div class="pillar-label">空亡（${ss.kongWang.xunName}）</div>
        <div class="pillar-value">${ss.kongWang.text}空</div>
        <div class="pillar-sub">日柱旬空</div>
      </div>
    `;

    // 5. 神煞與月卦身總覽
    const coreShenSha = [
      { k: '空亡', v: ss.kongWang.text, hi: true },
      { k: '天乙貴人', v: ss.guiRen.join('、') },
      { k: '驛馬', v: ss.yiMa },
      { k: '桃花', v: ss.taoHua },
      { k: '羊刃', v: ss.yangRen },
      { k: '祿神', v: ss.luShen },
      { k: '文昌', v: ss.wenChang },
      { k: '劫煞', v: ss.jieSha },
      {
        k: '月卦身',
        v: chart.guaShen.text + (chart.guaShen.presentLines.length ? `(${chart.guaShen.presentLines.join('/')})` : '(不上卦)')
      }
    ];
    const extShenSha = [
      { k: '華蓋', v: ss.huaGai },
      { k: '將星', v: ss.jiangXing },
      { k: '謀星', v: ss.mouXing },
      { k: '災煞', v: ss.zaiSha },
      { k: '天醫', v: ss.tianYi },
      { k: '天喜', v: ss.tianXi }
    ];
    const allSS = settings.showExtendedShenSha ? [...coreShenSha, ...extShenSha] : coreShenSha;
    el.shenShaBox.innerHTML = `<div class="shensha-grid">${allSS
      .map(
        (item) =>
          `<span class="ss-item"><span class="ss-key">${item.k}</span><span class="ss-val ${item.hi ? 'is-highlight' : ''}">${item.v}</span></span>`
      )
      .join('')}</div>`;

    // 6. 本卦與變卦標題列
    const mainPatternTags = [];
    if (chart.patterns.main.isLiuChong) mainPatternTags.push('<span class="pattern-badge">六沖卦</span>');
    if (chart.patterns.main.isLiuHe) mainPatternTags.push('<span class="pattern-badge">六合卦</span>');
    if (!chart.hasMoving) mainPatternTags.push('<span class="pattern-badge">六爻安靜</span>');

    const changedPatternTags = [];
    if (chart.hasMoving && chart.patterns.changed.isLiuChong) changedPatternTags.push('<span class="pattern-badge">變六沖</span>');
    if (chart.hasMoving && chart.patterns.changed.isLiuHe) changedPatternTags.push('<span class="pattern-badge">變六合</span>');
    if (chart.patterns.isFanYin) changedPatternTags.push('<span class="pattern-badge">反吟</span>');
    if (chart.patterns.isFuYin) changedPatternTags.push('<span class="pattern-badge">伏吟</span>');

    el.hexTitlesBar.innerHTML = `
      <div class="hex-title-block">
        <span class="hex-unicode">${chart.mainHex.symbol}</span>
        <div>
          <div class="hex-palace-tag">本卦 · ${chart.mainHex.palaceFullLabel}</div>
          <div class="hex-main-name">${chart.mainHex.name} ${mainPatternTags.join('')}</div>
        </div>
      </div>
      <div class="hex-vs-arrow" aria-hidden="true">${chart.hasMoving ? '➔' : '・'}</div>
      <div class="hex-title-block">
        ${
          chart.hasMoving
            ? `<span class="hex-unicode">${chart.changedHex.symbol}</span>
               <div>
                 <div class="hex-palace-tag">變卦（之卦） · ${chart.changedHex.palaceFullLabel}</div>
                 <div class="hex-main-name">${chart.changedHex.name} ${changedPatternTags.join('')}</div>
               </div>`
            : `<div>
                 <div class="hex-palace-tag">變卦狀態</div>
                 <div class="hex-main-name" style="color:var(--text-muted);font-size:1rem;">六爻安靜，無動爻變卦</div>
               </div>`
        }
      </div>
    `;

    // 7. 核心六爻排盤表（由上爻 index 5 至初爻 index 0）
    let rowsHtml = '';
    for (let i = 5; i >= 0; i--) {
      const m = chart.mainLines[i];
      const c = chart.changedLines[i];
      const f = chart.fuShenByLine[i];

      const rowClasses = [];
      if (m.isMoving) rowClasses.push('is-moving-row');
      if (i === 3) rowClasses.push('trigram-divider'); // 四爻與三爻之間標示內外卦分隔

      // 伏神欄
      const fuHtml = f
        ? `<div class="fu-pill" title="${escapeHtml(f.flyRelation)}">
             <span class="fu-main">${f.liuQin}${f.stem}${f.branch}${f.element}</span>
             <span class="fu-rel">${f.flyRelation.split('（')[0]}</span>
           </div>`
        : `<span class="fu-empty">—</span>`;

      // 本卦爻象條
      const mainGraphic = m.isYang
        ? `<div class="yao-graphic ${m.isMoving ? 'is-moving-graphic' : ''}"><span class="yao-bar-yang"></span></div>`
        : `<div class="yao-graphic ${m.isMoving ? 'is-moving-graphic' : ''}"><span class="yao-bar-yin-part"></span><span class="yao-bar-yin-part"></span></div>`;

      // 世應徽章
      const syHtml = m.isShi
        ? `<span class="sy-badge sy-shi">世</span>`
        : m.isYing
          ? `<span class="sy-badge sy-ying">應</span>`
          : `<span class="sy-none"></span>`;

      // 輔助斷卦標記
      const badges = [];
      if (m.isKong) badges.push('<span class="mini-tag tag-kong">空</span>');
      if (m.isYuePo) badges.push('<span class="mini-tag tag-po">月破</span>');
      if (settings.showAnalysisBadges) {
        if (m.riChongType === '暗動') badges.push('<span class="mini-tag tag-and">暗動</span>');
        else if (m.riChongType === '日破') badges.push('<span class="mini-tag tag-po">日破</span>');
        if (m.isLinYue) badges.push('<span class="mini-tag tag-good">臨月</span>');
        else if (m.isYueHe) badges.push('<span class="mini-tag tag-good">月合</span>');
        if (m.isLinRi) badges.push('<span class="mini-tag tag-good">臨日</span>');
        else if (m.isRiHe) badges.push('<span class="mini-tag tag-good">日合</span>');
        badges.push(`<span class="mini-tag tag-neutral">${m.monthStrength}</span>`);
      }

      // 變卦欄
      let changedCellHtml = '';
      if (chart.hasMoving) {
        const cGraphic = c.isYang
          ? `<div class="yao-graphic ${c.isFromMoving ? 'is-moving-graphic' : ''}"><span class="yao-bar-yang"></span></div>`
          : `<div class="yao-graphic ${c.isFromMoving ? 'is-moving-graphic' : ''}"><span class="yao-bar-yin-part"></span><span class="yao-bar-yin-part"></span></div>`;

        const cBadges = [];
        if (c.isFromMoving && settings.showAnalysisBadges) {
          for (const note of c.changeNotes) {
            const cls =
              note === '化進神' || note === '回頭生' || note === '化合'
                ? 'tag-good'
                : note === '回頭剋' || note === '化破' || note === '化絕' || note === '化空'
                  ? 'tag-warn'
                  : 'tag-and';
            cBadges.push(`<span class="mini-tag ${cls}">${note}</span>`);
          }
        }
        changedCellHtml = `
          <div class="yao-cell">
            <span class="liuqin-text">${c.liuQin}</span>
            ${cGraphic}
            <span class="najia-text el-${c.element}">${c.stem}${c.branch}${c.element}</span>
            <div class="line-badges">${cBadges.join('')}</div>
          </div>
        `;
      } else {
        changedCellHtml = `<span class="fu-empty">—</span>`;
      }

      rowsHtml += `
        <tr class="${rowClasses.join(' ')}">
          <td class="col-pos">${Engine.LINE_NAMES[i].slice(0, 1)}爻</td>
          <td class="col-shou shou-${m.liuShou}">${m.liuShou}</td>
          <td class="col-fu">${fuHtml}</td>
          <td class="col-main">
            <div class="yao-cell">
              <span class="liuqin-text">${m.liuQin}</span>
              ${mainGraphic}
              <span class="moving-mark">${m.movingSymbol}</span>
              <span class="najia-text el-${m.element}">${m.stem}${m.branch}${m.element}</span>
              ${syHtml}
              <div class="line-badges">${badges.join('')}</div>
            </div>
          </td>
          <td class="col-arrow">${m.isMoving ? '→' : ''}</td>
          <td class="col-changed ${chart.hasMoving && !m.isMoving ? 'is-quiet-cell' : ''}">${changedCellHtml}</td>
        </tr>
      `;
    }
    el.hexTableBody.innerHTML = rowsHtml;

    // 8. DestinyNet 純文字盤面
    el.destinyTextPre.textContent = chart.textOutput;

    // 9. 卦象詳解與經文
    renderDetailsView(chart);

    // 10. Markdown 歸檔預覽（純文字盤面 + 卦象詳解與經文）
    el.mdPreviewFilename.textContent = chart.markdownFilename;
    el.markdownPreviewPre.textContent = chart.markdownOutput;
  }

  function renderDetailsView(chart) {
    // 六親齊缺與伏神分析
    const fuItems = [];
    for (let i = 5; i >= 0; i--) {
      const f = chart.fuShenByLine[i];
      if (f) {
        const fly = chart.mainLines[i];
        fuItems.push(
          `<li><strong>${f.liuQin}${f.stem}${f.branch}${f.element}</strong> 伏於 ${Engine.LINE_NAMES[i]}（飛神：${fly.liuQin}${fly.stem}${fly.branch}${fly.element}）之下 — <em>${f.flyRelation}</em></li>`
        );
      }
    }

    // 動爻摘要
    const movItems = chart.movingIndices.map((idx) => {
      const m = chart.mainLines[idx];
      const c = chart.changedLines[idx];
      const notes = c.changeNotes.length ? `（${c.changeNotes.join('、')}）` : '';
      return `<li><strong>${Engine.LINE_NAMES[idx]}</strong>（${m.value === 9 ? '老陽 ○' : '老陰 ×'}）：${m.liuQin}${m.stem}${m.branch}${m.element} 化出 <strong>${c.liuQin}${c.stem}${c.branch}${c.element}</strong>${notes}</li>`;
    });

    // 盤中空亡與月破提示
    const specialNotes = [];
    for (let i = 5; i >= 0; i--) {
      const m = chart.mainLines[i];
      const tags = [];
      if (m.isKong) tags.push('旬空');
      if (m.isYuePo) tags.push('月破');
      if (m.riChongType) tags.push(m.riChongType);
      if (m.lineShenSha.length) tags.push('帶' + m.lineShenSha.join('、'));
      if (tags.length) {
        specialNotes.push(
          `<li><strong>${Engine.LINE_NAMES[i]}（${m.liuQin}${m.branch}${m.element}${m.shiYingLabel ? '・' + m.shiYingLabel : ''}）</strong>：${tags.join('，')}（月令${m.monthStrength}）</li>`
        );
      }
    }

    el.chartDetailsGrid.innerHTML = `
      <div class="detail-card">
        <h3>${chart.mainHex.symbol} 本卦：${chart.mainHex.name}（${chart.mainHex.palaceFullLabel}）</h3>
        <p><strong>卦象：</strong>上${chart.mainHex.upperTrigram.name}（${chart.mainHex.upperTrigram.nature}）下${chart.mainHex.lowerTrigram.name}（${chart.mainHex.lowerTrigram.nature}）｜世在${Engine.LINE_NAMES[chart.mainHex.shiLine - 1]}、應在${Engine.LINE_NAMES[chart.mainHex.yingLine - 1]}</p>
        <p><strong>卦辭：</strong>${chart.mainHex.guaCi}</p>
        <p><strong>象曰：</strong>${chart.mainHex.xiangYue}</p>
      </div>

      <div class="detail-card">
        <h3>${chart.hasMoving ? `${chart.changedHex.symbol} 變卦：${chart.changedHex.name}（${chart.changedHex.palaceFullLabel}）` : '☯ 六爻安靜（無變卦）'}</h3>
        ${
          chart.hasMoving
            ? `<p><strong>卦象：</strong>上${chart.changedHex.upperTrigram.name}（${chart.changedHex.upperTrigram.nature}）下${chart.changedHex.lowerTrigram.name}（${chart.changedHex.lowerTrigram.nature}）｜變爻六親依本卦「${chart.mainHex.palaceName}${chart.mainHex.palaceElement}宮」論定</p>
               <p><strong>卦辭：</strong>${chart.changedHex.guaCi}</p>
               <p><strong>象曰：</strong>${chart.changedHex.xiangYue}</p>`
            : `<p>本卦六爻皆為少陽或少陰，無發動之爻。傳統斷法主以本卦之世應、用神、月建、日辰、暗動與旬空論斷吉凶趨勢。</p>`
        }
      </div>

      <div class="detail-card">
        <h3>🔍 伏神與飛伏分析（${chart.settings.fuShenSystem === 'bushizhengzong' ? '《卜筮正宗》' : '《京房易卦》'}）</h3>
        ${
          fuItems.length
            ? `<p>本卦缺六親：<strong>${chart.missingLiuQin.join('、') || '無（對宮參照）'}</strong></p><ul class="detail-list">${fuItems.join('')}</ul>`
            : `<p>本卦「父母、兄弟、子孫、妻財、官鬼」<strong>五親俱全</strong>，無不上卦之用神，故不須另尋伏神。</p>`
        }
      </div>

      <div class="detail-card">
        <h3>⚡ 動爻變化與卦身</h3>
        <p><strong>月卦身：</strong>${chart.guaShen.text}（${chart.guaShen.isYangShi ? '陽世從子起' : '陰世從午起'}，${chart.guaShen.presentLines.length ? '現於' + chart.guaShen.presentLines.join('、') : '卦中不現'}）</p>
        ${
          movItems.length
            ? `<ul class="detail-list">${movItems.join('')}</ul>`
            : `<p>本卦無動爻，請著重檢視靜爻之旺衰、旬空、月破與日沖暗動。</p>`
        }
      </div>

      <div class="detail-card full-span">
        <h3>📌 各爻月令旺衰、空破與神煞速查</h3>
        <ul class="detail-list">
          ${specialNotes.join('') || '<li>各爻平順，無空亡或月破標記。</li>'}
        </ul>
      </div>
    `;
  }

  /* ------------------------------------------------------------------------
     歷史卦例儲存與管理（localStorage）
     ------------------------------------------------------------------------ */
  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_HISTORY_KEY);
      state.history = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(state.history)) state.history = [];
    } catch (_) {
      state.history = [];
    }
    renderHistoryList();
  }

  function saveHistory() {
    try {
      localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(state.history.slice(0, 80)));
    } catch (_) {
      // ignore quota error
    }
    renderHistoryList();
  }

  function addHistoryEntry(chart) {
    const entry = {
      id: chart.id,
      createdAt: chart.createdAt,
      question: chart.question,
      divinationType: chart.divinationType,
      markdownFilename: chart.markdownFilename,
      gender: chart.gender,
      querent: chart.querent,
      methodLabel: chart.methodLabel,
      lineValues: chart.lineValues,
      settings: chart.settings,
      timeInfo: chart.timeInfo,
      summaryHex: chart.hasMoving
        ? `${chart.mainHex.name} 之 ${chart.changedHex.name}`
        : `${chart.mainHex.name}（靜卦）`,
      dayGanzhi: `${chart.timeInfo.pillars.month.text}月 ${chart.timeInfo.pillars.day.text}日`,
      cloudSync: { state: 'pending' }
    };
    state.history.unshift(entry);
    saveHistory();
  }

  function updateHistoryCloudStatus(chartId, cloudSync) {
    const item = state.history.find((h) => h.id === chartId);
    if (item) {
      item.cloudSync = cloudSync;
      saveHistory();
    }
  }

  function renderHistoryList() {
    el.historyCount.textContent = String(state.history.length);
    const keyword = (el.historySearch.value || '').trim().toLowerCase();
    const filtered = state.history.filter((item) => {
      if (!keyword) return true;
      return (
        (item.question || '').toLowerCase().includes(keyword) ||
        (item.divinationType || '').toLowerCase().includes(keyword) ||
        (item.summaryHex || '').toLowerCase().includes(keyword) ||
        (item.dayGanzhi || '').toLowerCase().includes(keyword)
      );
    });

    if (!filtered.length) {
      el.historyList.innerHTML = `<div style="text-align:center;padding:32px 12px;color:var(--text-light);font-size:0.85rem;">尚無符合的歷史卦例紀錄</div>`;
      return;
    }

    el.historyList.innerHTML = filtered
      .map((item) => {
        const dtStr = item.timeInfo && item.timeInfo.datetime
          ? Cal.formatShortDateTime(item.timeInfo.datetime)
          : '';
        const isSynced = item.cloudSync && item.cloudSync.state === 'uploaded';
        const cloudBadge = isSynced
          ? `<span class="hi-cloud-tag is-synced">☁️ 已歸檔</span>`
          : `<span class="hi-cloud-tag is-local">待同步</span>`;
        const typeLabel = item.divinationType ? `[${escapeHtml(item.divinationType)}] ` : '';
        return `
          <div class="history-item" data-history-id="${escapeHtml(item.id)}">
            <div class="hi-top">
              <span class="hi-hex">${escapeHtml(item.summaryHex)}${cloudBadge}</span>
              <button type="button" class="hi-del" data-delete-id="${escapeHtml(item.id)}" title="刪除此筆紀錄">刪除</button>
            </div>
            <div class="hi-q">${typeLabel}${escapeHtml(item.question || '（未填寫問題）')}</div>
            <div class="hi-meta">${escapeHtml(dtStr)} ｜ ${escapeHtml(item.dayGanzhi)} ｜ ${escapeHtml(item.methodLabel)}</div>
          </div>
        `;
      })
      .join('');
  }

  /* ------------------------------------------------------------------------
     Google 雲端硬碟自動歸檔控制與設定視窗
     ------------------------------------------------------------------------ */
  function updateCloudNavIndicator() {
    const cfg = Cloud.loadConfig();
    const ok = Cloud.isConfigured(cfg);
    el.cloudNavDot.classList.toggle('is-connected', ok);
    el.cloudNavLabel.textContent = ok
      ? (cfg.autoUpload ? '☁️ 雲端自動歸檔中' : '☁️ 雲端已連結')
      : '☁️ 連結雲端硬碟';
  }

  function renderCloudSyncBar(status, chart) {
    const cfg = Cloud.loadConfig();
    const folderName = cfg.folderName || Cloud.DEFAULT_FOLDER_NAME;
    const fn = chart ? chart.markdownFilename : '[日期]_文王六爻_[占卜類型].md';
    el.cloudSyncBar.className = 'cloud-sync-bar';

    if (status.state === 'uploading') {
      el.cloudSyncBar.classList.add('is-uploading');
      el.cloudSyncIcon.textContent = '⏳';
      el.cloudSyncTitle.textContent = `正在自動上傳至 Google 雲端硬碟「${folderName}」…`;
      el.cloudSyncSub.textContent = `檔案名稱：${fn}`;
      el.cloudSyncActions.innerHTML = '';
      return;
    }

    if (status.state === 'uploaded') {
      el.cloudSyncBar.classList.add('is-success');
      el.cloudSyncIcon.textContent = '✅';
      el.cloudSyncTitle.textContent = `已自動歸檔至 Google 雲端硬碟「${status.folderName || folderName}」`;
      el.cloudSyncSub.textContent = `檔名：${status.fileName || fn}（含純文字盤面＋卦象詳解與經文）`;
      const openLink = status.fileUrl
        ? `<a href="${escapeHtml(status.fileUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">開啟雲端檔案 ↗</a>`
        : `<a href="${escapeHtml(Cloud.DEFAULT_FOLDER_URL)}" target="_blank" rel="noopener noreferrer" class="btn btn-secondary btn-sm">開啟雲端資料夾 ↗</a>`;
      el.cloudSyncActions.innerHTML = `${openLink}`;
      return;
    }

    if (status.state === 'error') {
      el.cloudSyncBar.classList.add('is-error');
      el.cloudSyncIcon.textContent = '⚠️';
      el.cloudSyncTitle.textContent = '雲端自動上傳未完成';
      el.cloudSyncSub.textContent = `${status.error || '請檢查網路或雲端設定'}（檔案：${fn}）`;
      el.cloudSyncActions.innerHTML = `
        <button type="button" class="btn btn-primary btn-sm" data-cloud-action="retry">🔄 重新上傳</button>
        <button type="button" class="btn btn-outline btn-sm" data-cloud-action="config">⚙️ 檢查設定</button>
      `;
      return;
    }

    if (status.state === 'unconfigured') {
      el.cloudSyncBar.classList.add('is-warn');
      el.cloudSyncIcon.textContent = '☁️';
      el.cloudSyncTitle.textContent = `尚未連結 Google 雲端硬碟自動上傳（目標資料夾：${folderName}）`;
      el.cloudSyncSub.textContent = `已備妥 Markdown 檔：${fn} — 完成 30 秒設定後即可每次占卜自動上傳`;
      el.cloudSyncActions.innerHTML = `
        <button type="button" class="btn btn-primary btn-sm" data-cloud-action="config">⚙️ 連結雲端硬碟</button>
        <button type="button" class="btn btn-secondary btn-sm" data-cloud-action="download">⬇️ 下載 .md</button>
      `;
      return;
    }

    // preview / idle / manual mode
    el.cloudSyncIcon.textContent = '📄';
    el.cloudSyncTitle.textContent =
      status.state === 'preview'
        ? `範例盤面（可手動上傳或下載至「${folderName}」）`
        : `Markdown 歸檔已備妥（目標資料夾：${folderName}）`;
    el.cloudSyncSub.textContent = `檔名：${fn}`;
    el.cloudSyncActions.innerHTML = `
      <button type="button" class="btn btn-secondary btn-sm" data-cloud-action="retry">☁️ 上傳至雲端硬碟</button>
      <button type="button" class="btn btn-outline btn-sm" data-cloud-action="download">⬇️ 下載 .md</button>
    `;
  }

  async function uploadChartToDrive(chart, { openModalIfUnconfigured = false } = {}) {
    if (!chart) return;
    const cfg = Cloud.loadConfig();
    if (!Cloud.isConfigured(cfg)) {
      renderCloudSyncBar({ state: 'unconfigured' }, chart);
      if (openModalIfUnconfigured) {
        openCloudModal();
        showToast('請先完成 Google 雲端硬碟連線設定（約 30 秒）');
      }
      return false;
    }

    renderCloudSyncBar({ state: 'uploading' }, chart);
    try {
      const res = await Cloud.uploadChartMarkdown(chart, cfg);
      const syncMeta = {
        state: 'uploaded',
        fileName: res.fileName || chart.markdownFilename,
        fileId: res.fileId || '',
        fileUrl: res.fileUrl || '',
        folderName: res.folderName || cfg.folderName,
        uploadedAt: new Date().toISOString()
      };
      updateHistoryCloudStatus(chart.id, syncMeta);
      if (state.currentChart && state.currentChart.id === chart.id) {
        renderCloudSyncBar(syncMeta, chart);
      }
      showToast(`☁️ 已自動歸檔至雲端硬碟：${syncMeta.fileName}`);
      return true;
    } catch (err) {
      const errMeta = {
        state: 'error',
        error: err && err.message ? err.message : String(err)
      };
      updateHistoryCloudStatus(chart.id, errMeta);
      if (state.currentChart && state.currentChart.id === chart.id) {
        renderCloudSyncBar(errMeta, chart);
      }
      showToast('雲端上傳失敗，可點擊「重新上傳」或先下載 .md');
      return false;
    }
  }

  function handlePostDivinationCloudSync(chart) {
    const cfg = Cloud.loadConfig();
    if (!Cloud.isConfigured(cfg)) {
      renderCloudSyncBar({ state: 'unconfigured' }, chart);
      return;
    }
    if (!cfg.autoUpload) {
      renderCloudSyncBar({ state: 'idle' }, chart);
      return;
    }
    uploadChartToDrive(chart, { openModalIfUnconfigured: false });
  }

  async function syncAllUnsyncedHistory() {
    const cfg = Cloud.loadConfig();
    if (!Cloud.isConfigured(cfg)) {
      closeHistoryDrawer();
      openCloudModal();
      showToast('請先完成 Google 雲端硬碟設定，再進行補傳');
      return;
    }

    const targets = state.history.filter((h) => !h.cloudSync || h.cloudSync.state !== 'uploaded');
    if (!targets.length) {
      showToast('所有歷史卦例皆已同步至雲端硬碟！');
      return;
    }

    showToast(`正在補傳 ${targets.length} 筆未同步卦例至雲端硬碟…`);
    let successCount = 0;
    for (const item of targets) {
      try {
        const rebuilt = Engine.buildChart({
          lineValues: item.lineValues,
          question: item.question,
          divinationType: item.divinationType || '綜合運勢',
          gender: item.gender,
          querent: item.querent,
          methodLabel: item.methodLabel,
          timeInfo: item.timeInfo,
          settings: item.settings
        });
        const res = await Cloud.uploadChartMarkdown(rebuilt, cfg);
        item.cloudSync = {
          state: 'uploaded',
          fileName: res.fileName || rebuilt.markdownFilename,
          fileId: res.fileId || '',
          fileUrl: res.fileUrl || '',
          folderName: res.folderName || cfg.folderName,
          uploadedAt: new Date().toISOString()
        };
        successCount += 1;
      } catch (err) {
        item.cloudSync = {
          state: 'error',
          error: err && err.message ? err.message : String(err)
        };
      }
    }
    saveHistory();
    showToast(`補傳完成：成功 ${successCount} / ${targets.length} 筆`);
  }

  function setCloudModalMode(mode) {
    state.cloudModalMode = mode;
    document.querySelectorAll('[data-cloud-mode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.cloudMode === mode);
    });
    el.cloudPaneAppsScript.classList.toggle('hidden', mode !== 'appsScript');
    el.cloudPaneOAuth.classList.toggle('hidden', mode !== 'oauth');
  }

  function openCloudModal() {
    const cfg = Cloud.loadConfig();
    el.chkAutoUploadDrive.checked = cfg.autoUpload !== false;
    el.inputAppsScriptUrl.value = cfg.appsScriptUrl || '';
    el.inputFolderName.value = cfg.folderName || Cloud.DEFAULT_FOLDER_NAME;
    el.inputSecretToken.value = cfg.secretToken || '';
    el.inputOAuthClientId.value = cfg.oauthClientId || '';
    setCloudModalMode(cfg.mode || 'appsScript');
    el.cloudTestResult.classList.add('hidden');
    el.cloudModal.classList.remove('hidden');
  }

  function closeCloudModal() {
    el.cloudModal.classList.add('hidden');
  }

  function readCloudFormConfig() {
    return {
      mode: state.cloudModalMode,
      autoUpload: el.chkAutoUploadDrive.checked,
      appsScriptUrl: el.inputAppsScriptUrl.value.trim(),
      folderName: el.inputFolderName.value.trim() || Cloud.DEFAULT_FOLDER_NAME,
      secretToken: el.inputSecretToken.value.trim(),
      oauthClientId: el.inputOAuthClientId.value.trim()
    };
  }

  function openHistoryDrawer() {
    el.historyDrawer.classList.add('open');
    el.historyDrawer.setAttribute('aria-hidden', 'false');
    el.btnToggleHistory.setAttribute('aria-expanded', 'true');
  }

  function closeHistoryDrawer() {
    el.historyDrawer.classList.remove('open');
    el.historyDrawer.setAttribute('aria-hidden', 'true');
    el.btnToggleHistory.setAttribute('aria-expanded', 'false');
  }

  /* ------------------------------------------------------------------------
     主題切換（宣紙雅白 / 玄墨夜間）
     ------------------------------------------------------------------------ */
  function initTheme() {
    const saved = localStorage.getItem(STORAGE_THEME_KEY) || 'paper';
    applyTheme(saved);
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem(STORAGE_THEME_KEY, theme);
    el.btnToggleTheme.textContent = theme === 'paper' ? '🌙 玄墨模式' : '☀️ 宣紙雅白';
  }

  /* ------------------------------------------------------------------------
     事件綁定
     ------------------------------------------------------------------------ */
  function bindEvents() {
    // 主題切換
    el.btnToggleTheme.addEventListener('click', () => {
      const cur = document.documentElement.getAttribute('data-theme');
      applyTheme(cur === 'paper' ? 'ink' : 'paper');
    });

    // 問題範本點擊、即時範圍檢查與 AI 自動生成占卜類型
    el.questionInput.addEventListener('input', () => {
      updateScopeChecker();
      // 使用者編輯問題時，恢復由 AI 依最新問題自動判定類型
      el.aiManualRow.classList.add('hidden');
      scheduleAutoClassify(el.questionInput.value);
    });
    document.querySelectorAll('.quick-prompts .chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        el.questionInput.value = btn.dataset.template;
        el.aiManualRow.classList.add('hidden');
        updateScopeChecker();
        runAutoClassify(btn.dataset.template);
        el.questionInput.focus();
      });
    });

    // AI 重新判定、手動微調與 Gemini API 引擎設定
    el.btnReclassifyType.addEventListener('click', async () => {
      el.aiManualRow.classList.add('hidden');
      const q = el.questionInput.value.trim();
      const label = await runAutoClassify(q, { forceGemini: true });
      showToast(`AI 已依問題判定占卜類型：${label}`);
    });

    el.btnEditTypeManual.addEventListener('click', () => {
      const opening = el.aiManualRow.classList.toggle('hidden') === false;
      if (opening) {
        el.aiTypeManualInput.value = state.aiTypeLabel;
        el.aiTypeManualInput.focus();
      }
    });

    el.btnApplyManualType.addEventListener('click', () => {
      const val = AI.sanitizeLabel(el.aiTypeManualInput.value);
      applyDivinationTypeUI({
        label: val,
        source: 'manual',
        sourceLabel: '已手動微調',
        thinking: false
      });
      el.aiManualRow.classList.add('hidden');
      showToast(`已微調占卜類型為：${val}`);
    });

    el.btnResumeAiType.addEventListener('click', () => {
      el.aiManualRow.classList.add('hidden');
      runAutoClassify(el.questionInput.value);
      showToast('已恢復由 AI 依問題自動生成占卜類型');
    });

    el.btnToggleAiConfig.addEventListener('click', () => {
      el.aiConfigPanel.classList.toggle('hidden');
      el.aiCfgStatus.textContent = '';
    });

    el.btnTestAiKey.addEventListener('click', async () => {
      el.aiCfgStatus.className = 'ai-cfg-status';
      el.aiCfgStatus.textContent = '⏳ 測試 Gemini 連線中…';
      try {
        const res = await AI.testGeminiConnection(el.inputGeminiKey.value, el.selectGeminiModel.value);
        el.aiCfgStatus.textContent = `✅ 連線成功（${res.model}）`;
      } catch (err) {
        el.aiCfgStatus.className = 'ai-cfg-status is-err';
        el.aiCfgStatus.textContent = `⚠️ ${err && err.message ? err.message : '連線失敗'}`;
      }
    });

    el.btnSaveAiConfig.addEventListener('click', () => {
      const saved = AI.saveConfig({
        geminiApiKey: el.inputGeminiKey.value.trim(),
        model: el.selectGeminiModel.value
      });
      initAiConfigUI();
      el.aiConfigPanel.classList.add('hidden');
      showToast(
        AI.hasGeminiKey(saved)
          ? `已啟用 Gemini AI（${saved.model}）自動生成占卜類型`
          : '已清除金鑰，改用內建本機語意 AI 自動判定'
      );
      if (el.questionInput.value.trim()) {
        runAutoClassify(el.questionInput.value);
      }
    });

    el.customDate.addEventListener('change', updateFilenamePreview);

    // 起卦時間模式切換（限定 data-time-mode，避免與雲端設定彈窗衝突）
    document.querySelectorAll('[data-time-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-time-mode]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        state.timeMode = btn.dataset.timeMode;
        el.customTimePanel.classList.toggle('hidden', state.timeMode !== 'custom');
        el.manualGanzhiPanel.classList.toggle('hidden', state.timeMode !== 'ganzhi');
        updateFilenamePreview();
      });
    });

    // 進階設定變更 -> 即時核對並重算已排出的盤面
    [
      el.naJiaSelect,
      el.fuShenSelect,
      el.ziRolloverSelect,
      el.chkShowAnalysisBadges,
      el.chkShowExtendedShenSha
    ].forEach((input) => {
      input.addEventListener('change', () => {
        updateParamVerificationBanner();
        updateLiveGanzhi();
        rebuildCurrentChartWithNewSettings();
      });
    });

    // 恢復台灣傳統文王卦標準預設
    el.btnResetDefaults.addEventListener('click', () => {
      el.naJiaSelect.value = 'jingfang';
      el.fuShenSelect.value = 'bushizhengzong';
      el.ziRolloverSelect.value = '23';
      el.chkShowAnalysisBadges.checked = true;
      el.chkShowExtendedShenSha.checked = true;
      updateParamVerificationBanner();
      updateLiveGanzhi();
      rebuildCurrentChartWithNewSettings();
      showToast('已恢復台灣傳統文王卦標準預設（京房易納甲 × 《卜筮正宗》）');
    });

    // 起卦方式分頁
    document.querySelectorAll('.method-tabs .tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.method-tabs .tab-btn').forEach((b) => {
          b.classList.remove('active');
          b.setAttribute('aria-selected', 'false');
        });
        document.querySelectorAll('.method-pane').forEach((p) => p.classList.remove('active'));
        btn.classList.add('active');
        btn.setAttribute('aria-selected', 'true');
        state.activeMethod = btn.dataset.method;
        const pane = document.getElementById('pane-' + state.activeMethod);
        if (pane) pane.classList.add('active');
      });
    });

    // 電腦起卦（一鍵起卦）
    const triggerComputerDivine = () => {
      const res = Engine.computerDivinate();
      state.stepTosses = res.tosses;
      updateStepPips();
      animateCoins(res.tosses[5].coins);
      executeDivination({
        lineValues: res.lineValues,
        methodLabel: '電腦起卦',
        tosses: res.tosses
      });
      showToast('已完成電腦起卦並生成完整盤面');
    };
    el.btnComputerDivine.addEventListener('click', triggerComputerDivine);
    el.btnQuickDivine.addEventListener('click', triggerComputerDivine);

    // 逐爻擲銅錢
    el.btnStepToss.addEventListener('click', () => {
      if (state.stepTosses.length >= 6) {
        state.stepTosses = [];
      }
      const toss = Engine.tossThreeCoins();
      state.stepTosses.push(toss);
      animateCoins(toss.coins);
      updateStepPips();

      if (state.stepTosses.length === 6) {
        executeDivination({
          lineValues: state.stepTosses.map((t) => t.value),
          methodLabel: '電腦起卦（逐爻擲錢）',
          tosses: [...state.stepTosses]
        });
        showToast('六爻擲畢，已自動排出完整盤面！');
      }
    });

    el.btnResetStepToss.addEventListener('click', () => {
      state.stepTosses = [];
      updateStepPips();
    });

    // 載入經典範例盤（雷火豐 四爻動 變澤火革，示範伏神、世應、動變）
    el.btnLoadSample.addEventListener('click', () => {
      if (!el.questionInput.value.trim()) {
        el.questionInput.value = '【範例卦】問未來三個月內推動新專案合作是否順利達標？';
        updateScopeChecker();
      }
      // 雷火豐 lower=離(101) upper=震(100) -> bits 1,0,1,1,0,0；五爻動(0->1 變澤火革 101 110)
      // 讓初爻~上爻 = [7(陽), 8(陰), 7(陽), 7(陽), 6(老陰動變陽), 8(陰)] -> 本卦 101100 雷火豐，變卦 101110 澤火革！
      executeDivination({
        lineValues: [7, 8, 7, 7, 6, 8],
        methodLabel: '範例示範盤',
        saveToHistory: false
      });
      showToast('已載入經典範例盤：雷火豐 之 澤火革');
    });

    // 手動指定六爻
    el.manualLinesGrid.addEventListener('click', (e) => {
      const btn = e.target.closest('.yao-pick-btn');
      if (!btn) return;
      const lineIdx = Number(btn.dataset.line);
      const val = Number(btn.dataset.val);
      state.manualLineValues[lineIdx] = val;
      renderManualLinesPicker();
    });

    el.btnManualRandom.addEventListener('click', () => {
      const res = Engine.computerDivinate();
      state.manualLineValues = res.lineValues;
      renderManualLinesPicker();
    });

    el.btnManualBuild.addEventListener('click', () => {
      executeDivination({
        lineValues: state.manualLineValues,
        methodLabel: '手動銅錢／指定六爻'
      });
      showToast('已依手動六爻排定盤面');
    });

    // 指定本卦與動爻
    el.selectHexDirect.addEventListener('change', syncTrigramsFromDirectHex);
    el.selectUpperTri.addEventListener('change', syncDirectHexFromTrigrams);
    el.selectLowerTri.addEventListener('change', syncDirectHexFromTrigrams);

    el.btnSelectHexBuild.addEventListener('click', () => {
      const hexKey = el.selectHexDirect.value;
      const checkedMoving = new Set(
        Array.from(el.selectMovingToggles.querySelectorAll('input:checked')).map((i) => Number(i.value))
      );
      const lineValues = hexKey.split('').map((bit, idx) => {
        const isMov = checkedMoving.has(idx);
        if (bit === '1') return isMov ? 9 : 7;
        return isMov ? 6 : 8;
      });
      executeDivination({
        lineValues,
        methodLabel: '指定本卦與動爻'
      });
      showToast('已依指定卦象排定盤面');
    });

    // 數字起卦
    el.btnTimeNumbers.addEventListener('click', () => {
      const tw = Cal.getTaiwanNow();
      const fp = Cal.getFourPillars(tw);
      const yearNum = fp.pillars.year.branchIdx + 1;
      const upper = yearNum + tw.month + tw.day;
      const lower = upper + fp.pillars.hour.branchIdx + 1;
      el.numUpper.value = upper;
      el.numLower.value = lower;
      el.numMoving.value = lower;
      showToast('已依即時干支時辰換算起卦三數');
    });

    el.btnNumberBuild.addEventListener('click', () => {
      const u = Number(el.numUpper.value) || 1;
      const l = Number(el.numLower.value) || 1;
      const m = Number(el.numMoving.value) || 1;
      const res = Engine.numberDivinate(u, l, m);
      executeDivination({
        lineValues: res.lineValues,
        methodLabel: `數字起卦（${u}/${l}/${m}）`
      });
      showToast('已完成數字起卦並生成盤面');
    });

    // 排盤結果視圖切換
    document.querySelectorAll('.result-tabs .rtab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.result-tabs .rtab-btn').forEach((b) => b.classList.remove('active'));
        document.querySelectorAll('.result-pane').forEach((p) => p.classList.remove('active'));
        btn.classList.add('active');
        state.activeResultView = btn.dataset.view;
        const target = document.getElementById('view-' + state.activeResultView);
        if (target) target.classList.add('active');
      });
    });

    // 複製、下載 Markdown、上傳雲端與列印
    const copyTextHandler = () => {
      if (!state.currentChart) return;
      copyToClipboard(state.currentChart.textOutput, '已複製 DestinyNet 標準純文字盤面！');
    };
    const copyAIPromptHandler = () => {
      if (!state.currentChart) return;
      copyToClipboard(state.currentChart.aiPromptOutput, '已複製 AI 專業解卦提示詞與完整盤面！');
    };
    const downloadMdHandler = () => {
      if (!state.currentChart) return;
      Cloud.downloadMarkdownFile(
        state.currentChart.markdownFilename,
        state.currentChart.markdownOutput
      );
      showToast(`已下載 ${state.currentChart.markdownFilename}`);
    };

    el.btnCopyText.addEventListener('click', copyTextHandler);
    el.btnCopyText2.addEventListener('click', copyTextHandler);
    el.btnCopyAIPrompt.addEventListener('click', copyAIPromptHandler);
    el.btnCopyAIPrompt2.addEventListener('click', copyAIPromptHandler);
    el.btnCopyMd.addEventListener('click', () => {
      if (!state.currentChart) return;
      copyToClipboard(state.currentChart.markdownOutput, '已複製完整 Markdown 歸檔內容！');
    });
    el.btnDownloadMd.addEventListener('click', downloadMdHandler);
    el.btnDownloadMd2.addEventListener('click', downloadMdHandler);
    el.btnUploadDriveNow.addEventListener('click', () => {
      if (!state.currentChart) return;
      uploadChartToDrive(state.currentChart, { openModalIfUnconfigured: true });
    });
    el.btnPrintChart.addEventListener('click', () => window.print());

    // 雲端狀態列快捷按鈕
    el.cloudSyncActions.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cloud-action]');
      if (!btn) return;
      const action = btn.dataset.cloudAction;
      if (action === 'config') openCloudModal();
      else if (action === 'download') downloadMdHandler();
      else if (action === 'retry' && state.currentChart) {
        uploadChartToDrive(state.currentChart, { openModalIfUnconfigured: true });
      }
    });

    // 雲端設定視窗事件
    el.btnOpenCloudModal.addEventListener('click', openCloudModal);
    el.btnCloseCloudModal.addEventListener('click', closeCloudModal);
    el.btnCancelCloudModal.addEventListener('click', closeCloudModal);
    el.cloudModalBackdrop.addEventListener('click', closeCloudModal);

    document.querySelectorAll('[data-cloud-mode]').forEach((btn) => {
      btn.addEventListener('click', () => setCloudModalMode(btn.dataset.cloudMode));
    });

    el.btnCopyGasCode.addEventListener('click', () => {
      copyToClipboard(Cloud.APPS_SCRIPT_TEMPLATE, '已複製 Google Apps Script 程式碼！請前往 script.google.com 貼上部署');
    });

    el.btnTestCloudConn.addEventListener('click', async () => {
      const draftCfg = readCloudFormConfig();
      el.cloudTestResult.className = 'cloud-test-result';
      el.cloudTestResult.textContent = '⏳ 正在測試連線與資料夾權限…';
      el.cloudTestResult.classList.remove('hidden');
      try {
        const res = await Cloud.testConnection(draftCfg);
        el.cloudTestResult.className = 'cloud-test-result is-ok';
        el.cloudTestResult.textContent = `✅ 連線成功！已鎖定雲端硬碟資料夾「${res.folderName}」`;
      } catch (err) {
        el.cloudTestResult.className = 'cloud-test-result is-err';
        el.cloudTestResult.textContent = `⚠️ 連線失敗：${err && err.message ? err.message : String(err)}`;
      }
    });

    el.btnSaveCloudConfig.addEventListener('click', () => {
      const saved = Cloud.saveConfig(readCloudFormConfig());
      updateCloudNavIndicator();
      closeCloudModal();
      showToast('已儲存 Google 雲端硬碟自動歸檔設定！');
      // 若畫面上已有尚未上傳的盤面且已設定完成，立即協助補傳
      if (state.currentChart && Cloud.isConfigured(saved) && saved.autoUpload) {
        const hist = state.history.find((h) => h.id === state.currentChart.id);
        if (!hist || !hist.cloudSync || hist.cloudSync.state !== 'uploaded') {
          uploadChartToDrive(state.currentChart, { openModalIfUnconfigured: false });
        }
      }
    });

    // 歷史抽屜
    el.btnToggleHistory.addEventListener('click', openHistoryDrawer);
    el.btnCloseHistory.addEventListener('click', closeHistoryDrawer);
    el.drawerBackdrop.addEventListener('click', closeHistoryDrawer);
    el.historySearch.addEventListener('input', renderHistoryList);
    el.btnSyncAllUnsynced.addEventListener('click', syncAllUnsyncedHistory);

    el.historyList.addEventListener('click', (e) => {
      const delBtn = e.target.closest('[data-delete-id]');
      if (delBtn) {
        e.stopPropagation();
        const id = delBtn.dataset.deleteId;
        state.history = state.history.filter((h) => h.id !== id);
        saveHistory();
        showToast('已刪除該筆卦例');
        return;
      }
      const itemEl = e.target.closest('[data-history-id]');
      if (!itemEl) return;
      const entry = state.history.find((h) => h.id === itemEl.dataset.historyId);
      if (!entry) return;

      el.questionInput.value = entry.question || '';
      el.genderSelect.value = entry.gender || '未指定';
      el.querentInput.value = entry.querent || '';
      if (entry.divinationType) {
        applyDivinationTypeUI({
          label: entry.divinationType,
          source: 'local',
          sourceLabel: '歷史紀錄載入',
          thinking: false
        });
        state.aiTypeQuestion = entry.question || '';
      }
      if (entry.settings) {
        el.naJiaSelect.value = entry.settings.naJiaSystem || 'jingfang';
        el.fuShenSelect.value = entry.settings.fuShenSystem || 'bushizhengzong';
        el.ziRolloverSelect.value = entry.settings.ziHourRollover || '23';
      }
      updateScopeChecker();
      updateFilenamePreview();
      updateParamVerificationBanner();

      executeDivination({
        lineValues: entry.lineValues,
        methodLabel: entry.methodLabel,
        overrideTimeInfo: entry.timeInfo,
        overrideDivinationType: entry.divinationType || '綜合運勢',
        saveToHistory: false,
        existingCloudStatus: entry.cloudSync || { state: 'idle' }
      });
      closeHistoryDrawer();
      showToast(`已載入歷史卦例：${entry.summaryHex}`);
    });

    el.btnExportHistory.addEventListener('click', () => {
      if (!state.history.length) {
        showToast('目前尚無歷史卦例可匯出');
        return;
      }
      const blob = new Blob([JSON.stringify(state.history, null, 2)], {
        type: 'application/json;charset=utf-8'
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `文王六爻歷史卦例_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('已匯出歷史卦例 JSON 檔案');
    });

    el.btnClearHistory.addEventListener('click', () => {
      if (!state.history.length) return;
      if (window.confirm('確定要清空所有本機儲存的歷史卦例嗎？此動作無法復原。')) {
        state.history = [];
        saveHistory();
        showToast('已清空歷史卦例');
      }
    });
  }

  /* ------------------------------------------------------------------------
     啟動初始化
     ------------------------------------------------------------------------ */
  function init() {
    cacheElements();
    initTheme();
    initSelectors();
    initAiConfigUI();
    updateParamVerificationBanner();
    updateScopeChecker();
    runAutoClassify(el.questionInput.value);
    updateCloudNavIndicator();
    updateLiveGanzhi();
    updateStepPips();
    loadHistory();
    bindEvents();

    // 每 15 秒更新即時台灣時間干支顯示
    setInterval(updateLiveGanzhi, 15000);
  }

  document.addEventListener('DOMContentLoaded', init);
})();

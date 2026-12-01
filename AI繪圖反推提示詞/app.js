/* ============================================================
 * PromptLens · 主應用程式狀態、互動邏輯、公式組裝與歷史紀錄
 * ============================================================ */

(() => {
  const DATA = window.PROMPT_LENS_DATA;
  const ANALYZER = window.PromptLensAnalyzer;
  const SECURITY = window.PromptLensSecurity;

  const STORAGE_KEYS = {
    API: "promptlens_api_config_v1",
    HISTORY: "promptlens_history_v1",
    THEME: "promptlens_theme_v1"
  };

  // 執行期安全狀態（僅存於記憶體，鎖定或關閉分頁即刻銷毀）
  let activePasscode = null;
  let isUnlocked = false;
  let appInitialized = false;
  let idleTimer = null;
  let pendingHashVault = null;
  let pendingLegacyHashKey = null;
  const IDLE_LOCK_MS = 30 * 60 * 1000; // 閒置 30 分鐘自動鎖定

  const QUICK_MODELS = {
    gemini: ["models/gemini-3.8-flash", "models/gemini-flash-latest", "models/gemini-pro-latest"],
    openai: ["gpt-4o", "gpt-4o-mini"],
    compatible: ["google/gemini-3.8-flash", "google/gemini-2.5-pro", "openai/gpt-4o", "qwen2.5vl:latest"]
  };

  // 離線常見局部替換對照（無 API Key 時也能做快速體驗）
  const OFFLINE_REMIX_HINTS = [
    { match: /吉卜力|ghibli/i, en: "Studio Ghibli hand-painted watercolor anime style", zh: "吉卜力手繪水彩動畫風格" },
    { match: /新海誠|shinkai/i, en: "in the style of Makoto Shinkai, luminous anime sky and hyper-detailed lighting", zh: "新海誠風格高光影日系動畫" },
    { match: /賽博|cyberpunk/i, en: "cyberpunk sci-fi aesthetic, neon-drenched futuristic atmosphere", zh: "賽博龐克未來霓虹美學" },
    { match: /水彩|watercolor/i, en: "delicate watercolor painting on textured paper, soft translucent washes", zh: "細膩透明水彩插畫與紙紋質感" },
    { match: /油畫|oil/i, en: "classical oil painting on canvas, expressive impasto brushstrokes", zh: "古典畫布油畫與厚塗筆觸" },
    { match: /動漫|anime/i, en: "modern Japanese anime illustration, clean cel shading", zh: "現代日系動漫插畫與俐落賽璐璐上色" },
    { match: /3d|虛幻|ue5|octane/i, en: "Unreal Engine 5 3D render, Octane render, hyper-detailed CGI", zh: "Unreal Engine 5 與 Octane 高精細 3D 渲染" },
    { match: /雪|京都|snow|kyoto/i, en: "in a serene snow-covered traditional Kyoto street at twilight, warm lantern reflections", zh: "黃昏飄雪的京都傳統古街，映著溫暖燈籠微光" },
    { match: /海邊|沙灘|beach|ocean/i, en: "along a breezy sunlit coastal beach with gentle waves and distant horizon", zh: "微風拂面的陽光海岸沙灘與柔和海浪" },
    { match: /森林|forest/i, en: "deep within a misty emerald ancient forest with moss-covered trees", zh: "薄霧繚繞的翡翠古老森林與苔蘚巨木" },
    { match: /咖啡廳|cafe/i, en: "inside a warm wooden artisan cafe with rain droplets on glass windows", zh: "溫暖木質手作咖啡廳內，玻璃窗掛著細雨珠" },
    { match: /黃金時刻|日落|夕陽|golden/i, en: "warm golden hour sunset lighting, long dramatic shadows, amber glow", zh: "黃金時刻夕陽暖光、修長陰影與琥珀色光暈" },
    { match: /黑白|monochrome/i, en: "high-contrast monochrome black and white lighting, dramatic chiaroscuro", zh: "黑白高對比光影與強烈明暗層次" },
    { match: /莫蘭迪|morandi/i, en: "soft diffused natural light, muted Morandi pastel color palette", zh: "柔和自然漫射光與低飽和莫蘭迪色系" },
    { match: /特寫|close/i, en: "intimate close-up portrait, 85mm f/1.4 lens, creamy bokeh", zh: "特寫肖像構圖、85mm f/1.4 人像鏡與奶油散景" },
    { match: /俯視|鳥瞰|bird/i, en: "dramatic bird's-eye top-down view, expansive wide-angle lens", zh: "鳥瞰俯視視角與廣角空間張力" },
    { match: /仰視|低角度|low angle/i, en: "heroic low-angle perspective looking up, 24mm wide-angle lens", zh: "低角度仰視視角與 24mm 廣角張力" }
  ];

  // 應用程式狀態
  const state = {
    currentTitle: "雨夜東京霓虹街頭（實戰經典範例）",
    imageDataUrl: null,
    localAnalysis: null,
    outputFormat: "universal", // universal | midjourney | sd
    order: [...DATA.GOLDEN_ORDER],
    expandedBanks: new Set(["style", "lighting"]),
    mj: {
      ar: "16:9",
      version: "6.1",
      stylize: 250,
      styleRaw: false
    },
    negativePrompt: DATA.DEFAULT_NEGATIVE_PROMPT,
    dimensions: createEmptyDimensions(),
    apiConfig: loadApiConfig(),
    history: loadHistory(),
    isAnalyzing: false
  };

  function createEmptyDimensions() {
    const map = {};
    for (const id of DATA.GOLDEN_ORDER) {
      map[id] = {
        enabled: true,
        weight: 1.0,
        en: "",
        zh: "",
        notes: []
      };
    }
    return map;
  }

  function loadApiConfig() {
    const defaults = {
      provider: "gemini",
      baseUrl: "https://openrouter.ai/api/v1",
      model: "models/gemini-3.8-flash",
      apiKey: "",
      autoFallback: true,
      autoAnalyze: true,
      modelSchemaVersion: "3.8-auto"
    };
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.API);
      if (raw) {
        const parsed = JSON.parse(raw);
        const merged = { ...defaults, ...parsed };
        // 自動將已停用或舊版預設模型平滑升級為 models/gemini-3.8-flash
        const isDeprecatedOrLegacy =
          !merged.model ||
          /^(?:models\/)?gemini-2\.5-flash$/i.test(merged.model) ||
          (parsed.modelSchemaVersion !== "3.8-auto" && /^(?:models\/)?gemini-2\./i.test(merged.model));
        if (merged.provider === "gemini" && isDeprecatedOrLegacy) {
          merged.model = "models/gemini-3.8-flash";
          merged.modelSchemaVersion = "3.8-auto";
        }
        // 未解鎖前一律不直接暴露明文 apiKey（解鎖後會由加密保險箱載入或自動遷移加密）
        merged.apiKey = "";
        return merged;
      }
    } catch (_) {}
    return defaults;
  }

  // 啟動時先擷取網址列中的加密書籤（#vault=...）並立刻清除網址列，待本人密碼驗證通過後才解密
  function captureUrlHashPayload() {
    const hash = window.location.hash || "";
    if (!hash || hash.length < 4) return;
    const params = new URLSearchParams(hash.slice(1));
    const vaultB64 = params.get("vault");
    if (vaultB64) {
      try {
        pendingHashVault = decodeURIComponent(atob(decodeURIComponent(vaultB64)));
        $("gateVaultNotice").classList.remove("hidden");
      } catch (_) {
        try {
          pendingHashVault = atob(vaultB64);
          $("gateVaultNotice").classList.remove("hidden");
        } catch (__) {}
      }
    } else if (params.get("gk") || params.get("gemini_key")) {
      // 向下相容舊書籤：一樣必須通過本人密碼驗證後才允許載入並立刻轉為加密保險箱
      const encodedKey = params.get("gk");
      let key = "";
      if (encodedKey) {
        try {
          key = atob(decodeURIComponent(encodedKey)).trim();
        } catch (_) {}
      } else {
        key = (params.get("gemini_key") || "").trim();
      }
      if (key) {
        pendingLegacyHashKey = {
          apiKey: key,
          provider: params.get("p") || "gemini",
          model: params.get("m") || "models/gemini-3.8-flash"
        };
        $("gateVaultNotice").classList.remove("hidden");
      }
    }

    try {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    } catch (_) {}
  }

  async function saveApiConfig() {
    try {
      // 非敏感設定存入一般設定（永遠不寫入明文 apiKey）
      const publicPrefs = { ...state.apiConfig, apiKey: "" };
      localStorage.setItem(STORAGE_KEYS.API, JSON.stringify(publicPrefs));

      // 敏感金鑰資料以本人密碼加密存入 AES-256-GCM 保險箱
      if (activePasscode && SECURITY) {
        if (state.apiConfig.apiKey) {
          const encrypted = await SECURITY.encryptSecretPayload(
            {
              apiKey: state.apiConfig.apiKey,
              provider: state.apiConfig.provider,
              model: state.apiConfig.model,
              baseUrl: state.apiConfig.baseUrl
            },
            activePasscode
          );
          localStorage.setItem(SECURITY.STORAGE_KEYS.VAULT, encrypted);
        } else {
          localStorage.removeItem(SECURITY.STORAGE_KEYS.VAULT);
        }
      }
    } catch (err) {
      console.error("Failed to save encrypted vault:", err);
    }
  }

  async function unlockVaultAndMigrate(passphrase) {
    let loadedFromBookmark = false;

    // 1. 讀取並解密既有本機保險箱
    try {
      const vaultStr = localStorage.getItem(SECURITY.STORAGE_KEYS.VAULT);
      if (vaultStr) {
        const secret = await SECURITY.decryptSecretPayload(vaultStr, passphrase);
        if (secret && typeof secret === "object") {
          state.apiConfig.apiKey = secret.apiKey || "";
          if (secret.provider) state.apiConfig.provider = secret.provider;
          if (secret.model && !/^(?:models\/)?gemini-2\.5-flash$/i.test(secret.model)) {
            state.apiConfig.model = secret.model;
          }
          if (secret.baseUrl) state.apiConfig.baseUrl = secret.baseUrl;
        }
      }
    } catch (err) {
      console.warn("Vault decrypt notice:", err.message);
    }

    // 2. 若舊版 localStorage 殘留明文 apiKey，立即自動遷移為 AES-256 加密保險箱並清除明文
    try {
      const legacyRaw = localStorage.getItem(STORAGE_KEYS.API);
      if (legacyRaw) {
        const legacy = JSON.parse(legacyRaw);
        if (legacy && legacy.apiKey) {
          if (!state.apiConfig.apiKey) state.apiConfig.apiKey = legacy.apiKey;
          await saveApiConfig();
        }
      }
    } catch (_) {}

    // 3. 若本次是透過加密專屬書籤（#vault=...）開啟，使用本人密碼解密載入
    if (pendingHashVault) {
      try {
        const secret = await SECURITY.decryptSecretPayload(pendingHashVault, passphrase);
        if (secret && secret.apiKey) {
          state.apiConfig.apiKey = secret.apiKey;
          if (secret.provider) state.apiConfig.provider = secret.provider;
          if (secret.model) state.apiConfig.model = secret.model;
          if (secret.baseUrl) state.apiConfig.baseUrl = secret.baseUrl;
          await saveApiConfig();
          loadedFromBookmark = true;
        }
      } catch (_) {
        showToast("加密書籤密碼與目前密碼不符，無法解密書籤金鑰", "error");
      } finally {
        pendingHashVault = null;
      }
    } else if (pendingLegacyHashKey) {
      state.apiConfig.apiKey = pendingLegacyHashKey.apiKey;
      state.apiConfig.provider = pendingLegacyHashKey.provider;
      state.apiConfig.model = pendingLegacyHashKey.model;
      await saveApiConfig();
      pendingLegacyHashKey = null;
      loadedFromBookmark = true;
    }

    return loadedFromBookmark;
  }

  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.HISTORY);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) return arr;
      }
    } catch (_) {}
    return [];
  }

  function saveHistory() {
    try {
      localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(state.history.slice(0, 25)));
    } catch (_) {}
  }

  // DOM 捷徑
  const $ = (id) => document.getElementById(id);

  // Toast 通知
  function showToast(message, type = "info") {
    const container = $("toastContainer");
    const el = document.createElement("div");
    el.className = `toast ${type}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateY(8px)";
      el.style.transition = "all 0.2s";
      setTimeout(() => el.remove(), 220);
    }, 2900);
  }

  async function copyText(text, okMsg = "已複製到剪貼簿") {
    if (!text || !text.trim()) {
      showToast("目前沒有可複製的內容", "error");
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast(okMsg, "success");
    } catch (_) {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      showToast(okMsg, "success");
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // ============================================================
  // 實戰套用公式組裝器
  // ============================================================
  function buildFinalPromptData() {
    const segments = [];
    const zhSegments = [];

    for (const id of state.order) {
      const d = state.dimensions[id];
      if (!d || !d.enabled) continue;
      const cleanEn = (d.en || "").trim().replace(/^[,，\s]+|[,，\s]+$/g, "");
      if (cleanEn) {
        let formatted = cleanEn;
        const w = Number(d.weight || 1);
        if (state.outputFormat === "sd" && Math.abs(w - 1) > 0.01) {
          formatted = `(${cleanEn}:${w.toFixed(1)})`;
        } else if (state.outputFormat === "midjourney" && Math.abs(w - 1) > 0.01) {
          formatted = `${cleanEn}::${w.toFixed(1)}`;
        }
        segments.push({ id, text: formatted, raw: cleanEn });
      }
      const cleanZh = (d.zh || "").trim();
      if (cleanZh) {
        zhSegments.push({ id, label: DATA.DIMENSIONS[id].formulaLabel, text: cleanZh });
      }
    }

    let plainPrompt = "";
    let mjParamStr = "";

    if (segments.length > 0) {
      // 若第一個片段為 style 且第二個以 "of " 開頭，可自然串接不加多餘逗號
      plainPrompt = segments
        .map((seg, idx) => {
          if (idx === 0) return seg.text;
          const prev = segments[idx - 1];
          if (
            state.outputFormat === "universal" &&
            prev.id === "style" &&
            seg.id === "subject" &&
            /^of\s+/i.test(seg.text)
          ) {
            return ` ${seg.text}`;
          }
          return `, ${seg.text}`;
        })
        .join("");

      if (state.outputFormat === "midjourney") {
        const parts = [];
        if (state.mj.ar.trim()) parts.push(`--ar ${state.mj.ar.trim()}`);
        if (state.mj.version) {
          parts.push(state.mj.version.startsWith("niji") ? `--${state.mj.version}` : `--v ${state.mj.version}`);
        }
        if (state.mj.stylize !== "" && !Number.isNaN(Number(state.mj.stylize))) {
          parts.push(`--s ${state.mj.stylize}`);
        }
        if (state.mj.styleRaw) parts.push("--style raw");
        if (state.negativePrompt.trim()) {
          parts.push(`--no ${state.negativePrompt.trim()}`);
        }
        mjParamStr = parts.join(" ");
        if (mjParamStr) plainPrompt = `${plainPrompt} ${mjParamStr}`;
      }
    }

    const words = plainPrompt ? plainPrompt.trim().split(/\s+/).length : 0;
    return { segments, zhSegments, plainPrompt, mjParamStr, words };
  }

  function renderOutput() {
    const { segments, zhSegments, plainPrompt, mjParamStr, words } = buildFinalPromptData();

    $("wordCount").textContent = `${words} words`;
    $("activeDimCount").textContent = `${segments.length} / 5 面向啟用`;

    const container = $("promptHighlighted");
    if (!segments.length) {
      container.innerHTML = `<span class="placeholder-text">上傳圖片進行 AI 分析、載入經典範例，或在下方五大面向挑選詞彙與撰寫描述，系統將依黃金權重公式自動組裝提示詞…</span>`;
    } else {
      let html = "";
      segments.forEach((seg, idx) => {
        if (idx > 0) {
          const prev = segments[idx - 1];
          const naturalJoin =
            state.outputFormat === "universal" &&
            prev.id === "style" &&
            seg.id === "subject" &&
            /^of\s+/i.test(seg.text);
          html += naturalJoin ? " " : `<span class="seg-comma">,</span>`;
        }
        html += `<span class="seg-span" data-dim="${seg.id}" title="${escapeHtml(
          DATA.DIMENSIONS[seg.id].name
        )}">${escapeHtml(seg.text)}</span>`;
      });
      if (mjParamStr) {
        html += `<span class="seg-params">${escapeHtml(mjParamStr)}</span>`;
      }
      container.innerHTML = html;
    }

    const zhBox = $("promptZhPreview");
    if (!zhSegments.length) {
      zhBox.textContent = "尚未產生中文語意對照。";
    } else {
      zhBox.innerHTML = zhSegments
        .map(
          (z) =>
            `<span class="seg-span" data-dim="${z.id}"><strong>[${escapeHtml(z.label)}]</strong> ${escapeHtml(
              z.text
            )}</span>`
        )
        .join(" ＋ ");
    }

    $("mjParamsBar").classList.toggle("hidden", state.outputFormat !== "midjourney");
    $("negativePromptInput").value = state.negativePrompt;

    // 同步左側公式順序條
    renderFormulaOrderChips();
    return plainPrompt;
  }

  function renderFormulaOrderChips() {
    const wrap = $("formulaOrderChips");
    wrap.innerHTML = "";
    state.order.forEach((id, idx) => {
      const meta = DATA.DIMENSIONS[id];
      const dim = state.dimensions[id];
      const row = document.createElement("div");
      row.className = `formula-chip-row ${dim.enabled ? "" : "disabled"}`;
      row.innerHTML = `
        <div class="formula-chip-left">
          <span class="order-num" style="background:${meta.colorVar}">${idx + 1}</span>
          <span>${escapeHtml(meta.formulaLabel)}</span>
        </div>
        <div class="formula-chip-arrows">
          <button type="button" class="mini-arrow" data-move="up" data-idx="${idx}" ${
        idx === 0 ? "disabled" : ""
      } title="提高權重順序">↑</button>
          <button type="button" class="mini-arrow" data-move="down" data-idx="${idx}" ${
        idx === state.order.length - 1 ? "disabled" : ""
      } title="降低權重順序">↓</button>
        </div>
      `;
      wrap.appendChild(row);
    });
  }

  // ============================================================
  // 五大核心面向卡片渲染與雙向同步
  // ============================================================
  function renderDimensions() {
    const list = $("dimensionsList");
    list.innerHTML = "";

    state.order.forEach((id, orderIdx) => {
      const meta = DATA.DIMENSIONS[id];
      const dim = state.dimensions[id];
      const isExpanded = state.expandedBanks.has(id);

      const card = document.createElement("article");
      card.className = `dim-card ${dim.enabled ? "" : "is-disabled"}`;
      card.dataset.dim = id;

      const notesHtml = (dim.notes || [])
        .map((n) => `<span class="sub-note-pill">${escapeHtml(n)}</span>`)
        .join("");

      const tagGroupsHtml = meta.tagGroups
        .map((group) => {
          const chipsHtml = group.tags
            .map((t) => {
              const isActive = isTagInText(dim.en, t.en);
              return `<button type="button" class="tag-chip ${isActive ? "active" : ""}" data-dim="${id}" data-en="${escapeHtml(
                t.en
              )}" data-zh="${escapeHtml(t.zh)}">${escapeHtml(t.zh)}<span class="en">${escapeHtml(t.en)}</span></button>`;
            })
            .join("");
          return `
            <div class="tag-group">
              <div class="tag-group-title">${escapeHtml(group.title)}</div>
              <div class="tag-chips">${chipsHtml}</div>
            </div>
          `;
        })
        .join("");

      card.innerHTML = `
        <div class="dim-top">
          <div class="dim-title-group">
            <span class="dim-badge">公式順位 #${orderIdx + 1}</span>
            <div>
              <h3 class="dim-title">${escapeHtml(meta.name)} <span class="dim-sub">(${escapeHtml(
        meta.enName
      )})</span></h3>
              <p class="muted">${escapeHtml(meta.description)}</p>
            </div>
          </div>

          <div class="dim-controls">
            <label class="weight-control" title="在 Midjourney (::w) 與 SD (text:w) 輸出模式下生效">
              <span>權重</span>
              <input type="range" min="0.5" max="1.8" step="0.1" value="${Number(dim.weight).toFixed(
                1
              )}" data-action="weight" data-dim="${id}" />
              <span class="weight-val" id="weightVal-${id}">${Number(dim.weight).toFixed(1)}</span>
            </label>
            <button type="button" class="btn btn-soft btn-xs" data-action="toggleBank" data-dim="${id}">
              ${isExpanded ? "收合詞庫 ▲" : "專業詞庫 ▼"}
            </button>
            <button type="button" class="btn btn-ghost btn-xs" data-action="clearDim" data-dim="${id}" title="清空此面向">清空</button>
            <label class="switch" title="啟用或暫時排除此面向">
              <input type="checkbox" ${dim.enabled ? "checked" : ""} data-action="toggleEnable" data-dim="${id}" />
              <span class="slider"></span>
            </label>
          </div>
        </div>

        <div class="dim-editors">
          <div class="editor-field">
            <label for="en-${id}"><span>英文 Prompt 片段</span><span class="muted">${meta.subAspects.join(
        " · "
      )}</span></label>
            <textarea id="en-${id}" rows="3" data-field="en" data-dim="${id}" placeholder="${escapeHtml(
        meta.placeholderEn
      )}">${escapeHtml(dim.en)}</textarea>
          </div>
          <div class="editor-field">
            <label for="zh-${id}"><span>繁體中文語意拆解</span></label>
            <textarea id="zh-${id}" rows="3" data-field="zh" data-dim="${id}" placeholder="${escapeHtml(
        meta.placeholderZh
      )}">${escapeHtml(dim.zh)}</textarea>
          </div>
        </div>

        ${notesHtml ? `<div class="dim-sub-notes">${notesHtml}</div>` : ""}

        <div class="tag-bank ${isExpanded ? "" : "hidden"}" id="bank-${id}">
          ${tagGroupsHtml}
        </div>
      `;

      list.appendChild(card);
    });
  }

  function isTagInText(text, phrase) {
    if (!text || !phrase) return false;
    return text.toLowerCase().includes(phrase.toLowerCase());
  }

  function togglePhraseInText(text, phrase, sep = ", ") {
    const trimmed = (text || "").trim();
    const esc = phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`(?:^|[,，、\\s]+)${esc}(?=$|[,，、\\s]+)`, "i");

    if (regex.test(trimmed)) {
      return trimmed
        .replace(regex, "")
        .replace(/^[,，、\s]+|[,，、\s]+$/g, "")
        .replace(/([,，、]\s*){2,}/g, sep)
        .trim();
    }
    if (!trimmed) return phrase;
    return `${trimmed}${sep}${phrase}`;
  }

  function refreshTagChipStates(dimId) {
    const bank = $(`bank-${dimId}`);
    if (!bank) return;
    const enText = state.dimensions[dimId].en;
    bank.querySelectorAll(".tag-chip").forEach((chip) => {
      chip.classList.toggle("active", isTagInText(enText, chip.dataset.en));
    });
  }

  // ============================================================
  // 圖片上傳與本地光學分析
  // ============================================================
  function handleImageFile(file) {
    if (!file || !file.type.startsWith("image/")) {
      showToast("請上傳有效的圖片檔案（PNG / JPG / WEBP）", "error");
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      loadImageFromDataUrl(e.target.result, file.name.replace(/\.[^.]+$/, ""));
    };
    reader.readAsDataURL(file);
  }

  function loadImageFromDataUrl(dataUrl, suggestedTitle = "") {
    state.imageDataUrl = dataUrl;
    const img = $("previewImage");
    img.onload = () => {
      $("dropzoneEmpty").classList.add("hidden");
      $("previewWrap").classList.remove("hidden");
      $("btnClearImage").classList.remove("hidden");

      const analysis = ANALYZER.analyzeImageLocally(img);
      state.localAnalysis = analysis;
      if (suggestedTitle) state.currentTitle = suggestedTitle;

      $("imgDimensions").textContent = `${analysis.width} × ${analysis.height}`;
      $("imgAspectRatio").textContent = `AR ${analysis.aspectRatio}`;

      // 自動更新 Midjourney 建議長寬比
      state.mj.ar = analysis.aspectRatio;
      $("mjAr").value = analysis.aspectRatio;

      renderLocalTelemetry(analysis);
      renderOutput();

      const hasApiReady = state.apiConfig.provider === "compatible" || Boolean(state.apiConfig.apiKey);
      if (state.apiConfig.autoAnalyze && hasApiReady) {
        showToast("圖片已載入，正在自動呼叫 AI Pro 視覺反推…", "info");
        runAiAnalysis();
      } else {
        showToast("圖片載入完成，已完成本地色票與光學偵測", "success");
      }
    };
    img.src = dataUrl;
  }

  function clearUploadedImage() {
    state.imageDataUrl = null;
    state.localAnalysis = null;
    $("previewImage").removeAttribute("src");
    $("previewWrap").classList.add("hidden");
    $("dropzoneEmpty").classList.remove("hidden");
    $("btnClearImage").classList.add("hidden");
    $("fileInput").value = "";
    $("telemetryData").classList.add("hidden");
    $("telemetryEmpty").classList.remove("hidden");
    $("btnApplyColorHints").classList.add("hidden");
  }

  function renderLocalTelemetry(analysis) {
    $("telemetryEmpty").classList.add("hidden");
    $("telemetryData").classList.remove("hidden");
    $("btnApplyColorHints").classList.remove("hidden");

    const strip = $("paletteStrip");
    strip.innerHTML = "";
    analysis.palette.forEach((c) => {
      const item = document.createElement("div");
      item.className = "swatch-item";
      item.title = `點擊複製 ${c.hex}（約佔 ${Math.round(c.ratio * 100)}%）`;
      item.innerHTML = `
        <div class="swatch-color" style="background:${c.hex}"></div>
        <span class="swatch-hex">${c.hex}</span>
      `;
      item.addEventListener("click", () => copyText(c.hex, `已複製色票 ${c.hex}`));
      strip.appendChild(item);
    });

    $("metricTemp").textContent = analysis.metrics.tempZh;
    $("metricBrightness").textContent = analysis.metrics.brightnessZh;
    $("metricSaturation").textContent = analysis.metrics.saturationZh;
    $("metricContrast").textContent = analysis.metrics.contrastZh;
    $("telemetryHint").textContent = `系統建議光影色彩詞彙：${analysis.suggestedLightingEn}`;
  }

  // ============================================================
  // 載入結構化拆解結果（範例 / AI / 外部匯入 / 歷史紀錄）
  // ============================================================
  function applyStructuredResult(result, { toastMsg = "" } = {}) {
    if (result.title) state.currentTitle = result.title;
    if (result.aspectRatio) {
      state.mj.ar = result.aspectRatio;
      $("mjAr").value = result.aspectRatio;
    }
    if (result.negative) {
      state.negativePrompt = result.negative;
    }

    for (const id of DATA.GOLDEN_ORDER) {
      const incoming = result.dimensions?.[id];
      if (!incoming) continue;
      state.dimensions[id] = {
        enabled: incoming.enabled !== undefined ? incoming.enabled : true,
        weight: incoming.weight !== undefined ? Number(incoming.weight) : 1.0,
        en: incoming.en || "",
        zh: incoming.zh || "",
        notes: Array.isArray(incoming.notes) ? incoming.notes : []
      };
    }

    renderDimensions();
    renderOutput();
    if (toastMsg) showToast(toastMsg, "success");
  }

  // ============================================================
  // AI 視覺分析與局部微調
  // ============================================================
  async function runAiAnalysis() {
    if (state.isAnalyzing) return;
    if (!state.imageDataUrl) {
      showToast("請先上傳或貼上一張圖片，再執行 AI 視覺反推", "error");
      return;
    }

    const cfg = state.apiConfig;
    if (cfg.provider !== "compatible" && !cfg.apiKey) {
      openModal("apiModal");
      showToast("請先填入 Gemini 或 OpenAI API Key（或使用「複製外部 AI 反推指令」）", "info");
      return;
    }

    state.isAnalyzing = true;
    $("btnAnalyzeAI").disabled = true;
    $("analyzeSpinner").classList.remove("hidden");
    const targetModelLabel = cfg.model || "models/gemini-3.8-flash";
    $("analyzeBtnText").textContent = `正在以 ${targetModelLabel} 拆解五大面向…`;

    try {
      const result = await ANALYZER.analyzeImageWithAI({
        imgEl: $("previewImage"),
        config: cfg,
        detailLevel: $("detailLevel").value,
        targetEngine: $("targetEngine").value
      });

      const meta = result.meta || {};
      if (meta.autoAdjusted && meta.usedModel) {
        state.apiConfig.model = meta.usedModel;
        state.apiConfig.modelSchemaVersion = "3.8-auto";
        saveApiConfig();
        updateApiStatusIndicator();
      }

      const sec = meta.elapsedMs ? `${(meta.elapsedMs / 1000).toFixed(1)}s` : "";
      const badge = $("lastUsedModelBadge");
      if (meta.usedModel && badge) {
        badge.textContent = `${meta.usedModel}${meta.fallbackUsed ? " (自動調整)" : ""}${sec ? ` · ${sec}` : ""}`;
        badge.classList.remove("hidden");
      }

      const toastMsg = meta.autoAdjusted
        ? `原模型不可用，已自動切換並記住可用模型 ${meta.usedModel} 完成反推！`
        : `已由 ${meta.usedModel || targetModelLabel} 完成五大面向拆解${sec ? `（${sec}）` : ""}！`;

      applyStructuredResult(result, { toastMsg });
      saveCurrentToHistory(false);
    } catch (err) {
      console.error(err);
      showToast(`AI 分析失敗：${err.message}`, "error");
    } finally {
      state.isAnalyzing = false;
      $("btnAnalyzeAI").disabled = false;
      $("analyzeSpinner").classList.add("hidden");
      updateAnalyzeButtonLabel();
    }
  }

  async function runLocalRemix() {
    const dimId = $("remixTargetDim").value;
    const instruction = $("remixInstruction").value.trim();
    if (!instruction) {
      showToast("請先輸入您想局部微調的內容", "error");
      $("remixInstruction").focus();
      return;
    }

    const cfg = state.apiConfig;
    const hasApi = cfg.provider === "compatible" || Boolean(cfg.apiKey);

    if (hasApi) {
      const btn = $("btnRemixApply");
      btn.disabled = true;
      btn.textContent = "改寫中…";
      try {
        const updated = await ANALYZER.remixDimensionWithAI({
          config: cfg,
          targetDimId: dimId,
          instruction,
          currentDimensions: state.dimensions
        });
        if (updated.meta?.autoAdjusted && updated.meta?.usedModel) {
          state.apiConfig.model = updated.meta.usedModel;
          saveApiConfig();
          updateApiStatusIndicator();
        }
        state.dimensions[dimId].en = updated.en || state.dimensions[dimId].en;
        state.dimensions[dimId].zh = updated.zh || state.dimensions[dimId].zh;
        if (updated.notes?.length) state.dimensions[dimId].notes = updated.notes;
        state.dimensions[dimId].enabled = true;

        renderDimensions();
        renderOutput();
        $("remixInstruction").value = "";
        showToast(`已完成「${DATA.DIMENSIONS[dimId].name}」AI 局部改寫`, "success");
      } catch (err) {
        showToast(`局部改寫失敗：${err.message}`, "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "✨ 智慧局部改寫";
      }
      return;
    }

    // 無 API Key 時的離線智慧對照與直接替換
    const matched = OFFLINE_REMIX_HINTS.find((h) => h.match.test(instruction));
    if (matched) {
      state.dimensions[dimId].en = matched.en;
      state.dimensions[dimId].zh = matched.zh;
      state.dimensions[dimId].enabled = true;
      renderDimensions();
      renderOutput();
      $("remixInstruction").value = "";
      showToast(`已離線替換「${DATA.DIMENSIONS[dimId].name}」！設定 API Key 可支援任意自訂改寫`, "success");
    } else if (/^[a-zA-Z0-9\s,.'"-]+$/.test(instruction)) {
      state.dimensions[dimId].en = instruction;
      state.dimensions[dimId].enabled = true;
      renderDimensions();
      renderOutput();
      $("remixInstruction").value = "";
      showToast(`已更新「${DATA.DIMENSIONS[dimId].name}」英文描述`, "success");
    } else {
      state.dimensions[dimId].zh = instruction;
      state.dimensions[dimId].enabled = true;
      renderDimensions();
      renderOutput();
      showToast("已寫入中文備註；若需自動翻譯改寫為專業英文 Prompt，請設定 API Key", "info");
    }
  }

  // ============================================================
  // 歷史紀錄 & Markdown 匯出
  // ============================================================
  function saveCurrentToHistory(notify = true) {
    const { plainPrompt } = buildFinalPromptData();
    if (!plainPrompt) {
      if (notify) showToast("目前提示詞為空，無法儲存", "error");
      return;
    }

    const entry = {
      id: Date.now().toString(36),
      title: state.currentTitle || "未命名反推提示詞",
      createdAt: new Date().toLocaleString("zh-Hant", { hour12: false }),
      thumbnail: state.localAnalysis?.thumbnailUrl || null,
      outputFormat: state.outputFormat,
      order: [...state.order],
      mj: { ...state.mj },
      negativePrompt: state.negativePrompt,
      dimensions: JSON.parse(JSON.stringify(state.dimensions)),
      plainPrompt
    };

    state.history.unshift(entry);
    if (state.history.length > 25) state.history.length = 25;
    saveHistory();
    updateHistoryBadge();
    if (notify) showToast("已儲存至歷史紀錄", "success");
  }

  function updateHistoryBadge() {
    $("historyCount").textContent = String(state.history.length);
  }

  function renderHistoryModal() {
    const list = $("historyList");
    if (!state.history.length) {
      list.innerHTML = `<p class="muted" style="text-align:center;padding:28px 0;">尚無儲存的反推紀錄。分析圖片或微調提示詞後，點擊「儲存至歷史」即可保留。</p>`;
      return;
    }

    list.innerHTML = "";
    state.history.forEach((item) => {
      const row = document.createElement("div");
      row.className = "history-item";
      row.innerHTML = `
        ${
          item.thumbnail
            ? `<img class="history-thumb" src="${item.thumbnail}" alt="縮圖" />`
            : `<div class="history-thumb">✦</div>`
        }
        <div class="history-meta">
          <div class="history-title">${escapeHtml(item.title)}</div>
          <div class="history-prompt">${escapeHtml(item.plainPrompt)}</div>
          <div class="history-time">${escapeHtml(item.createdAt)} · 模式：${escapeHtml(item.outputFormat)}</div>
        </div>
        <div class="history-actions">
          <button type="button" class="btn btn-soft btn-xs" data-hist-load="${item.id}">載入</button>
          <button type="button" class="btn btn-ghost btn-xs danger-text" data-hist-del="${item.id}">刪除</button>
        </div>
      `;
      list.appendChild(row);
    });
  }

  function exportMarkdown() {
    const { plainPrompt } = buildFinalPromptData();
    if (!plainPrompt) {
      showToast("目前沒有可匯出的提示詞內容", "error");
      return;
    }

    const lines = [
      `# AI 繪圖反推提示詞：${state.currentTitle}`,
      ``,
      `- 產出時間：${new Date().toLocaleString("zh-Hant", { hour12: false })}`,
      `- 輸出模式：${state.outputFormat}`,
      `- 權重順序：${state.order.map((id) => `[${DATA.DIMENSIONS[id].formulaLabel}]`).join(" + ")}`,
      ``,
      `## 實戰完整提示詞 (Final Prompt)`,
      "```text",
      plainPrompt,
      "```",
      ``
    ];

    if (state.negativePrompt.trim()) {
      lines.push("## 負面提示詞 (Negative Prompt)", "```text", state.negativePrompt.trim(), "```", "");
    }

    lines.push("## 五大核心面向拆解", "");
    state.order.forEach((id, idx) => {
      const meta = DATA.DIMENSIONS[id];
      const d = state.dimensions[id];
      lines.push(`### ${idx + 1}. ${meta.name} (${meta.enName})${d.enabled ? "" : " [已停用]"}`);
      lines.push(`- **英文 Prompt**：${d.en || "（未填寫）"}`);
      lines.push(`- **中文拆解**：${d.zh || "（未填寫）"}`);
      if (d.notes?.length) lines.push(`- **重點標籤**：${d.notes.join(" / ")}`);
      lines.push("");
    });

    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ImageToPrompt_${Date.now()}.md`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("已匯出 Markdown 結構化筆記", "success");
  }

  // ============================================================
  // API 設定 Modal 與經典範例 Modal
  // ============================================================
  function updateAnalyzeButtonLabel() {
    const cfg = state.apiConfig;
    const model = (cfg.model || "models/gemini-3.8-flash").trim();
    const shortName =
      cfg.provider === "gemini" && /3\.8-flash/i.test(model)
        ? "Gemini 3.8 Flash"
        : cfg.provider === "gemini" && /pro/i.test(model)
        ? "Gemini Pro"
        : cfg.provider === "gemini"
        ? "Gemini"
        : cfg.provider === "openai"
        ? "OpenAI"
        : "AI";
    $("analyzeBtnText").textContent = `✦ 使用 ${shortName} 視覺反推五大面向`;
    $("activeModelPill").textContent = model;
  }

  function updateApiStatusIndicator() {
    const cfg = state.apiConfig;
    const dot = $("apiStatusDot");
    const label = $("apiStatusLabel");
    const hasKey = Boolean(cfg.apiKey) || cfg.provider === "compatible";
    dot.classList.toggle("connected", hasKey);
    const model = (cfg.model || "models/gemini-3.8-flash").trim();
    if (cfg.apiKey) {
      if (cfg.provider === "gemini") {
        label.textContent = /3\.8-flash/i.test(model)
          ? "Gemini 3.8 Flash 就緒"
          : /pro/i.test(model)
          ? "Gemini Pro 已就緒"
          : `${model.replace(/^models\//, "")} 已就緒`;
      } else if (cfg.provider === "openai") {
        label.textContent = `OpenAI (${model}) 就緒`;
      } else {
        label.textContent = "自訂 API 已就緒";
      }
    } else if (cfg.provider === "compatible" && cfg.baseUrl) {
      label.textContent = "相容端點模式";
    } else {
      label.textContent = "設定 Gemini API";
    }
    $("chkAutoAnalyze").checked = Boolean(cfg.autoAnalyze);
    updateAnalyzeButtonLabel();
  }

  function syncApiModalFields(customModels = null) {
    const provider = $("apiProvider").value;
    $("baseUrlGroup").classList.toggle("hidden", provider !== "compatible");
    $("fallbackOptionGroup").classList.toggle("hidden", provider !== "gemini");
    $("btnDiscoverModels").classList.toggle("hidden", provider !== "gemini");
    const chips = $("quickModelChips");
    chips.innerHTML = "";
    const list = Array.isArray(customModels) && customModels.length ? customModels : QUICK_MODELS[provider] || [];
    list.slice(0, 6).forEach((m, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "model-chip";
      btn.textContent = provider === "gemini" && idx === 0 ? `${m} ★ 優先推薦` : m;
      btn.addEventListener("click", () => {
        $("apiModel").value = m;
      });
      chips.appendChild(btn);
    });
  }

  function renderPresetsModal() {
    const grid = $("presetsGrid");
    grid.innerHTML = "";
    DATA.SAMPLE_PRESETS.forEach((p) => {
      const previewText = DATA.GOLDEN_ORDER.map((id) => p.dimensions[id]?.en).filter(Boolean).join(", ");
      const card = document.createElement("button");
      card.type = "button";
      card.className = "preset-card";
      card.innerHTML = `
        <div class="preset-banner" style="background:${p.bannerGradient}">
          <span>${escapeHtml(p.title)}</span>
          <span class="preset-tag">${escapeHtml(p.badge)}</span>
        </div>
        <p class="preset-desc">${escapeHtml(p.desc)}</p>
        <div class="preset-snippet">${escapeHtml(previewText)}</div>
      `;
      card.addEventListener("click", () => {
        state.order = [...DATA.GOLDEN_ORDER];
        applyStructuredResult(p, { toastMsg: `已載入範例：${p.title}` });
        closeModal("presetsModal");
      });
      grid.appendChild(card);
    });
  }

  function openModal(id) {
    $(id).classList.remove("hidden");
  }

  function closeModal(id) {
    $(id).classList.add("hidden");
  }

  // ============================================================
  // 主題切換
  // ============================================================
  function initTheme() {
    const saved = localStorage.getItem(STORAGE_KEYS.THEME) || "dark";
    applyTheme(saved);
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    $("themeIcon").textContent = theme === "dark" ? "☀" : "☾";
    try {
      localStorage.setItem(STORAGE_KEYS.THEME, theme);
    } catch (_) {}
  }

  // ============================================================
  // 事件綁定
  // ============================================================
  function bindEvents() {
    // 主題切換
    $("btnThemeToggle").addEventListener("click", () => {
      const current = document.documentElement.getAttribute("data-theme");
      applyTheme(current === "dark" ? "light" : "dark");
    });

    // Dropzone 上傳
    const dropzone = $("dropzone");
    const fileInput = $("fileInput");

    dropzone.addEventListener("click", () => fileInput.click());
    dropzone.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        fileInput.click();
      }
    });

    fileInput.addEventListener("change", (e) => {
      if (e.target.files?.[0]) handleImageFile(e.target.files[0]);
    });

    ["dragenter", "dragover"].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.add("drag-over");
      });
    });

    ["dragleave", "drop"].forEach((evt) => {
      dropzone.addEventListener(evt, (e) => {
        e.preventDefault();
        dropzone.classList.remove("drag-over");
      });
    });

    dropzone.addEventListener("drop", (e) => {
      const file = e.dataTransfer?.files?.[0];
      if (file) handleImageFile(file);
    });

    // 全域 Ctrl+V 貼上剪貼簿圖片
    window.addEventListener("paste", (e) => {
      const activeTag = document.activeElement?.tagName;
      if (activeTag === "TEXTAREA" || activeTag === "INPUT") {
        // 若焦點在輸入框中但剪貼簿是純圖片仍允許讀取
        const items = e.clipboardData?.items || [];
        for (const item of items) {
          if (item.type.startsWith("image/")) {
            const file = item.getAsFile();
            if (file) {
              handleImageFile(file);
              e.preventDefault();
              return;
            }
          }
        }
        return;
      }
      const items = e.clipboardData?.items || [];
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            handleImageFile(file);
            return;
          }
        }
      }
    });

    $("btnClearImage").addEventListener("click", clearUploadedImage);

    // 套用本地偵測到的光影色彩建議
    $("btnApplyColorHints").addEventListener("click", () => {
      if (!state.localAnalysis) return;
      const l = state.dimensions.lighting;
      l.en = l.en
        ? `${l.en.replace(/,\s*$/, "")}, ${state.localAnalysis.suggestedLightingEn}`
        : state.localAnalysis.suggestedLightingEn;
      l.zh = l.zh
        ? `${l.zh}；${state.localAnalysis.suggestedLightingZh}`
        : state.localAnalysis.suggestedLightingZh;
      l.enabled = true;
      renderDimensions();
      renderOutput();
      showToast("已將本地色票與光學偵測結果套用至「光影與色彩」", "success");
    });

    // AI 分析與外部工作流
    $("btnAnalyzeAI").addEventListener("click", runAiAnalysis);

    $("chkAutoAnalyze").addEventListener("change", (e) => {
      state.apiConfig.autoAnalyze = e.target.checked;
      saveApiConfig();
    });

    $("btnCopyVisionPrompt").addEventListener("click", () => {
      const prompt = DATA.buildVisionInstruction({
        detailLevel: $("detailLevel").value,
        targetEngine: $("targetEngine").value
      });
      copyText(prompt, "已複製外部 AI 反推指令！請連同圖片貼給 ChatGPT / Gemini / Claude");
    });

    $("btnImportExternal").addEventListener("click", () => {
      $("importTextarea").value = "";
      openModal("importModal");
    });

    $("btnConfirmImport").addEventListener("click", () => {
      const raw = $("importTextarea").value;
      try {
        const parsed = ANALYZER.parseAiResponseText(raw);
        applyStructuredResult(parsed, { toastMsg: "成功匯入外部 AI 五大面向拆解！" });
        closeModal("importModal");
      } catch (err) {
        showToast(err.message, "error");
      }
    });

    // 輸出格式切換
    document.querySelectorAll(".seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll(".seg-btn").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        state.outputFormat = btn.dataset.format;
        $("targetEngine").value = state.outputFormat;
        renderOutput();
      });
    });

    $("targetEngine").addEventListener("change", (e) => {
      state.outputFormat = e.target.value;
      document.querySelectorAll(".seg-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.format === state.outputFormat);
      });
      renderOutput();
    });

    // Midjourney 參數聯動
    $("mjAr").addEventListener("input", (e) => {
      state.mj.ar = e.target.value;
      renderOutput();
    });
    $("mjVersion").addEventListener("change", (e) => {
      state.mj.version = e.target.value;
      renderOutput();
    });
    $("mjStylize").addEventListener("input", (e) => {
      state.mj.stylize = e.target.value;
      renderOutput();
    });
    $("mjStyleRaw").addEventListener("change", (e) => {
      state.mj.styleRaw = e.target.checked;
      renderOutput();
    });

    // Negative Prompt
    $("negativePromptInput").addEventListener("input", (e) => {
      state.negativePrompt = e.target.value;
      if (state.outputFormat === "midjourney") renderOutput();
    });
    $("btnDefaultNeg").addEventListener("click", () => {
      state.negativePrompt = DATA.DEFAULT_NEGATIVE_PROMPT;
      renderOutput();
      showToast("已填入通用防崩壞負面詞", "success");
    });
    $("btnCopyNeg").addEventListener("click", () => {
      copyText(state.negativePrompt, "已複製 Negative Prompt");
    });

    // 複製最終 Prompt / 儲存歷史 / 匯出 Markdown
    $("btnCopyFinal").addEventListener("click", () => {
      const { plainPrompt } = buildFinalPromptData();
      copyText(plainPrompt, "已複製完整結構化提示詞！");
    });
    $("btnSaveHistory").addEventListener("click", () => saveCurrentToHistory(true));
    $("btnExportMd").addEventListener("click", exportMarkdown);

    // 公式順序調整
    $("formulaOrderChips").addEventListener("click", (e) => {
      const btn = e.target.closest(".mini-arrow");
      if (!btn) return;
      const idx = Number(btn.dataset.idx);
      const dir = btn.dataset.move;
      const swapWith = dir === "up" ? idx - 1 : idx + 1;
      if (swapWith < 0 || swapWith >= state.order.length) return;
      [state.order[idx], state.order[swapWith]] = [state.order[swapWith], state.order[idx]];
      renderDimensions();
      renderOutput();
    });

    $("btnResetOrder").addEventListener("click", () => {
      state.order = [...DATA.GOLDEN_ORDER];
      renderDimensions();
      renderOutput();
      showToast("已重設為黃金權重公式順序", "success");
    });

    // 局部微調替換
    $("btnRemixApply").addEventListener("click", runLocalRemix);
    $("remixInstruction").addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        runLocalRemix();
      }
    });

    // 批量展開 / 收合 / 清空
    $("btnExpandAll").addEventListener("click", () => {
      DATA.GOLDEN_ORDER.forEach((id) => state.expandedBanks.add(id));
      renderDimensions();
    });
    $("btnCollapseAll").addEventListener("click", () => {
      state.expandedBanks.clear();
      renderDimensions();
    });
    $("btnClearAllDims").addEventListener("click", () => {
      state.dimensions = createEmptyDimensions();
      state.currentTitle = "自訂反推提示詞";
      renderDimensions();
      renderOutput();
      showToast("已清空五大面向內容", "info");
    });

    // 五大面向卡片內事件委派
    const dimsList = $("dimensionsList");

    dimsList.addEventListener("input", (e) => {
      const target = e.target;
      const dimId = target.dataset.dim;
      if (!dimId) return;

      if (target.dataset.field === "en") {
        state.dimensions[dimId].en = target.value;
        refreshTagChipStates(dimId);
        renderOutput();
      } else if (target.dataset.field === "zh") {
        state.dimensions[dimId].zh = target.value;
        renderOutput();
      } else if (target.dataset.action === "weight") {
        state.dimensions[dimId].weight = parseFloat(target.value);
        const label = $(`weightVal-${dimId}`);
        if (label) label.textContent = Number(target.value).toFixed(1);
        renderOutput();
      }
    });

    dimsList.addEventListener("change", (e) => {
      const target = e.target;
      if (target.dataset.action === "toggleEnable") {
        const dimId = target.dataset.dim;
        state.dimensions[dimId].enabled = target.checked;
        const card = target.closest(".dim-card");
        if (card) card.classList.toggle("is-disabled", !target.checked);
        renderOutput();
      }
    });

    dimsList.addEventListener("click", (e) => {
      const chip = e.target.closest(".tag-chip");
      if (chip) {
        const dimId = chip.dataset.dim;
        const enPhrase = chip.dataset.en;
        const zhPhrase = chip.dataset.zh;
        state.dimensions[dimId].en = togglePhraseInText(state.dimensions[dimId].en, enPhrase, ", ");
        state.dimensions[dimId].zh = togglePhraseInText(state.dimensions[dimId].zh, zhPhrase, "、");
        state.dimensions[dimId].enabled = true;

        const enBox = $(`en-${dimId}`);
        const zhBox = $(`zh-${dimId}`);
        if (enBox) enBox.value = state.dimensions[dimId].en;
        if (zhBox) zhBox.value = state.dimensions[dimId].zh;
        refreshTagChipStates(dimId);
        renderOutput();
        return;
      }

      const actionBtn = e.target.closest("[data-action]");
      if (!actionBtn) return;
      const dimId = actionBtn.dataset.dim;

      if (actionBtn.dataset.action === "toggleBank") {
        if (state.expandedBanks.has(dimId)) state.expandedBanks.delete(dimId);
        else state.expandedBanks.add(dimId);
        renderDimensions();
      } else if (actionBtn.dataset.action === "clearDim") {
        state.dimensions[dimId].en = "";
        state.dimensions[dimId].zh = "";
        state.dimensions[dimId].notes = [];
        renderDimensions();
        renderOutput();
      }
    });

    // Modals 開關
    $("btnApiSettings").addEventListener("click", () => {
      $("apiProvider").value = state.apiConfig.provider || "gemini";
      $("apiBaseUrl").value = state.apiConfig.baseUrl || "https://openrouter.ai/api/v1";
      $("apiModel").value = state.apiConfig.model || "models/gemini-3.8-flash";
      $("apiKey").value = state.apiConfig.apiKey || "";
      $("apiAutoFallback").checked = state.apiConfig.autoFallback !== false;
      $("apiKey").type = "password";
      $("btnToggleKeyVis").textContent = "顯示";
      $("apiTestStatus").classList.add("hidden");
      syncApiModalFields();
      openModal("apiModal");
    });

    $("apiProvider").addEventListener("change", () => {
      const p = $("apiProvider").value;
      const defaultModels = {
        gemini: "models/gemini-3.8-flash",
        openai: "gpt-4o",
        compatible: "google/gemini-3.8-flash"
      };
      $("apiModel").value = defaultModels[p] || "";
      syncApiModalFields();
    });

    $("btnToggleKeyVis").addEventListener("click", () => {
      const inp = $("apiKey");
      const show = inp.type === "password";
      inp.type = show ? "text" : "password";
      $("btnToggleKeyVis").textContent = show ? "隱藏" : "顯示";
    });

    $("btnDiscoverModels").addEventListener("click", async () => {
      const key = $("apiKey").value.trim();
      const box = $("apiTestStatus");
      if (!key) {
        showToast("請先貼上您的 Gemini API Key，再偵測可用模型", "error");
        $("apiKey").focus();
        return;
      }
      const btn = $("btnDiscoverModels");
      btn.disabled = true;
      btn.textContent = "偵測中…";
      box.className = "api-test-status";
      box.textContent = "正在向 Google API 查詢您金鑰目前可用的模型…";
      box.classList.remove("hidden");

      try {
        const models = await ANALYZER.listAvailableGeminiModels(key, { forceRefresh: true });
        if (!models.length) {
          throw new Error("未找到支援圖文生成的 Gemini 模型，請確認金鑰權限。");
        }
        const names = models.map((m) => m.name);
        syncApiModalFields(names);
        $("apiModel").value = names[0];
        box.className = "api-test-status ok";
        box.textContent = `✓ 已偵測到 ${names.length} 個可用模型，已自動選取最佳模型：${names[0]}`;
      } catch (err) {
        box.className = "api-test-status err";
        box.textContent = `✕ 模型偵測失敗：${err.message}`;
      } finally {
        btn.disabled = false;
        btn.textContent = "🔄 偵測可用模型";
      }
    });

    $("btnTestApi").addEventListener("click", async () => {
      const box = $("apiTestStatus");
      const btn = $("btnTestApi");
      const testCfg = {
        provider: $("apiProvider").value,
        baseUrl: $("apiBaseUrl").value.trim(),
        model: $("apiModel").value.trim() || "models/gemini-3.8-flash",
        apiKey: $("apiKey").value.trim(),
        autoFallback: $("apiAutoFallback").checked
      };

      box.className = "api-test-status";
      box.textContent = `正在測試連線至 ${testCfg.model}…`;
      box.classList.remove("hidden");
      btn.disabled = true;

      try {
        const res = await ANALYZER.testApiConnection(testCfg);
        if (res.autoAdjusted && res.usedModel) {
          $("apiModel").value = res.usedModel;
          state.apiConfig = {
            ...state.apiConfig,
            provider: testCfg.provider,
            baseUrl: testCfg.baseUrl,
            model: res.usedModel,
            apiKey: testCfg.apiKey,
            autoFallback: testCfg.autoFallback,
            modelSchemaVersion: "3.8-auto"
          };
          saveApiConfig();
          updateApiStatusIndicator();
        }
        box.className = "api-test-status ok";
        box.textContent = res.autoAdjusted
          ? `✓ 原模型不可用，已自動切換並啟用可用模型：${res.usedModel}（延遲 ${res.elapsedMs}ms）`
          : `✓ 連線成功！${res.usedModel} 正常運作（延遲 ${res.elapsedMs}ms）`;
      } catch (err) {
        box.className = "api-test-status err";
        box.textContent = `✕ 連線失敗：${err.message}`;
      } finally {
        btn.disabled = false;
      }
    });

    $("btnCopyPersonalLink").addEventListener("click", async () => {
      const key = $("apiKey").value.trim();
      if (!key) {
        showToast("請先貼上您的 API Key，再產生加密專屬書籤連結", "error");
        $("apiKey").focus();
        return;
      }
      if (!activePasscode || !SECURITY) {
        showToast("請先解鎖本人保險箱後再產生加密書籤", "error");
        return;
      }
      try {
        const provider = $("apiProvider").value;
        const model = $("apiModel").value.trim() || "models/gemini-3.8-flash";
        const baseUrl = $("apiBaseUrl").value.trim();
        const envelope = await SECURITY.encryptSecretPayload(
          { apiKey: key, provider, model, baseUrl },
          activePasscode
        );
        const originBase =
          window.location.origin === "null"
            ? window.location.href.split("#")[0]
            : window.location.origin + window.location.pathname;
        const vaultParam = encodeURIComponent(btoa(encodeURIComponent(envelope)));
        const personalUrl = `${originBase}#vault=${vaultParam}`;
        copyText(personalUrl, "已複製 AES-256 加密專屬書籤！需搭配您的本人密碼才能解密");
      } catch (err) {
        showToast(`產生加密書籤失敗：${err.message}`, "error");
      }
    });

    $("btnSaveApiSettings").addEventListener("click", async () => {
      state.apiConfig = {
        ...state.apiConfig,
        provider: $("apiProvider").value,
        baseUrl: $("apiBaseUrl").value.trim(),
        model: $("apiModel").value.trim() || "models/gemini-3.8-flash",
        apiKey: $("apiKey").value.trim(),
        autoFallback: $("apiAutoFallback").checked,
        modelSchemaVersion: "3.8-auto"
      };
      await saveApiConfig();
      updateApiStatusIndicator();
      closeModal("apiModal");
      showToast(`已啟用 ${state.apiConfig.model}，金鑰已透過 AES-256 加密存入本機保險箱`, "success");
    });

    $("btnClearApiKey").addEventListener("click", async () => {
      state.apiConfig.apiKey = "";
      $("apiKey").value = "";
      await saveApiConfig();
      updateApiStatusIndicator();
      showToast("已清除本機加密金鑰保險箱", "info");
    });

    // 安全中心與立即鎖定
    $("btnSecurityCenter").addEventListener("click", () => {
      $("secCurrentPass").value = "";
      $("secNewPass").value = "";
      $("secConfirmPass").value = "";
      $("newVerifierBox").classList.add("hidden");
      const modeDesc = SECURITY.hasWebCrypto() ? "AES-256-GCM（Web Crypto）" : "HMAC-SHA256 認證加密（本機模式）";
      const keyState = state.apiConfig.apiKey ? "已加密儲存於保險箱" : "尚未存放 API Key";
      $("vaultStatusText").textContent = `採用 ${modeDesc} · 金鑰狀態：${keyState} · 閒置 30 分鐘自動鎖定`;
      openModal("securityModal");
    });

    $("btnChangePasscode").addEventListener("click", async () => {
      const cur = $("secCurrentPass").value;
      const next = $("secNewPass").value;
      const confirm = $("secConfirmPass").value;
      if (!cur || !next) {
        showToast("請填寫目前密碼與新密碼", "error");
        return;
      }
      if (next.length < 6) {
        showToast("新密碼長度至少需 6 個字元", "error");
        return;
      }
      if (next !== confirm) {
        showToast("兩次輸入的新密碼不一致", "error");
        return;
      }

      const btn = $("btnChangePasscode");
      btn.disabled = true;
      btn.textContent = "正在重新加密保險箱…";
      try {
        const ok = await SECURITY.verifyPasscode(cur);
        if (!ok) {
          showToast("目前通行密碼不正確", "error");
          return;
        }
        const newVerifier = await SECURITY.createVerifierForPasscode(next);
        SECURITY.saveLocalVerifier(newVerifier);
        activePasscode = next;
        await saveApiConfig();

        $("newVerifierCode").value = JSON.stringify(newVerifier, null, 2);
        $("newVerifierBox").classList.remove("hidden");
        $("secCurrentPass").value = "";
        $("secNewPass").value = "";
        $("secConfirmPass").value = "";
        showToast("已變更本人密碼並重新加密金鑰保險箱！", "success");
      } catch (err) {
        showToast(`變更密碼失敗：${err.message}`, "error");
      } finally {
        btn.disabled = false;
        btn.textContent = "🔑 變更通行密碼並重新加密金鑰保險箱";
      }
    });

    $("btnCopyVerifier").addEventListener("click", () => {
      copyText($("newVerifierCode").value, "已複製新的驗證雜湊設定碼");
    });

    $("btnLockNow").addEventListener("click", () => lockApplication("已手動鎖定工作室並清除記憶體金鑰"));
    $("btnLockFromModal").addEventListener("click", () => {
      closeModal("securityModal");
      lockApplication("已手動鎖定工作室並清除記憶體金鑰");
    });

    $("btnPresets").addEventListener("click", () => {
      renderPresetsModal();
      openModal("presetsModal");
    });

    $("btnHistory").addEventListener("click", () => {
      renderHistoryModal();
      openModal("historyModal");
    });

    $("historyList").addEventListener("click", (e) => {
      const loadId = e.target.dataset.histLoad;
      const delId = e.target.dataset.histDel;
      if (loadId) {
        const found = state.history.find((h) => h.id === loadId);
        if (found) {
          state.order = Array.isArray(found.order) ? [...found.order] : [...DATA.GOLDEN_ORDER];
          state.outputFormat = found.outputFormat || "universal";
          state.mj = { ...state.mj, ...(found.mj || {}) };
          $("mjAr").value = state.mj.ar;
          $("mjVersion").value = state.mj.version;
          $("mjStylize").value = state.mj.stylize;
          $("mjStyleRaw").checked = Boolean(state.mj.styleRaw);
          document.querySelectorAll(".seg-btn").forEach((b) => {
            b.classList.toggle("active", b.dataset.format === state.outputFormat);
          });
          applyStructuredResult(
            {
              title: found.title,
              negative: found.negativePrompt,
              dimensions: found.dimensions
            },
            { toastMsg: `已載入歷史紀錄：${found.title}` }
          );
          closeModal("historyModal");
        }
      } else if (delId) {
        state.history = state.history.filter((h) => h.id !== delId);
        saveHistory();
        updateHistoryBadge();
        renderHistoryModal();
      }
    });

    $("btnClearHistory").addEventListener("click", () => {
      state.history = [];
      saveHistory();
      updateHistoryBadge();
      renderHistoryModal();
      showToast("已清空所有歷史紀錄", "info");
    });

    // 關閉 Modal 按鈕與點擊背景
    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.close));
    });
    document.querySelectorAll(".modal-backdrop").forEach((bg) => {
      bg.addEventListener("click", (e) => {
        if (e.target === bg) bg.classList.add("hidden");
      });
    });
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        document.querySelectorAll(".modal-backdrop").forEach((m) => m.classList.add("hidden"));
      }
    });
  }

  // ============================================================
  // 本人存取閘門控制、閒置自動鎖定與啟動初始化
  // ============================================================
  function resetIdleTimer() {
    if (!isUnlocked) return;
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      lockApplication("閒置超過 30 分鐘，已自動鎖定並保護您的 API 金鑰");
    }, IDLE_LOCK_MS);
  }

  function bindIdleWatchdog() {
    ["click", "keydown", "paste", "drop", "pointerdown"].forEach((evt) => {
      window.addEventListener(evt, resetIdleTimer, { passive: true });
    });
  }

  function lockApplication(reasonMsg = "") {
    isUnlocked = false;
    activePasscode = null;
    state.apiConfig.apiKey = "";
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
    document.querySelectorAll(".modal-backdrop").forEach((m) => m.classList.add("hidden"));
    $("appShell").classList.add("hidden");
    $("accessGate").classList.remove("hidden");
    $("gatePasscode").value = "";
    $("gatePasscode").type = "password";
    $("btnToggleGatePass").textContent = "顯示";
    $("gateError").classList.add("hidden");
    $("gatePasscode").focus();
    if (reasonMsg) showToast(reasonMsg, "info");
  }

  function showGateError(msg) {
    const errBox = $("gateError");
    errBox.textContent = msg;
    errBox.classList.remove("hidden");
  }

  function bindAccessGate() {
    $("btnToggleGatePass").addEventListener("click", () => {
      const inp = $("gatePasscode");
      const show = inp.type === "password";
      inp.type = show ? "text" : "password";
      $("btnToggleGatePass").textContent = show ? "隱藏" : "顯示";
    });

    $("gateForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const remaining = SECURITY.getLockoutRemainingMs();
      if (remaining > 0) {
        const sec = Math.ceil(remaining / 1000);
        showGateError(`錯誤次數過多，已暫時拒絕存取，請於 ${sec} 秒後再試。`);
        return;
      }

      const pass = $("gatePasscode").value;
      if (!pass) {
        showGateError("請輸入本人通行密碼。");
        return;
      }

      const btn = $("btnUnlockGate");
      btn.disabled = true;
      btn.textContent = "正在驗證身分與解密保險箱…";
      $("gateError").classList.add("hidden");

      try {
        const valid = await SECURITY.verifyPasscode(pass);
        if (!valid) {
          const { fails, waitSec } = SECURITY.recordFailedAttempt();
          const cooldownMsg = waitSec ? ` 已啟動安全冷卻 ${waitSec} 秒。` : "";
          showGateError(`拒絕訪問：通行密碼錯誤（累計 ${fails} 次），本系統僅限擁有者本人使用。${cooldownMsg}`);
          $("gatePasscode").select();
          return;
        }

        SECURITY.clearFailedAttempts();
        activePasscode = pass;
        isUnlocked = true;

        const loadedFromBookmark = await unlockVaultAndMigrate(pass);

        $("accessGate").classList.add("hidden");
        $("appShell").classList.remove("hidden");
        $("gatePasscode").value = "";

        if (!appInitialized) {
          bindEvents();
          bindIdleWatchdog();
          applyStructuredResult(DATA.SAMPLE_PRESETS[0]);
          appInitialized = true;
        }

        updateApiStatusIndicator();
        updateHistoryBadge();
        resetIdleTimer();

        if (loadedFromBookmark) {
          showToast(`驗證通過！已自動解密專屬書籤並啟用 ${state.apiConfig.model}`, "success");
        } else if (state.apiConfig.apiKey) {
          showToast(`驗證通過！已從加密保險箱載入您的 API 金鑰`, "success");
        } else {
          showToast("身分驗證通過，歡迎回來！", "success");
        }
      } catch (err) {
        showGateError(`驗證過程發生錯誤：${err.message}`);
      } finally {
        btn.disabled = false;
        btn.textContent = "🔓 驗證並解鎖工作室";
      }
    });
  }

  function init() {
    initTheme();
    captureUrlHashPayload();
    bindAccessGate();
    // 頁面初始保持鎖定狀態，焦點停在密碼欄位
    $("gatePasscode").focus();
  }

  document.addEventListener("DOMContentLoaded", init);
})();

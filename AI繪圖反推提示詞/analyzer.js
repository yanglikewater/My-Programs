/* ============================================================
 * PromptLens · 本地影像光學色票分析器 + Vision AI API 串接引擎
 * ============================================================ */

window.PromptLensAnalyzer = (() => {
  const STANDARD_RATIOS = [
    { label: "1:1", val: 1 },
    { label: "4:3", val: 4 / 3 },
    { label: "3:4", val: 3 / 4 },
    { label: "3:2", val: 3 / 2 },
    { label: "2:3", val: 2 / 3 },
    { label: "16:9", val: 16 / 9 },
    { label: "9:16", val: 9 / 16 },
    { label: "4:5", val: 4 / 5 },
    { label: "5:4", val: 5 / 4 },
    { label: "21:9", val: 21 / 9 }
  ];

  function nearestAspectRatio(w, h) {
    if (!w || !h) return "1:1";
    const ratio = w / h;
    let best = STANDARD_RATIOS[0];
    let minDiff = Math.abs(ratio - best.val);
    for (const r of STANDARD_RATIOS) {
      const diff = Math.abs(ratio - r.val);
      if (diff < minDiff) {
        minDiff = diff;
        best = r;
      }
    }
    return best.label;
  }

  function rgbToHex(r, g, b) {
    return (
      "#" +
      [r, g, b]
        .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"))
        .join("")
        .toUpperCase()
    );
  }

  function rgbToHsl(r, g, b) {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const l = (max + min) / 2;
    let h = 0;
    let s = 0;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      switch (max) {
        case rn:
          h = (gn - bn) / d + (gn < bn ? 6 : 0);
          break;
        case gn:
          h = (bn - rn) / d + 2;
          break;
        case bn:
          h = (rn - gn) / d + 4;
          break;
      }
      h *= 60;
    }
    return { h, s, l };
  }

  // 簡易 K-means 主色色票提取（k = 5）
  function extractDominantColors(pixels, k = 5) {
    if (!pixels.length) return [];
    const step = Math.max(1, Math.floor(pixels.length / k));
    let centroids = [];
    for (let i = 0; i < k; i++) {
      const p = pixels[Math.min(i * step, pixels.length - 1)];
      centroids.push([p[0], p[1], p[2]]);
    }

    let counts = new Array(k).fill(0);
    for (let iter = 0; iter < 8; iter++) {
      const sums = Array.from({ length: k }, () => [0, 0, 0]);
      counts = new Array(k).fill(0);
      for (const p of pixels) {
        let bestIdx = 0;
        let bestDist = Infinity;
        for (let c = 0; c < k; c++) {
          const dr = p[0] - centroids[c][0];
          const dg = p[1] - centroids[c][1];
          const db = p[2] - centroids[c][2];
          const d = dr * dr + dg * dg + db * db;
          if (d < bestDist) {
            bestDist = d;
            bestIdx = c;
          }
        }
        sums[bestIdx][0] += p[0];
        sums[bestIdx][1] += p[1];
        sums[bestIdx][2] += p[2];
        counts[bestIdx]++;
      }
      for (let c = 0; c < k; c++) {
        if (counts[c] > 0) {
          centroids[c] = [
            sums[c][0] / counts[c],
            sums[c][1] / counts[c],
            sums[c][2] / counts[c]
          ];
        }
      }
    }

    const total = counts.reduce((a, b) => a + b, 0) || 1;
    return centroids
      .map((c, idx) => ({
        r: Math.round(c[0]),
        g: Math.round(c[1]),
        b: Math.round(c[2]),
        hex: rgbToHex(c[0], c[1], c[2]),
        ratio: counts[idx] / total
      }))
      .sort((a, b) => b.ratio - a.ratio);
  }

  // 本地 Canvas 光學與色彩分析
  function analyzeImageLocally(imgEl) {
    const natW = imgEl.naturalWidth || imgEl.width;
    const natH = imgEl.naturalHeight || imgEl.height;
    const aspectRatio = nearestAspectRatio(natW, natH);

    const maxSide = 140;
    const scale = Math.min(1, maxSide / Math.max(natW, natH));
    const cw = Math.max(16, Math.round(natW * scale));
    const ch = Math.max(16, Math.round(natH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(imgEl, 0, 0, cw, ch);

    const { data } = ctx.getImageData(0, 0, cw, ch);
    const pixels = [];
    let sumLuma = 0;
    let sumLumaSq = 0;
    let sumSat = 0;
    let warmCount = 0;
    let coolCount = 0;
    let totalCount = 0;

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3];
      if (a < 128) continue;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      const { h, s } = rgbToHsl(r, g, b);

      sumLuma += luma;
      sumLumaSq += luma * luma;
      sumSat += s;
      totalCount++;

      if (s > 0.14) {
        if (h <= 70 || h >= 315) warmCount++;
        else if (h >= 150 && h <= 275) coolCount++;
      }

      if (totalCount % 3 === 0) {
        pixels.push([r, g, b]);
      }
    }

    const n = Math.max(1, totalCount);
    const avgLuma = sumLuma / n;
    const variance = Math.max(0, sumLumaSq / n - avgLuma * avgLuma);
    const stdContrast = Math.sqrt(variance);
    const avgSat = sumSat / n;
    const palette = extractDominantColors(pixels, 5);

    // 判斷光影與色調標籤
    let brightnessZh = "均衡自然光";
    let brightnessEn = "balanced natural lighting";
    if (avgLuma < 85) {
      brightnessZh = "暗調低鍵 (Low-key)";
      brightnessEn = "moody low-key dark lighting, deep shadows";
    } else if (avgLuma > 175) {
      brightnessZh = "明亮高鍵 (High-key)";
      brightnessEn = "bright high-key airy lighting, luminous highlights";
    }

    let contrastZh = "適中層次";
    let contrastEn = "balanced tonal contrast";
    if (stdContrast > 68) {
      contrastZh = "強烈明暗對比";
      contrastEn = "dramatic high-contrast chiaroscuro lighting";
    } else if (stdContrast < 38) {
      contrastZh = "柔和低對比";
      contrastEn = "soft diffused low-contrast atmosphere";
    }

    let saturationZh = "自然飽和度";
    let saturationEn = "natural color rendition";
    if (avgSat < 0.08) {
      saturationZh = "黑白 / 單色調";
      saturationEn = "monochrome black and white color palette";
    } else if (avgSat < 0.24) {
      saturationZh = "低飽和莫蘭迪 / 膠片感";
      saturationEn = "muted desaturated Morandi-like tones";
    } else if (avgSat > 0.48) {
      saturationZh = "高飽和鮮豔色彩";
      saturationEn = "rich vibrant high-saturation color palette";
    }

    let tempZh = "中性平衡色溫";
    let tempEn = "neutral balanced color temperature";
    const chromTotal = warmCount + coolCount;
    if (avgSat < 0.08) {
      tempZh = "無彩色單色";
      tempEn = "achromatic monochrome tones";
    } else if (chromTotal > 0) {
      const warmRatio = warmCount / chromTotal;
      const coolRatio = coolCount / chromTotal;
      if (warmRatio > 0.3 && coolRatio > 0.3) {
        tempZh = "冷暖雙色對比（如青橙）";
        tempEn = "cinematic warm and cool complementary color contrast";
      } else if (warmRatio >= 0.65) {
        tempZh = "暖色調（金橙 / 琥珀）";
        tempEn = "warm golden amber color palette";
      } else if (coolRatio >= 0.65) {
        tempZh = "冷色調（青藍 / 冰冷）";
        tempEn = "cool atmospheric cyan and blue color palette";
      }
    }

    const suggestedLightingEn = [brightnessEn, contrastEn, tempEn, saturationEn].join(", ");
    const suggestedLightingZh = `${brightnessZh}、${contrastZh}、${tempZh}、${saturationZh}`;

    // 生成輕量縮圖供歷史紀錄儲存
    const thumbCanvas = document.createElement("canvas");
    const tScale = Math.min(1, 240 / Math.max(natW, natH));
    thumbCanvas.width = Math.max(24, Math.round(natW * tScale));
    thumbCanvas.height = Math.max(24, Math.round(natH * tScale));
    thumbCanvas.getContext("2d").drawImage(imgEl, 0, 0, thumbCanvas.width, thumbCanvas.height);
    const thumbnailUrl = thumbCanvas.toDataURL("image/jpeg", 0.72);

    return {
      width: natW,
      height: natH,
      aspectRatio,
      palette,
      metrics: {
        tempZh,
        brightnessZh,
        saturationZh,
        contrastZh
      },
      suggestedLightingEn,
      suggestedLightingZh,
      thumbnailUrl
    };
  }

  // 壓縮圖片並轉換成 Base64（不含 prefix）與完整 Data URL，降低 API Token 消耗
  function prepareImageForApi(imgEl, maxEdge = 1280) {
    const natW = imgEl.naturalWidth || imgEl.width;
    const natH = imgEl.naturalHeight || imgEl.height;
    const scale = Math.min(1, maxEdge / Math.max(natW, natH));
    const w = Math.max(32, Math.round(natW * scale));
    const h = Math.max(32, Math.round(natH * scale));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(imgEl, 0, 0, w, h);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.86);
    const base64 = dataUrl.split(",")[1];
    return { dataUrl, base64, mimeType: "image/jpeg" };
  }

  // 容錯 JSON 與文字結構解析（同時支援 API 回傳與外部貼上結果）
  function parseAiResponseText(rawText) {
    if (!rawText || typeof rawText !== "string") {
      throw new Error("回傳內容為空，無法解析。");
    }

    let cleaned = rawText.trim();
    // 剝除 ```json ... ``` 圍欄
    const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced && fenced[1]) {
      cleaned = fenced[1].trim();
    }

    // 嘗試抓取第一個 { ... } 區塊
    const firstBrace = cleaned.indexOf("{");
    const lastBrace = cleaned.lastIndexOf("}");
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const candidate = cleaned.slice(firstBrace, lastBrace + 1);
      try {
        const parsed = JSON.parse(candidate);
        return normalizeParsedResult(parsed);
      } catch (_) {
        // 繼續嘗試下方純文字解析
      }
    }

    // 純文字關鍵字區塊容錯解析（支援使用者從聊天視窗貼入五大面向文字）
    const fallback = parsePlainTextFallback(rawText);
    if (fallback) return fallback;

    throw new Error("無法識別 JSON 或五大面向文字格式，請確認貼上的內容完整。");
  }

  function normalizeDimValue(val) {
    if (!val) return { en: "", zh: "", notes: [] };
    if (typeof val === "string") {
      return { en: val.trim(), zh: "", notes: [] };
    }
    return {
      en: String(val.en || val.english || val.prompt || "").trim(),
      zh: String(val.zh || val.chinese || val.description || "").trim(),
      notes: Array.isArray(val.notes) ? val.notes.map((n) => String(n).trim()).filter(Boolean) : []
    };
  }

  function normalizeParsedResult(obj) {
    const src = obj.dimensions && typeof obj.dimensions === "object" ? obj.dimensions : obj;
    return {
      title: String(obj.title || "AI 視覺反推結果").trim(),
      aspectRatio: obj.aspectRatio ? String(obj.aspectRatio).trim() : "",
      negative: String(obj.negative || obj.negativePrompt || obj.negative_prompt || "").trim(),
      dimensions: {
        style: normalizeDimValue(src.style || src.styleAndMedium),
        subject: normalizeDimValue(src.subject || src.coreSubject),
        environment: normalizeDimValue(src.environment || src.background || src.environmentAndBackground),
        lighting: normalizeDimValue(src.lighting || src.lightingAndColor),
        composition: normalizeDimValue(src.composition || src.camera || src.compositionAndCamera)
      }
    };
  }

  function parsePlainTextFallback(text) {
    const keyPatterns = [
      { id: "style", regex: /(?:風格|媒材|Style\s*&?\s*Medium)/i },
      { id: "subject", regex: /(?:核心主體|主體|Subject)/i },
      { id: "environment", regex: /(?:環境|背景|Environment)/i },
      { id: "lighting", regex: /(?:光影|色彩|Lighting)/i },
      { id: "composition", regex: /(?:構圖|鏡頭|Composition|Camera)/i }
    ];

    const lines = text.split(/\r?\n/);
    const buckets = { style: [], subject: [], environment: [], lighting: [], composition: [] };
    let currentKey = null;

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;

      let matchedHeading = false;
      for (const kp of keyPatterns) {
        if (kp.regex.test(line) && (line.includes(":") || line.includes("：") || /^[#\d•\-*【\[]/.test(line))) {
          currentKey = kp.id;
          const afterColon = line.replace(/^.*?[:：]\s*/, "").trim();
          if (afterColon && !kp.regex.test(afterColon)) {
            buckets[currentKey].push(afterColon);
          }
          matchedHeading = true;
          break;
        }
      }

      if (!matchedHeading && currentKey) {
        buckets[currentKey].push(line.replace(/^[-•*]\s*/, ""));
      }
    }

    const hasAny = Object.values(buckets).some((arr) => arr.length > 0);
    if (!hasAny) return null;

    const resultDims = {};
    for (const id of Object.keys(buckets)) {
      const joined = buckets[id].join(" ").trim();
      // 嘗試分離中英文
      const hasAscii = /[a-zA-Z]{4,}/.test(joined);
      const hasCjk = /[\u4e00-\u9fff]/.test(joined);
      resultDims[id] = {
        en: hasAscii ? joined : "",
        zh: hasCjk ? joined : "",
        notes: []
      };
    }

    return {
      title: "外部文字匯入拆解",
      aspectRatio: "",
      negative: "",
      dimensions: resultDims
    };
  }

  const DEFAULT_GEMINI_MODEL = "models/gemini-3.8-flash";
  const STATIC_FALLBACK_GEMINI_MODELS = [
    "models/gemini-3.8-flash",
    "models/gemini-flash-latest",
    "models/gemini-pro-latest",
    "models/gemini-3-flash-preview",
    "models/gemini-3-pro-preview",
    "models/gemini-2.5-pro"
  ];

  // 快取同一 API Key 的線上可用模型列表，避免每次請求重複查詢
  const availableModelsCache = new Map();

  function normalizeGeminiModelPath(model) {
    const cleaned = String(model || DEFAULT_GEMINI_MODEL).trim().replace(/^\/+/, "");
    return cleaned.startsWith("models/") ? cleaned : `models/${cleaned}`;
  }

  function isGemini3Model(modelPath) {
    return /models\/gemini-(?:3|4)(?:\.|-|$)/i.test(modelPath);
  }

  function resolveThinkingLevel(detailLevel, fallback = "MEDIUM") {
    const map = {
      concise: "LOW",
      balanced: "MEDIUM",
      ultra: "HIGH"
    };
    return map[detailLevel] || fallback;
  }

  // 依據視覺理解與世代新舊對可用模型做優先排序
  function scoreGeminiModel(modelPath) {
    const m = modelPath.toLowerCase();
    if (m === "models/gemini-3.8-flash") return 1000;
    if (/^models\/gemini-3\.8-pro/.test(m)) return 960;
    if (/^models\/gemini-3\.8-flash/.test(m)) return 940;
    const verMatch = m.match(/^models\/gemini-(\d+)(?:\.(\d+))?/);
    let score = 100;
    if (verMatch) {
      const major = parseInt(verMatch[1], 10) || 0;
      const minor = parseInt(verMatch[2] || "0", 10) || 0;
      score = major * 200 + minor * 20;
    }
    if (m.includes("flash-latest")) score = Math.max(score, 820);
    else if (m.includes("pro-latest")) score = Math.max(score, 810);
    else if (m.includes("flash")) score += 15;
    else if (m.includes("pro")) score += 10;

    if (m.includes("lite")) score -= 25;
    if (m.includes("preview") || m.includes("exp")) score -= 8;
    return score;
  }

  function isUsableVisionGeminiModel(entry) {
    const name = String(entry?.name || "");
    const methods = Array.isArray(entry?.supportedGenerationMethods) ? entry.supportedGenerationMethods : [];
    if (!methods.includes("generateContent")) return false;
    if (!/^models\/gemini-/i.test(name)) return false;
    // 排除語音、生圖、生影片、嵌入、純推理非視覺或特定專用變體
    if (/(tts|audio|live|image-generation|imagen|veo|embedding|aqa|robotics|computer-use|cyber|nano|vision-only)/i.test(name)) {
      return false;
    }
    return true;
  }

  // 即時查詢此 API Key 目前實際可用的 Gemini 模型清單
  async function listAvailableGeminiModels(apiKey, { forceRefresh = false } = {}) {
    if (!apiKey) return [];
    if (!forceRefresh && availableModelsCache.has(apiKey)) {
      return availableModelsCache.get(apiKey);
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models?pageSize=100&key=${encodeURIComponent(
      apiKey
    )}`;
    const res = await fetch(endpoint, { method: "GET" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error?.message || `無法查詢可用模型清單 (HTTP ${res.status})`);
    }

    const list = (data.models || [])
      .filter(isUsableVisionGeminiModel)
      .map((m) => ({
        name: normalizeGeminiModelPath(m.name),
        displayName: m.displayName || m.name,
        score: scoreGeminiModel(normalizeGeminiModelPath(m.name))
      }))
      .sort((a, b) => b.score - a.score);

    availableModelsCache.set(apiKey, list);
    return list;
  }

  async function callGeminiRequest({ modelPath, apiKey, parts, generationConfig }) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/${modelPath}:generateContent?key=${encodeURIComponent(
      apiKey
    )}`;

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts }],
        generationConfig
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data?.error?.message || `Gemini API 錯誤 (HTTP ${res.status})`);
      err.status = res.status;
      throw err;
    }
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("\n") || "";
    return { text, usedModel: modelPath };
  }

  async function callGeminiSingle({ model, apiKey, parts, temperature = 0.35, thinkingLevel = "MEDIUM", jsonMode = true }) {
    const modelPath = normalizeGeminiModelPath(model);
    const generationConfig = {};

    if (isGemini3Model(modelPath)) {
      const safeLevel = ["LOW", "MEDIUM", "HIGH"].includes(String(thinkingLevel).toUpperCase())
        ? String(thinkingLevel).toUpperCase()
        : "MEDIUM";
      generationConfig.thinkingConfig = { thinkingLevel: safeLevel };
    } else {
      generationConfig.temperature = temperature;
    }
    if (jsonMode) generationConfig.responseMimeType = "application/json";

    try {
      return await callGeminiRequest({ modelPath, apiKey, parts, generationConfig });
    } catch (err) {
      // 若該模型不接受 thinkingConfig 或 temperature 等參數（HTTP 400），以最精簡設定自動重試同模型一次
      const isParamMismatch =
        err.status === 400 &&
        /(thinking|temperature|generationConfig|unknown name|invalid argument)/i.test(err.message || "");
      if (!isParamMismatch) throw err;
      const minimalConfig = jsonMode ? { responseMimeType: "application/json" } : {};
      return await callGeminiRequest({ modelPath, apiKey, parts, generationConfig: minimalConfig });
    }
  }

  function isInvalidApiKeyError(err) {
    const msg = String(err?.message || "");
    return /API key not valid|API_KEY_INVALID|invalid api key|PERMISSION_DENIED/i.test(msg);
  }

  async function callGeminiWithFallback({
    model,
    apiKey,
    parts,
    temperature = 0.35,
    thinkingLevel = "MEDIUM",
    jsonMode = true,
    autoFallback = true
  }) {
    const primaryModel = normalizeGeminiModelPath(model || DEFAULT_GEMINI_MODEL);
    let primaryErr = null;

    try {
      const res = await callGeminiSingle({
        model: primaryModel,
        apiKey,
        parts,
        temperature,
        thinkingLevel,
        jsonMode
      });
      return { ...res, fallbackUsed: false, autoAdjusted: false };
    } catch (err) {
      primaryErr = err;
      // 若是 API Key 本身無效或關閉自動備援，直接回報錯誤
      if (!autoFallback || isInvalidApiKeyError(err)) {
        throw err;
      }
    }

    // 主模型不可用時，先即時向 Google API 查詢「此金鑰真正可用的模型列表」
    const candidates = [];
    const seen = new Set([primaryModel]);

    // 若錯誤訊息直接提示建議的新模型名稱（例如 models/gemini-3.8-flash），最優先加入
    const suggestedMatch = String(primaryErr?.message || "").match(/models\/gemini-[a-z0-9._-]+/gi);
    if (suggestedMatch) {
      for (const m of suggestedMatch) {
        const norm = normalizeGeminiModelPath(m);
        if (!seen.has(norm) && !/no longer available/i.test(m)) {
          seen.add(norm);
          candidates.push(norm);
        }
      }
    }

    try {
      const liveModels = await listAvailableGeminiModels(apiKey, { forceRefresh: true });
      for (const item of liveModels) {
        if (!seen.has(item.name)) {
          seen.add(item.name);
          candidates.push(item.name);
        }
      }
    } catch (_) {
      // 若模型查詢端點也受限，退回靜態新世代候選名單（不含已停用的 gemini-2.5-flash）
      for (const m of STATIC_FALLBACK_GEMINI_MODELS) {
        if (!seen.has(m)) {
          seen.add(m);
          candidates.push(m);
        }
      }
    }

    let lastErr = primaryErr;
    const maxAttempts = Math.min(candidates.length, 5);
    for (let i = 0; i < maxAttempts; i++) {
      const candidate = candidates[i];
      try {
        const res = await callGeminiSingle({
          model: candidate,
          apiKey,
          parts,
          temperature,
          thinkingLevel,
          jsonMode
        });
        return {
          ...res,
          fallbackUsed: true,
          autoAdjusted: true,
          previousModel: primaryModel,
          primaryError: primaryErr.message
        };
      } catch (err) {
        lastErr = err;
        if (isInvalidApiKeyError(err)) throw err;
      }
    }

    throw new Error(
      `已嘗試 ${primaryModel} 及 ${maxAttempts} 個自動備援模型皆無法使用。最後錯誤：${lastErr.message}`
    );
  }

  // 測試 API 金鑰與模型連線狀態
  async function testApiConnection(config) {
    const start = performance.now();
    const { provider, apiKey, model, baseUrl, autoFallback = true } = config;
    if (provider !== "compatible" && !apiKey) {
      throw new Error("請先輸入 API Key 再進行測試。");
    }

    if (provider === "gemini") {
      const res = await callGeminiWithFallback({
        model: model || DEFAULT_GEMINI_MODEL,
        apiKey,
        parts: [{ text: "Reply with only OK." }],
        temperature: 0,
        thinkingLevel: "LOW",
        jsonMode: false,
        autoFallback
      });
      return {
        usedModel: res.usedModel,
        fallbackUsed: res.fallbackUsed,
        autoAdjusted: res.autoAdjusted,
        previousModel: res.previousModel,
        elapsedMs: Math.round(performance.now() - start)
      };
    }

    const endpointBase =
      provider === "openai"
        ? "https://api.openai.com/v1"
        : (baseUrl || "https://openrouter.ai/api/v1").replace(/\/+$/, "");
    const targetModel = (model || (provider === "openai" ? "gpt-4o" : "google/gemini-3.8-flash")).trim();

    const headers = { "Content-Type": "application/json" };
    if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;

    const res = await fetch(`${endpointBase}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: targetModel,
        max_tokens: 8,
        messages: [{ role: "user", content: "Reply with only OK." }]
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error?.message || `連線失敗 (HTTP ${res.status})`);
    }
    return {
      usedModel: targetModel,
      fallbackUsed: false,
      autoAdjusted: false,
      elapsedMs: Math.round(performance.now() - start)
    };
  }

  // 呼叫 Vision AI API 執行圖片反推
  async function analyzeImageWithAI({ imgEl, config, detailLevel, targetEngine }) {
    const start = performance.now();
    const { provider, apiKey, model, baseUrl, autoFallback = true } = config;
    if (provider !== "compatible" && !apiKey) {
      throw new Error("尚未填寫 API Key，請先點擊右上角「設定 Gemini API」。");
    }

    const prepared = prepareImageForApi(imgEl, 1280);
    const systemPrompt = window.PROMPT_LENS_DATA.buildVisionInstruction({
      detailLevel,
      targetEngine
    });

    if (provider === "gemini") {
      const res = await callGeminiWithFallback({
        model: model || DEFAULT_GEMINI_MODEL,
        apiKey,
        parts: [
          { text: systemPrompt },
          {
            inline_data: {
              mime_type: prepared.mimeType,
              data: prepared.base64
            }
          }
        ],
        temperature: 0.35,
        thinkingLevel: resolveThinkingLevel(detailLevel, "MEDIUM"),
        jsonMode: true,
        autoFallback
      });

      const parsed = parseAiResponseText(res.text);
      parsed.meta = {
        usedModel: res.usedModel,
        fallbackUsed: res.fallbackUsed,
        autoAdjusted: res.autoAdjusted,
        previousModel: res.previousModel,
        elapsedMs: Math.round(performance.now() - start)
      };
      return parsed;
    }

    // OpenAI 或 OpenAI 相容端點
    const endpointBase =
      provider === "openai"
        ? "https://api.openai.com/v1"
        : (baseUrl || "https://openrouter.ai/api/v1").replace(/\/+$/, "");
    const targetModel = (model || (provider === "openai" ? "gpt-4o" : "google/gemini-3.8-flash")).trim();

    const headers = { "Content-Type": "application/json" };
    if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;

    const res = await fetch(`${endpointBase}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: targetModel,
        temperature: 0.35,
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: [
              { type: "text", text: "請依據五大核心面向拆解這張圖片並回傳合法 JSON。" },
              { type: "image_url", image_url: { url: prepared.dataUrl } }
            ]
          }
        ]
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `API 請求失敗 (HTTP ${res.status})`;
      throw new Error(msg);
    }

    const text = data?.choices?.[0]?.message?.content || "";
    const parsed = parseAiResponseText(text);
    parsed.meta = {
      usedModel: targetModel,
      fallbackUsed: false,
      autoAdjusted: false,
      elapsedMs: Math.round(performance.now() - start)
    };
    return parsed;
  }

  // 呼叫 AI 進行單一面向「局部元素微調替換」
  async function remixDimensionWithAI({ config, targetDimId, instruction, currentDimensions }) {
    const { provider, apiKey, model, baseUrl, autoFallback = true } = config;
    if (provider !== "compatible" && !apiKey) {
      throw new Error("需要設定 API Key 才能使用 AI 局部改寫。");
    }

    const dimMeta = window.PROMPT_LENS_DATA.DIMENSIONS[targetDimId];
    const contextSummary = Object.entries(currentDimensions)
      .map(([k, v]) => `- ${k}: ${v.en || "(空)"}`)
      .join("\n");

    const prompt = `你是一位 AI 繪圖提示詞微調專家。使用者保留了整張圖的五大面向架構，現在只想「局部修改」其中一個面向：【${dimMeta.name} (${dimMeta.enName})】。

目前五大面向內容：
${contextSummary}

使用者的局部修改需求：
「${instruction}」

請只針對「${targetDimId}」這個面向產出更新後的英文 Prompt 片段、繁體中文對照說明與重點 notes（2~3個簡短標籤），確保語氣和其餘四個面向銜接自然、不重複描述其他面向的元素。
只回傳嚴格合法的 JSON：
{
  "en": "更新後的英文片段",
  "zh": "更新後的繁體中文說明",
  "notes": ["重點1", "重點2"]
}`;

    if (provider === "gemini") {
      const res = await callGeminiWithFallback({
        model: model || DEFAULT_GEMINI_MODEL,
        apiKey,
        parts: [{ text: prompt }],
        temperature: 0.45,
        thinkingLevel: "LOW",
        jsonMode: true,
        autoFallback
      });
      const parsed = JSON.parse(res.text.replace(/```(?:json)?|```/gi, "").trim());
      const normalized = normalizeDimValue(parsed);
      normalized.meta = { usedModel: res.usedModel, autoAdjusted: res.autoAdjusted };
      return normalized;
    }

    const endpointBase =
      provider === "openai"
        ? "https://api.openai.com/v1"
        : (baseUrl || "https://openrouter.ai/api/v1").replace(/\/+$/, "");
    const targetModel = (model || (provider === "openai" ? "gpt-4o" : "google/gemini-3.8-flash")).trim();

    const headers = { "Content-Type": "application/json" };
    if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;

    const res = await fetch(`${endpointBase}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: targetModel,
        temperature: 0.45,
        messages: [{ role: "user", content: prompt }]
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data?.error?.message || `API 請求失敗 (${res.status})`);
    const text = data?.choices?.[0]?.message?.content || "";
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const cleaned = fenced ? fenced[1].trim() : text.trim();
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    const parsed = JSON.parse(cleaned.slice(start, end + 1));
    const normalized = normalizeDimValue(parsed);
    normalized.meta = { usedModel: targetModel, autoAdjusted: false };
    return normalized;
  }

  return {
    DEFAULT_GEMINI_MODEL,
    normalizeGeminiModelPath,
    isGemini3Model,
    listAvailableGeminiModels,
    analyzeImageLocally,
    parseAiResponseText,
    testApiConnection,
    analyzeImageWithAI,
    remixDimensionWithAI
  };
})();

/**
 * ai-classifier.js
 * 文王六爻「占卜類型」AI 自動生成引擎
 * - 根據使用者輸入的「問題」自動語意判讀並生成簡潔精準的占卜類型（用於歸檔檔名 [日期]_文王六爻_[占卜類型].md）
 * - 雙層智慧架構：
 *   1. 若已選填個人 Gemini API Key（存於本機 localStorage，不上傳至伺服器）：呼叫 Gemini API 精準生成 2~6 字繁中類型標籤
 *   2. 未設定 API Key 或離線／逾時時：即時啟用內建多維加權語意分類引擎（涵蓋 26 種常見台灣文王卦問事細類），零延遲、永不失敗
 */
(function (global) {
  'use strict';

  const STORAGE_AI_KEY = 'wenwang_gua_ai_cfg_v1';
  const DEFAULT_MODEL = 'gemini-2.5-flash';

  // 內建 26 種精細文王卦問事語意分類規則（依權重計分，細類優先於大類）
  const SEMANTIC_RULES = [
    {
      label: '轉職求職',
      strong: /(轉職|換工作|跳槽|求職|應徵|履歷|面試|錄取|離職|找工作|offer|新職缺|職缺)/i,
      weak: /(新公司|待業|就職|報到)/i
    },
    {
      label: '升遷加薪',
      strong: /(升遷|升官|加薪|調薪|績效|考績|晉升|升職|獎金|年終)/i,
      weak: /(主管|考核|調職|職等)/i
    },
    {
      label: '創業合夥',
      strong: /(創業|開店|合夥|股東|加盟|自立門戶|公司設立|副業|接案)/i,
      weak: /(生意|客源|營運|營收|業績)/i
    },
    {
      label: '專案合作',
      strong: /(合作|簽約|合約|專案|談判|投標|標案|代理|經銷|訂單|客戶簽)/i,
      weak: /(廠商|夥伴|業務|提案|開發)/i
    },
    {
      label: '感情復合',
      strong: /(復合|複合|挽回|前任|前男友|前女友|分手後|回頭|重修舊好)/i,
      weak: /(舊情|斷聯|冷戰)/i
    },
    {
      label: '婚姻配偶',
      strong: /(結婚|婚姻|婚事|求婚|離婚|外遇|劈腿|第三者|配偶|老公|老婆|夫妻|婆媳)/i,
      weak: /(婚期|另一半|婚紗|登記)/i
    },
    {
      label: '感情發展',
      strong: /(感情|愛情|對象|曖昧|桃花|交往|追求|告白|暗戀|脫單|相親|戀愛|正緣|男友|女友)/i,
      weak: /(喜歡|心意|關係|緣分|互動)/i
    },
    {
      label: '股票投資',
      strong: /(股票|股市|台股|美股|ETF|基金|期貨|虛擬幣|加密貨幣|比特幣|外匯|投資|進場|賣出|解套|漲跌)/i,
      weak: /(獲利|虧損|報酬|行情|買進)/i
    },
    {
      label: '債務資金',
      strong: /(借錢|討債|欠款|欠債|還款|貸款|房貸|信貸|融資|資金周轉|周轉|催收|呆帳)/i,
      weak: /(借款|資金|還錢|債務)/i
    },
    {
      label: '財運求財',
      strong: /(財運|求財|偏財|正財|發財|賺錢|彩券|樂透|中獎|生意財|進帳|理財|財務)/i,
      weak: /(金錢|收入|利潤|收益|破財)/i
    },
    {
      label: '房產買賣',
      strong: /(買房|賣房|購屋|置產|房地產|建案|仲介|成交|售屋|土地買賣|預售屋)/i,
      weak: /(房子|屋況|出價|議價)/i
    },
    {
      label: '租屋搬家',
      strong: /(租屋|租房|搬家|搬遷|換租|房東|租約|店面承租)/i,
      weak: /(居住|新居|社區)/i
    },
    {
      label: '家宅風水',
      strong: /(風水|陽宅|陰宅|祖墳|家宅|入宅|裝潢|動土|方位|煞氣|家運)/i,
      weak: /(住宅|宅運|祖先)/i
    },
    {
      label: '考試上榜',
      strong: /(考試|國考|高普考|公職|證照|檢定|上榜|放榜|錄取榜|指考|學測|統測|會考|托福|雅思|多益)/i,
      weak: /(考運|筆試|口試|成績|及格|通過)/i
    },
    {
      label: '升學留學',
      strong: /(升學|留學|研究所|推甄|申請學校|交換學生|博士|碩士|論文|畢業|學業|科系)/i,
      weak: /(學校|讀書|進修|教授)/i
    },
    {
      label: '手術療養',
      strong: /(手術|開刀|化療|住院|術後|療程|康復|復健)/i,
      weak: /(醫師|主治|醫院|治療)/i
    },
    {
      label: '求醫問病',
      strong: /(生病|疾病|健康|就醫|看診|看病|病情|症狀|身體|腫瘤|確診|醫藥|中醫|西醫|名醫|恢復)/i,
      weak: /(不舒服|疼痛|檢查|報告|體檢)/i
    },
    {
      label: '孕產子女',
      strong: /(懷孕|備孕|求子|生產|胎兒|產檢|試管|子女|小孩|孩子|教養)/i,
      weak: /(寶寶|孕期|生育)/i
    },
    {
      label: '官司訴訟',
      strong: /(官司|訴訟|告人|被告|法院|開庭|判決|勝訴|敗訴|律師|調解|和解|法律糾紛|提告)/i,
      weak: /(糾紛|爭議|賠償|存證信函)/i
    },
    {
      label: '失物尋人',
      strong: /(失物|遺失|東西不見|弄丟|找東西|找不到|尋人|失聯|走失|寵物走失)/i,
      weak: /(不見了|下落|尋回)/i
    },
    {
      label: '出行旅遊',
      strong: /(出國|旅遊|旅行|出差|遠行|移民|打工度假|外派|簽證|行程|航班)/i,
      weak: /(交通|平安|出發|海外)/i
    },
    {
      label: '人際貴人',
      strong: /(人際|貴人|小人|同事|朋友|長輩|上司|主管關係|社交|是非|口舌)/i,
      weak: /(相處|幫忙|支援|推薦)/i
    },
    {
      label: '寵物健康',
      strong: /(寵物|毛孩|狗狗|貓咪|小狗|小貓|獸醫)/i,
      weak: /(飼養|愛犬|愛貓)/i
    },
    {
      label: '事業運勢',
      strong: /(事業|工作運|職場|前途|發展|職涯|工作狀況)/i,
      weak: /(公司|業務|部門|職場)/i
    }
  ];

  // 快取已判定結果（key = engine:question）
  const cache = new Map();

  function loadConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_AI_KEY);
      if (!raw) return { geminiApiKey: '', model: DEFAULT_MODEL };
      const parsed = JSON.parse(raw);
      return {
        geminiApiKey: (parsed.geminiApiKey || '').trim(),
        model: (parsed.model || DEFAULT_MODEL).trim() || DEFAULT_MODEL
      };
    } catch (_) {
      return { geminiApiKey: '', model: DEFAULT_MODEL };
    }
  }

  function saveConfig(partial) {
    const next = { ...loadConfig(), ...partial };
    try {
      localStorage.setItem(STORAGE_AI_KEY, JSON.stringify(next));
    } catch (_) {
      // ignore storage quota
    }
    cache.clear();
    return next;
  }

  function hasGeminiKey(cfg = loadConfig()) {
    return Boolean(cfg.geminiApiKey && cfg.geminiApiKey.length >= 10);
  }

  /**
   * 清理標籤，確保完全合法用於 [日期]_文王六爻_[占卜類型].md 檔名
   */
  function sanitizeLabel(raw) {
    const cleaned = String(raw || '')
      .replace(/[\r\n\t]+/g, '')
      .replace(/^(占卜類型|類型|標籤|分類)[：:\s]*/i, '')
      .replace(/[「」『』【】《》"'`()（）\[\].,。，、：:;!?！？\\/:*?"<>|\s]+/g, '')
      .slice(0, 10);
    return cleaned || '綜合運勢';
  }

  /**
   * 本地多維加權語意分類器（即時、零延遲、無須金鑰）
   */
  function classifyLocal(question) {
    const q = String(question || '').trim();
    if (!q) {
      return {
        label: '綜合運勢',
        source: 'default',
        sourceLabel: '尚未填寫問題（預設）'
      };
    }

    let bestLabel = null;
    let bestScore = 0;

    for (const rule of SEMANTIC_RULES) {
      let score = 0;
      const strongMatches = q.match(new RegExp(rule.strong.source, 'gi'));
      if (strongMatches) score += strongMatches.length * 4;
      if (rule.weak) {
        const weakMatches = q.match(new RegExp(rule.weak.source, 'gi'));
        if (weakMatches) score += weakMatches.length * 1.5;
      }
      if (score > bestScore) {
        bestScore = score;
        bestLabel = rule.label;
      }
    }

    if (bestLabel && bestScore >= 1.5) {
      return {
        label: bestLabel,
        source: 'local',
        sourceLabel: 'AI 語意自動判定'
      };
    }

    // 若無明顯特定領域，檢查是否問特定時段運勢
    if (/(今年|明年|本月|下個月|近期|流年|運勢|運途|整體)/.test(q)) {
      return {
        label: '流年運勢',
        source: 'local',
        sourceLabel: 'AI 語意自動判定'
      };
    }

    if (/(選擇|決定|二選一|要不要|是否該|去留)/.test(q)) {
      return {
        label: '抉擇問事',
        source: 'local',
        sourceLabel: 'AI 語意自動判定'
      };
    }

    return {
      label: '綜合運勢',
      source: 'local',
      sourceLabel: 'AI 語意自動判定'
    };
  }

  /**
   * 呼叫 Gemini API 生成精準占卜類型（附逾時保護與失敗自動回退）
   */
  async function classifyWithGemini(question, cfg = loadConfig(), timeoutMs = 4000) {
    const q = String(question || '').trim();
    if (!q) return classifyLocal('');
    if (!hasGeminiKey(cfg)) return classifyLocal(q);

    const cacheKey = `gemini:${cfg.model}:${q}`;
    if (cache.has(cacheKey)) {
      return cache.get(cacheKey);
    }

    const prompt = [
      '你是台灣傳統文王六爻卦歸檔助手。請根據下列「問事問題」，生成一個最精準、簡潔的「占卜類型」標籤，將用於檔名 [日期]_文王六爻_[占卜類型].md。',
      '規則：',
      '1. 只輸出 2 至 6 個繁體中文字（例如：轉職求職、升遷加薪、專案合作、感情發展、感情復合、婚姻配偶、股票投資、財運求財、房產買賣、租屋搬家、考試上榜、升學留學、求醫問病、手術療養、官司訴訟、出行旅遊、家宅風水、人際貴人、失物尋人、抉擇問事、綜合運勢）。',
      '2. 嚴禁輸出任何標點符號、引號、空格、英文或解說文字，只回傳標籤本身。',
      '',
      `問事問題：${q}`
    ].join('\n');

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

    try {
      const endpoint =
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.geminiApiKey)}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller ? controller.signal : undefined,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.1,
            maxOutputTokens: 24
          }
        })
      });

      if (!res.ok) {
        throw new Error(`Gemini API HTTP ${res.status}`);
      }
      const data = await res.json();
      const rawText =
        data &&
        data.candidates &&
        data.candidates[0] &&
        data.candidates[0].content &&
        data.candidates[0].content.parts &&
        data.candidates[0].content.parts[0] &&
        data.candidates[0].content.parts[0].text;

      const label = sanitizeLabel(rawText);
      if (!label || label.length < 2) {
        throw new Error('AI 回傳格式無效');
      }

      const result = {
        label,
        source: 'gemini',
        sourceLabel: `Gemini AI 生成`
      };
      cache.set(cacheKey, result);
      return result;
    } catch (_) {
      // 任何網路、金鑰或逾時問題皆平順回退至本地語意分類器，確保排盤與雲端歸檔不中斷
      const fallback = classifyLocal(q);
      return {
        ...fallback,
        fallbackFromGemini: true
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * 統一對外入口：自動依設定選擇 Gemini AI 或本地語意引擎
   */
  async function classify(question, options = {}) {
    const cfg = loadConfig();
    if (hasGeminiKey(cfg) && !options.localOnly) {
      return classifyWithGemini(question, cfg, options.timeoutMs || 4000);
    }
    return classifyLocal(question);
  }

  /**
   * 測試 Gemini API 連線
   */
  async function testGeminiConnection(apiKey, model = DEFAULT_MODEL) {
    const key = (apiKey || '').trim();
    if (!key) throw new Error('請輸入 Gemini API Key');
    const endpoint =
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: '請只回覆「轉職求職」四個字' }] }],
        generationConfig: { temperature: 0, maxOutputTokens: 16 }
      })
    });
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        const errJson = await res.json();
        if (errJson && errJson.error && errJson.error.message) {
          msg = errJson.error.message;
        }
      } catch (_) {}
      throw new Error(msg);
    }
    return { ok: true, model };
  }

  global.WenWangAIClassifier = {
    DEFAULT_MODEL,
    loadConfig,
    saveConfig,
    hasGeminiKey,
    sanitizeLabel,
    classifyLocal,
    classifyWithGemini,
    classify,
    testGeminiConnection
  };
})(window);

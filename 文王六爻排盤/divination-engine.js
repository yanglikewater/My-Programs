/**
 * divination-engine.js
 * 台灣傳統文王六爻排盤核心演算引擎
 * - 嚴格遵循台灣 DestinyNet 命理網標準：
 *   1. 納甲預設：京房易之納甲法
 *   2. 伏神預設：王洪緒之《卜筮正宗》
 * - 完整計算：本卦、變卦、世應、六親（變卦依本宮五行）、六獸、伏神與飛伏關係、
 *   月卦身、空亡（旬空）、神煞、月建旺衰、月破、暗動/日破、進退神、回頭生剋、六沖/六合/反吟/伏吟
 * - 內建 DestinyNet 標準純文字盤面輸出器與 AI 解卦專用提示詞生成器
 */
(function (global) {
  'use strict';

  const Cal = global.WenWangCalendar;
  const Data = global.IChingData;

  const LIU_SHOU = ['青龍', '朱雀', '勾陳', '螣蛇', '白虎', '玄武'];
  const ALL_LIU_QIN = ['父母', '兄弟', '子孫', '妻財', '官鬼'];
  const LINE_NAMES = ['初爻', '二爻', '三爻', '四爻', '五爻', '上爻'];

  // 五行生剋表
  const ELEMENT_GENERATES = { 木: '火', 火: '土', 土: '金', 金: '水', 水: '木' };
  const ELEMENT_OVERCOMES = { 木: '土', 土: '水', 水: '火', 火: '金', 金: '木' };

  // 地支六合
  const SIX_HE = {
    子: '丑', 丑: '子', 寅: '亥', 亥: '寅', 卯: '戌', 戌: '卯',
    辰: '酉', 酉: '辰', 巳: '申', 申: '巳', 午: '未', 未: '午'
  };

  // 地支六沖
  const SIX_CHONG = {
    子: '午', 午: '子', 丑: '未', 未: '丑', 寅: '申', 申: '寅',
    卯: '酉', 酉: '卯', 辰: '戌', 戌: '辰', 巳: '亥', 亥: '巳'
  };

  // 化進神與化退神
  const JIN_SHEN_PAIRS = new Set(['亥子', '寅卯', '巳午', '申酉', '丑辰', '辰未', '未戌', '戌丑']);
  const TUI_SHEN_PAIRS = new Set(['子亥', '卯寅', '午巳', '酉申', '辰丑', '未辰', '戌未', '丑戌']);

  // 五行墓庫與絕地（水土同宮）
  const ELEMENT_TOMB = { 木: '未', 火: '戌', 金: '丑', 水: '辰', 土: '辰' };
  const ELEMENT_JUE = { 木: '申', 火: '亥', 金: '寅', 水: '巳', 土: '巳' };

  /**
   * 判定六親（以「卦宮五行」為我）
   */
  function getLiuQin(palaceElement, lineElement) {
    if (lineElement === palaceElement) return '兄弟';
    if (ELEMENT_GENERATES[lineElement] === palaceElement) return '父母';
    if (ELEMENT_GENERATES[palaceElement] === lineElement) return '子孫';
    if (ELEMENT_OVERCOMES[palaceElement] === lineElement) return '妻財';
    if (ELEMENT_OVERCOMES[lineElement] === palaceElement) return '官鬼';
    return '兄弟';
  }

  /**
   * 判定兩個五行的生剋關係（A 對 B）
   */
  function getElementRelation(elA, elB) {
    if (elA === elB) return '比和';
    if (ELEMENT_GENERATES[elA] === elB) return '生';
    if (ELEMENT_OVERCOMES[elA] === elB) return '剋';
    if (ELEMENT_GENERATES[elB] === elA) return '受生';
    if (ELEMENT_OVERCOMES[elB] === elA) return '受剋';
    return '';
  }

  /**
   * 月建旺相休囚死
   */
  function getMonthStrength(monthBranch, lineElement) {
    const seasonMap = {
      寅: '木', 卯: '木',
      巳: '火', 午: '火',
      申: '金', 酉: '金',
      亥: '水', 子: '水',
      辰: '土', 戌: '土', 丑: '土', 未: '土'
    };
    const mEl = seasonMap[monthBranch];
    if (lineElement === mEl) return '旺';
    if (ELEMENT_GENERATES[mEl] === lineElement) return '相';
    if (ELEMENT_GENERATES[lineElement] === mEl) return '休';
    if (ELEMENT_OVERCOMES[lineElement] === mEl) return '囚';
    if (ELEMENT_OVERCOMES[mEl] === lineElement) return '死';
    return '';
  }

  /**
   * 依納甲系統取得單卦（六爻）的干支五行配置（index 0=初爻 .. 5=上爻）
   */
  function getNaJiaLines(hexKey, naJiaSystem = 'jingfang') {
    const lowerKey = hexKey.slice(0, 3);
    const upperKey = hexKey.slice(3, 6);
    const lowerTri = Data.TRIGRAMS[lowerKey];
    const upperTri = Data.TRIGRAMS[upperKey];

    const lowerCfg =
      naJiaSystem === 'jingfang_qian_wu' && lowerKey === '111'
        ? lowerTri.innerQianWu
        : lowerTri.inner;
    const upperCfg =
      naJiaSystem === 'jingfang_qian_wu' && upperKey === '111'
        ? upperTri.outerQianWu
        : upperTri.outer;

    const result = [];
    for (let i = 0; i < 3; i++) {
      const branch = lowerCfg.branches[i];
      result.push({
        lineIdx: i,
        lineNum: i + 1,
        stem: lowerCfg.stem,
        branch,
        element: Cal.BRANCH_ELEMENTS[branch],
        ganZhi: lowerCfg.stem + branch,
        ganZhiEl: lowerCfg.stem + branch + Cal.BRANCH_ELEMENTS[branch]
      });
    }
    for (let i = 0; i < 3; i++) {
      const branch = upperCfg.branches[i];
      result.push({
        lineIdx: i + 3,
        lineNum: i + 4,
        stem: upperCfg.stem,
        branch,
        element: Cal.BRANCH_ELEMENTS[branch],
        ganZhi: upperCfg.stem + branch,
        ganZhiEl: upperCfg.stem + branch + Cal.BRANCH_ELEMENTS[branch]
      });
    }
    return result;
  }

  /**
   * 依日干起六獸（初爻至上爻）
   */
  function getLiuShouArray(dayStem) {
    let start = 0;
    if (dayStem === '甲' || dayStem === '乙') start = 0;      // 青龍
    else if (dayStem === '丙' || dayStem === '丁') start = 1; // 朱雀
    else if (dayStem === '戊') start = 2;                     // 勾陳
    else if (dayStem === '己') start = 3;                     // 螣蛇
    else if (dayStem === '庚' || dayStem === '辛') start = 4; // 白虎
    else if (dayStem === '壬' || dayStem === '癸') start = 5; // 玄武
    return Array.from({ length: 6 }, (_, i) => LIU_SHOU[(start + i) % 6]);
  }

  /**
   * 計算月卦身（安月卦身訣：陰世則從午月起，陽世還從子月生，從初數至世方真）
   */
  function getGuaShen(mainHex, mainBits) {
    const shiIdx = mainHex.shiLine - 1; // 0..5
    const isYangShi = mainBits[shiIdx] === '1';
    const baseBranchIdx = isYangShi ? 0 : 6; // 陽世從子(0)起，陰世從午(6)起
    const guaShenBranchIdx = (baseBranchIdx + shiIdx) % 12;
    const branch = Cal.BRANCHES[guaShenBranchIdx];
    const element = Cal.BRANCH_ELEMENTS[branch];
    return {
      branch,
      element,
      text: branch + element,
      isYangShi
    };
  }

  /**
   * 計算伏神（嚴格支援「王洪緒之《卜筮正宗》」預設與「京房之《京房易卦》」選項）
   */
  function calculateFuShen(mainHex, mainLines, naJiaSystem, fuShenSystem) {
    const fuShenByLine = [null, null, null, null, null, null];
    const presentLiuQin = new Set(mainLines.map((l) => l.liuQin));
    const missingLiuQin = ALL_LIU_QIN.filter((q) => !presentLiuQin.has(q));

    if (fuShenSystem === 'jingfang') {
      // 京房易卦伏神法：八純卦乾坤互伏，其餘六宮首卦伏對宮（陽伏陰／陰伏陽），非純卦伏本宮首卦（標示缺親）
      const OPPOSITE_PALACE = {
        '111': '000', '000': '111',
        '110': '001', '001': '110',
        '101': '010', '010': '101',
        '100': '011', '011': '100'
      };
      const sourceHexKey =
        mainHex.rank === 0
          ? OPPOSITE_PALACE[mainHex.palaceKey] + OPPOSITE_PALACE[mainHex.palaceKey]
          : Data.PALACES[mainHex.palaceKey].pureHexKey;
      const srcNaJia = getNaJiaLines(sourceHexKey, naJiaSystem);
      const showAllPure = mainHex.rank === 0;
      for (let i = 0; i < 6; i++) {
        const lq = getLiuQin(mainHex.palaceElement, srcNaJia[i].element);
        if (showAllPure || missingLiuQin.includes(lq)) {
          const flyEl = mainLines[i].element;
          const fuEl = srcNaJia[i].element;
          fuShenByLine[i] = {
            ...srcNaJia[i],
            liuQin: lq,
            shortText: `${lq.slice(0, 1)}${srcNaJia[i].branch}${fuEl}`,
            fullText: `${lq}${srcNaJia[i].stem}${srcNaJia[i].branch}${fuEl}`,
            flyRelation: describeFlyFu(flyEl, fuEl)
          };
        }
      }
      return { fuShenByLine, missingLiuQin, sourceHexKey };
    }

    // 預設：王洪緒之《卜筮正宗》伏神法
    // 本卦缺何六親，即從本宮首卦（八純卦）中尋出該六親，按原爻位伏藏於飛神之下
    const pureKey = Data.PALACES[mainHex.palaceKey].pureHexKey;
    if (missingLiuQin.length === 0) {
      return { fuShenByLine, missingLiuQin, sourceHexKey: pureKey };
    }

    const pureNaJia = getNaJiaLines(pureKey, naJiaSystem);
    for (let i = 0; i < 6; i++) {
      const lq = getLiuQin(mainHex.palaceElement, pureNaJia[i].element);
      if (missingLiuQin.includes(lq)) {
        const flyEl = mainLines[i].element;
        const fuEl = pureNaJia[i].element;
        fuShenByLine[i] = {
          ...pureNaJia[i],
          liuQin: lq,
          shortText: `${lq.slice(0, 1)}${pureNaJia[i].branch}${fuEl}`,
          fullText: `${lq}${pureNaJia[i].stem}${pureNaJia[i].branch}${fuEl}`,
          flyRelation: describeFlyFu(flyEl, fuEl)
        };
      }
    }

    return { fuShenByLine, missingLiuQin, sourceHexKey: pureKey };
  }

  function describeFlyFu(flyEl, fuEl) {
    if (flyEl === fuEl) return '飛伏比和';
    if (ELEMENT_GENERATES[flyEl] === fuEl) return '飛生伏（長生得助）';
    if (ELEMENT_GENERATES[fuEl] === flyEl) return '伏生飛（洩氣）';
    if (ELEMENT_OVERCOMES[flyEl] === fuEl) return '飛剋伏（受制難出）';
    if (ELEMENT_OVERCOMES[fuEl] === flyEl) return '伏剋飛（出暴易現）';
    return '';
  }

  /**
   * 檢查卦象是否為六沖卦或六合卦
   */
  function checkHexPattern(naJiaLines) {
    const isLiuChong =
      SIX_CHONG[naJiaLines[0].branch] === naJiaLines[3].branch &&
      SIX_CHONG[naJiaLines[1].branch] === naJiaLines[4].branch &&
      SIX_CHONG[naJiaLines[2].branch] === naJiaLines[5].branch;
    const isLiuHe =
      SIX_HE[naJiaLines[0].branch] === naJiaLines[3].branch &&
      SIX_HE[naJiaLines[1].branch] === naJiaLines[4].branch &&
      SIX_HE[naJiaLines[2].branch] === naJiaLines[5].branch;
    return { isLiuChong, isLiuHe };
  }

  /**
   * 加密級安全隨機擲三枚銅錢（符合傳統三枚銅錢機率分佈：老陰1/8、少陽3/8、少陰3/8、老陽1/8）
   * 單枚銅錢：0 = 字面(陽面/2分) 或 1 = 背面(陰面/3分)
   * 傳統記法：
   *   三背 (3+3+3 = 9) -> 老陽 ○ (動)
   *   兩背一字 (3+3+2 = 8? 註：傳統「以少為尊」：一背兩字為少陽 7、兩背一字為少陰 8、三背為老陰 6 或三字為老陽 9)
   *   嚴格對照古法《卜筮正宗》：
   *     - 一個背（無字面/花紋面為背）＝ 單（少陽 7，⚊） [3/8]
   *     - 兩個背 ＝ 拆（少陰 8，⚋） [3/8]
   *     - 三個背 ＝ 重（老陽 9，○，陽動變陰） [1/8]
   *     - 三個字（零背） ＝ 交（老陰 6，×，陰動變陽） [1/8]
   */
  function tossThreeCoins() {
    const buf = new Uint8Array(3);
    if (global.crypto && global.crypto.getRandomValues) {
      global.crypto.getRandomValues(buf);
    } else {
      for (let i = 0; i < 3; i++) buf[i] = Math.floor(Math.random() * 256);
    }
    // 1 = 背（滿文/花面），0 = 字（漢字面）
    const coins = [buf[0] & 1, buf[1] & 1, buf[2] & 1];
    const backs = coins[0] + coins[1] + coins[2];
    let value;
    let label;
    if (backs === 1) {
      value = 7;
      label = '一背兩字（單・少陽）';
    } else if (backs === 2) {
      value = 8;
      label = '兩背一字（拆・少陰）';
    } else if (backs === 3) {
      value = 9;
      label = '三背（重・老陽動）';
    } else {
      value = 6;
      label = '三字（交・老陰動）';
    }
    return { coins, backs, value, label };
  }

  /**
   * 電腦一鍵起卦（連擲六次，由初爻至上爻）
   */
  function computerDivinate() {
    const tosses = [];
    for (let i = 0; i < 6; i++) {
      tosses.push(tossThreeCoins());
    }
    return {
      lineValues: tosses.map((t) => t.value),
      tosses
    };
  }

  /**
   * 數字起卦（先天八卦數：上卦數 % 8、下卦數 % 8、動爻數 % 6）
   */
  function numberDivinate(upperNum, lowerNum, movingNum) {
    const u = ((Math.abs(Math.floor(upperNum)) - 1) % 8 + 8) % 8 + 1;
    const l = ((Math.abs(Math.floor(lowerNum)) - 1) % 8 + 8) % 8 + 1;
    const m = ((Math.abs(Math.floor(movingNum)) - 1) % 6 + 6) % 6 + 1; // 1..6

    const lowerKey = Data.XIANTIAN_TO_TRIGRAM[l];
    const upperKey = Data.XIANTIAN_TO_TRIGRAM[u];
    const bits = (lowerKey + upperKey).split('');
    const lineValues = bits.map((b, idx) => {
      const isMoving = idx + 1 === m;
      if (b === '1') return isMoving ? 9 : 7;
      return isMoving ? 6 : 8;
    });
    return { lineValues, upperNum: u, lowerNum: l, movingLine: m };
  }

  /**
   * 核心排盤函數
   * @param {Object} input
   *   - lineValues: Array<6|7|8|9> (長度6，index 0=初爻 .. 5=上爻)
   *   - question: string
   *   - gender: '男' | '女' | '未指定'
   *   - querent: string (optional)
   *   - methodLabel: string ('電腦起卦' | '逐爻擲銅錢' | '手動銅錢/指定六爻' | '指定本卦與動爻' | '數字起卦')
   *   - timeInfo: output of WenWangCalendar.getFourPillars(...) or custom Ganzhi object
   *   - settings: {
   *       naJiaSystem: 'jingfang' | 'jingfang_qian_wu',
   *       fuShenSystem: 'bushizhengzong' | 'jingfang',
   *       ziHourRollover: '23' | '00'
   *     }
   *   - tosses: optional array from coin tossing
   */
  function buildChart(input) {
    const settings = {
      naJiaSystem: (input.settings && input.settings.naJiaSystem) || 'jingfang',
      fuShenSystem: (input.settings && input.settings.fuShenSystem) || 'bushizhengzong',
      ziHourRollover: (input.settings && input.settings.ziHourRollover) || '23'
    };

    const lineValues = input.lineValues;
    if (!Array.isArray(lineValues) || lineValues.length !== 6) {
      throw new Error('lineValues 必須為長度 6 的陣列（6/7/8/9）');
    }

    const mainBits = lineValues.map((v) => (v === 7 || v === 9 ? '1' : '0')).join('');
    const changedBits = lineValues
      .map((v) => {
        if (v === 9) return '0'; // 老陽變陰
        if (v === 6) return '1'; // 老陰變陽
        return v === 7 ? '1' : '0';
      })
      .join('');

    const movingIndices = [];
    lineValues.forEach((v, idx) => {
      if (v === 6 || v === 9) movingIndices.push(idx);
    });
    const hasMoving = movingIndices.length > 0;

    const mainHex = Data.HEXAGRAMS[mainBits];
    const changedHex = Data.HEXAGRAMS[changedBits];

    const pillars = input.timeInfo.pillars;
    const shenSha = input.timeInfo.shenSha;
    const kongBranches = shenSha.kongWang.branches;
    const monthBranch = pillars.month.branch;
    const dayBranch = pillars.day.branch;
    const dayStem = pillars.day.stem;

    // 納甲
    const mainNaJia = getNaJiaLines(mainBits, settings.naJiaSystem);
    const changedNaJia = getNaJiaLines(changedBits, settings.naJiaSystem);

    // 六獸
    const liuShouArr = getLiuShouArray(dayStem);

    // 本卦六爻詳細資訊
    const mainLines = mainNaJia.map((nj, idx) => {
      const val = lineValues[idx];
      const isYang = val === 7 || val === 9;
      const isMoving = val === 6 || val === 9;
      const liuQin = getLiuQin(mainHex.palaceElement, nj.element);
      const isShi = mainHex.shiLine === idx + 1;
      const isYing = mainHex.yingLine === idx + 1;
      const isKong = kongBranches.includes(nj.branch);
      const isYuePo = SIX_CHONG[monthBranch] === nj.branch;
      const isLinYue = monthBranch === nj.branch;
      const isYueHe = SIX_HE[monthBranch] === nj.branch;
      const isLinRi = dayBranch === nj.branch;
      const isRiHe = SIX_HE[dayBranch] === nj.branch;
      const isRiChong = SIX_CHONG[dayBranch] === nj.branch;
      const monthStrength = getMonthStrength(monthBranch, nj.element);

      // 判定靜爻日沖為「暗動」或「日破」
      let riChongType = '';
      if (isRiChong) {
        if (isMoving) {
          riChongType = '日沖動爻';
        } else if (isLinYue || isYueHe || monthStrength === '旺' || monthStrength === '相') {
          riChongType = '暗動';
        } else {
          riChongType = '日破';
        }
      }

      // 本爻所帶神煞清單
      const lineShenSha = [];
      if (shenSha.guiRen.includes(nj.branch)) lineShenSha.push('貴人');
      if (shenSha.yiMa === nj.branch) lineShenSha.push('驛馬');
      if (shenSha.taoHua === nj.branch) lineShenSha.push('桃花');
      if (shenSha.yangRen === nj.branch) lineShenSha.push('羊刃');
      if (shenSha.luShen === nj.branch) lineShenSha.push('祿神');
      if (shenSha.wenChang === nj.branch) lineShenSha.push('文昌');
      if (shenSha.tianYi === nj.branch) lineShenSha.push('天醫');
      if (shenSha.tianXi === nj.branch) lineShenSha.push('天喜');

      return {
        ...nj,
        lineName: LINE_NAMES[idx],
        value: val,
        isYang,
        isMoving,
        movingSymbol: val === 9 ? '○' : val === 6 ? '×' : '',
        liuQin,
        liuShou: liuShouArr[idx],
        isShi,
        isYing,
        shiYingLabel: isShi ? '世' : isYing ? '應' : '',
        isKong,
        isYuePo,
        isLinYue,
        isYueHe,
        isLinRi,
        isRiHe,
        isRiChong,
        riChongType,
        monthStrength,
        lineShenSha
      };
    });

    // 變卦六爻詳細資訊（關鍵規則：變爻六親永遠依「本卦宮五行」論定！）
    const changedLines = changedNaJia.map((nj, idx) => {
      const isYang = changedBits[idx] === '1';
      const isFromMoving = lineValues[idx] === 6 || lineValues[idx] === 9;
      const liuQin = getLiuQin(mainHex.palaceElement, nj.element);
      const isKong = kongBranches.includes(nj.branch);
      const isYuePo = SIX_CHONG[monthBranch] === nj.branch;

      // 動爻化變特殊標記（進神、退神、回頭生、回頭剋、化合、化沖、化墓、化絕）
      const changeNotes = [];
      if (isFromMoving) {
        const src = mainLines[idx];
        const pair = src.branch + nj.branch;
        if (JIN_SHEN_PAIRS.has(pair)) changeNotes.push('化進神');
        else if (TUI_SHEN_PAIRS.has(pair)) changeNotes.push('化退神');

        if (ELEMENT_GENERATES[nj.element] === src.element) changeNotes.push('回頭生');
        else if (ELEMENT_OVERCOMES[nj.element] === src.element) changeNotes.push('回頭剋');

        if (SIX_HE[src.branch] === nj.branch) changeNotes.push('化合');
        if (SIX_CHONG[src.branch] === nj.branch) changeNotes.push('化沖');
        if (ELEMENT_TOMB[src.element] === nj.branch) changeNotes.push('化墓');
        if (ELEMENT_JUE[src.element] === nj.branch) changeNotes.push('化絕');
        if (isKong) changeNotes.push('化空');
        if (isYuePo) changeNotes.push('化破');
      }

      return {
        ...nj,
        lineName: LINE_NAMES[idx],
        isYang,
        isFromMoving,
        liuQin,
        isKong,
        isYuePo,
        changeNotes
      };
    });

    // 伏神（依設定：《卜筮正宗》或《京房易卦》）
    const fuShenResult = calculateFuShen(
      mainHex,
      mainLines,
      settings.naJiaSystem,
      settings.fuShenSystem
    );

    // 月卦身
    const guaShen = getGuaShen(mainHex, mainBits);
    guaShen.presentLines = mainLines
      .filter((l) => l.branch === guaShen.branch)
      .map((l) => l.lineName);

    // 特殊卦象格局（六沖、六合、反吟、伏吟）
    const mainPattern = checkHexPattern(mainNaJia);
    const changedPattern = hasMoving ? checkHexPattern(changedNaJia) : { isLiuChong: false, isLiuHe: false };

    let isFanYin = false;
    let isFuYin = false;
    if (hasMoving) {
      const innerChong =
        SIX_CHONG[mainNaJia[0].branch] === changedNaJia[0].branch &&
        SIX_CHONG[mainNaJia[1].branch] === changedNaJia[1].branch &&
        SIX_CHONG[mainNaJia[2].branch] === changedNaJia[2].branch;
      const outerChong =
        SIX_CHONG[mainNaJia[3].branch] === changedNaJia[3].branch &&
        SIX_CHONG[mainNaJia[4].branch] === changedNaJia[4].branch &&
        SIX_CHONG[mainNaJia[5].branch] === changedNaJia[5].branch;
      isFanYin = innerChong && outerChong;

      const innerSame =
        mainNaJia[0].branch === changedNaJia[0].branch &&
        mainNaJia[1].branch === changedNaJia[1].branch &&
        mainNaJia[2].branch === changedNaJia[2].branch &&
        (lineValues[0] === 6 || lineValues[0] === 9 || lineValues[1] === 6 || lineValues[1] === 9 || lineValues[2] === 6 || lineValues[2] === 9);
      const outerSame =
        mainNaJia[3].branch === changedNaJia[3].branch &&
        mainNaJia[4].branch === changedNaJia[4].branch &&
        mainNaJia[5].branch === changedNaJia[5].branch &&
        (lineValues[3] === 6 || lineValues[3] === 9 || lineValues[4] === 6 || lineValues[4] === 9 || lineValues[5] === 6 || lineValues[5] === 9);
      isFuYin = innerSame || outerSame;
    }

    const tags = [];
    if (mainPattern.isLiuChong) tags.push('本卦六沖');
    if (mainPattern.isLiuHe) tags.push('本卦六合');
    if (hasMoving && changedPattern.isLiuChong) tags.push('變卦六沖');
    if (hasMoving && changedPattern.isLiuHe) tags.push('變卦六合');
    if (!hasMoving) tags.push('六爻安靜');
    if (movingIndices.length === 1) tags.push(`獨發（${LINE_NAMES[movingIndices[0]]}動）`);
    if (movingIndices.length === 6) tags.push('六爻全動');
    if (isFanYin) tags.push('卦變反吟');
    if (isFuYin) tags.push('卦變伏吟');

    const chart = {
      id: 'wwg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      createdAt: new Date().toISOString(),
      question: (input.question || '').trim(),
      divinationType: (input.divinationType || '綜合運勢').trim() || '綜合運勢',
      gender: input.gender || '未指定',
      querent: (input.querent || '').trim(),
      methodLabel: input.methodLabel || '電腦起卦',
      settings,
      timeInfo: input.timeInfo,
      lineValues,
      tosses: input.tosses || null,
      hasMoving,
      movingIndices,
      mainHex,
      changedHex,
      mainLines,
      changedLines,
      fuShenByLine: fuShenResult.fuShenByLine,
      missingLiuQin: fuShenResult.missingLiuQin,
      guaShen,
      patterns: {
        main: mainPattern,
        changed: changedPattern,
        isFanYin,
        isFuYin,
        tags
      }
    };

    chart.textOutput = formatDestinyNetText(chart);
    chart.aiPromptOutput = formatAIPrompt(chart);
    chart.markdownFilename = buildMarkdownFilename(chart);
    chart.markdownOutput = formatMarkdownDocument(chart);
    return chart;
  }

  /**
   * 計算字串顯示寬度（全形字元計 2，半形字元計 1），用於文字盤面精準對齊
   */
  function displayWidth(str) {
    let w = 0;
    for (const ch of str) {
      w += ch.charCodeAt(0) > 255 ? 2 : 1;
    }
    return w;
  }

  function padRightVisual(str, targetWidth) {
    const diff = targetWidth - displayWidth(str);
    return diff > 0 ? str + ' '.repeat(diff) : str;
  }

  /**
   * 產生台灣 DestinyNet 命理網經典標準純文字盤面（方便複製貼至論壇、筆記或交給 AI 解卦）
   */
  function formatDestinyNetText(chart) {
    const p = chart.timeInfo.pillars;
    const ss = chart.timeInfo.shenSha;
    const naJiaName =
      chart.settings.naJiaSystem === 'jingfang'
        ? '京房易之納甲法'
        : '京房易之乾卦自午起';
    const fuShenName =
      chart.settings.fuShenSystem === 'bushizhengzong'
        ? '王洪緒之《卜筮正宗》'
        : '京房之《京房易卦》';

    const lines = [];
    if (chart.question) {
      lines.push(`問事：${chart.question}`);
    }
    const metaParts = [];
    if (chart.divinationType) metaParts.push(`占卜類型：${chart.divinationType}`);
    if (chart.querent) metaParts.push(`占者：${chart.querent}`);
    if (chart.gender && chart.gender !== '未指定') metaParts.push(`性別：${chart.gender}`);
    metaParts.push(`起卦方式：${chart.methodLabel}`);
    lines.push(metaParts.join('　｜　'));

    if (chart.timeInfo.isManualGanzhi) {
      lines.push(`起卦干支：手動指定干支`);
    } else {
      lines.push(`${Cal.formatTwDateTime(chart.timeInfo.datetime)}（節氣：${chart.timeInfo.solarTerm.current.name}）`);
    }
    lines.push(`納甲系統：${naJiaName}，伏神系統：${fuShenName}`);
    lines.push('');

    // DestinyNet 風格頂部資訊框 + 四柱干支與核心神煞
    const kw = ss.kongWang.branches;
    const gr = ss.guiRen;
    const shortMethod = chart.methodLabel.length > 6 ? chart.methodLabel.slice(0, 6) : chart.methodLabel;
    const boxLine1 = padRightVisual(`  文王六爻排盤 · ${shortMethod}`, 28);
    const boxLine2 = padRightVisual('  參照 DestinyNet 傳統標準', 28);
    lines.push('┌────────────────────────────┐');
    lines.push(`│${boxLine1}│   時 日 月 年   空 驛 桃 貴 羊 祿 文 劫`);
    lines.push(`│${boxLine2}│   ${p.hour.stem} ${p.day.stem} ${p.month.stem} ${p.year.stem}   ${kw[0]} ${ss.yiMa} ${ss.taoHua} ${gr[0]} ${ss.yangRen} ${ss.luShen} ${ss.wenChang} ${ss.jieSha}`);
    lines.push(`└────────────────────────────┘   ${p.hour.branch} ${p.day.branch} ${p.month.branch} ${p.year.branch}   ${kw[1]}       ${gr[1]}`);
    lines.push(
      `神煞詳表：旬空(${ss.kongWang.xunName}${ss.kongWang.text}空)  貴人(${gr.join('')})  驛馬(${ss.yiMa})  桃花(${ss.taoHua})  羊刃(${ss.yangRen})  祿神(${ss.luShen})  文昌(${ss.wenChang})  劫煞(${ss.jieSha})  華蓋(${ss.huaGai})  將星(${ss.jiangXing})  謀星(${ss.mouXing})  天醫(${ss.tianYi})  天喜(${ss.tianXi})`
    );
    lines.push(
      `月卦身：${chart.guaShen.text}（${chart.guaShen.presentLines.length ? '現於' + chart.guaShen.presentLines.join('、') : '不上卦'}）` +
      (chart.patterns.tags.length ? `　｜　格局：${chart.patterns.tags.join('、')}` : '')
    );
    lines.push('');

    // 本卦與變卦標題
    const mainTitle = `${chart.mainHex.palaceFullLabel}：${chart.mainHex.name}（本卦）`;
    const changedTitle = chart.hasMoving
      ? `${chart.changedHex.palaceFullLabel}：${chart.changedHex.name}（變卦）`
      : '（六爻安靜，無變卦）';
    lines.push(`${padRightVisual(mainTitle, 38)}${changedTitle}`);
    lines.push('');

    const header =
      padRightVisual('【六獸】', 10) +
      padRightVisual('【伏神】', 14) +
      padRightVisual('【 本　　卦 】', 32) +
      (chart.hasMoving ? '【 變　　卦 】' : '');
    lines.push(header);

    // 由上爻(5) 至 初爻(0) 輸出
    for (let i = 5; i >= 0; i--) {
      const m = chart.mainLines[i];
      const c = chart.changedLines[i];
      const f = chart.fuShenByLine[i];

      const colShou = padRightVisual(m.liuShou, 10);
      const fuStr = f ? `${f.liuQin}${f.stem}${f.branch}${f.element}` : '';
      const colFu = padRightVisual(fuStr, 14);

      const bar = m.isYang ? '━━━━━' : '━━　━━';
      const mov = m.value === 9 ? '○' : m.value === 6 ? '×' : '　';
      const sy = m.isShi ? '世' : m.isYing ? '應' : '　';
      const flags = [];
      if (m.isKong) flags.push('空');
      if (m.isYuePo) flags.push('破');
      if (m.riChongType === '暗動') flags.push('暗動');
      else if (m.riChongType === '日破') flags.push('日破');
      const flagStr = flags.length ? `[${flags.join('')}]` : '';

      const mainStr = `${m.liuQin} ${bar}${mov} ${m.stem}${m.branch}${m.element} ${sy}${flagStr}`;
      const colMain = padRightVisual(mainStr, 32);

      let colChanged = '';
      if (chart.hasMoving) {
        const cBar = c.isYang ? '━━━━━' : '━━　━━';
        const arrow = m.isMoving ? '→ ' : '　 ';
        const cNote = c.changeNotes.length ? ` (${c.changeNotes.join('、')})` : '';
        colChanged = `${arrow}${c.liuQin} ${cBar} ${c.stem}${c.branch}${c.element}${cNote}`;
      }

      lines.push(colShou + colFu + colMain + colChanged);
    }

    lines.push('');
    lines.push(`《本卦卦辭》${chart.mainHex.name}：${chart.mainHex.guaCi}`);
    if (chart.hasMoving) {
      lines.push(`《變卦卦辭》${chart.changedHex.name}：${chart.changedHex.guaCi}`);
    }
    return lines.join('\n');
  }

  /**
   * 產生標準 Markdown 檔名：[日期]_文王六爻_[占卜類型].md
   */
  function buildMarkdownFilename(chart) {
    const dt = (chart.timeInfo && chart.timeInfo.datetime) || Cal.getTaiwanNow();
    const pad = (n) => String(n).padStart(2, '0');
    const dateStr = `${dt.year}-${pad(dt.month)}-${pad(dt.day)}`;
    const safeType = (chart.divinationType || '綜合運勢')
      .replace(/[\\/:*?"<>|\s]+/g, '')
      .slice(0, 20) || '綜合運勢';
    return `${dateStr}_文王六爻_${safeType}.md`;
  }

  /**
   * 產生完整 Markdown 歸檔內容：「純文字盤面」+「卦象詳解與經文」
   */
  function formatMarkdownDocument(chart) {
    const dt = (chart.timeInfo && chart.timeInfo.datetime) || Cal.getTaiwanNow();
    const p = chart.timeInfo.pillars;
    const ss = chart.timeInfo.shenSha;
    const naJiaName =
      chart.settings.naJiaSystem === 'jingfang'
        ? '京房易之納甲法'
        : '京房易之乾卦自午起';
    const fuShenName =
      chart.settings.fuShenSystem === 'bushizhengzong'
        ? '王洪緒之《卜筮正宗》'
        : '京房之《京房易卦》';

    const hexSummary = chart.hasMoving
      ? `${chart.mainHex.name}（${chart.mainHex.palaceFullLabel}） 之 ${chart.changedHex.name}（${chart.changedHex.palaceFullLabel}）`
      : `${chart.mainHex.name}（${chart.mainHex.palaceFullLabel}・六爻安靜）`;

    const timeDesc = chart.timeInfo.isManualGanzhi
      ? '手動指定干支起盤'
      : `${Cal.formatTwDateTime(dt)}（節氣：${chart.timeInfo.solarTerm.current.name}後）`;

    const md = [];
    md.push(`# 文王六爻占卜紀錄｜${chart.divinationType}`);
    md.push('');
    md.push('| 項目 | 內容 |');
    md.push('| :--- | :--- |');
    md.push(`| **占卜類型** | ${chart.divinationType} |`);
    md.push(`| **問事內容** | ${chart.question || '（未填寫具體問題）'} |`);
    md.push(`| **起卦時間** | ${timeDesc} |`);
    md.push(`| **四柱干支** | ${p.year.text}年 ${p.month.text}月 ${p.day.text}日 ${p.hour.text}時（${ss.kongWang.xunName}${ss.kongWang.text}空） |`);
    md.push(`| **占得卦象** | ${hexSummary} |`);
    if (chart.querent || (chart.gender && chart.gender !== '未指定')) {
      const qInfo = [chart.querent ? `占者：${chart.querent}` : '', chart.gender && chart.gender !== '未指定' ? `性別：${chart.gender}` : '']
        .filter(Boolean)
        .join('　');
      md.push(`| **問事者** | ${qInfo} |`);
    }
    md.push(`| **起卦方式** | ${chart.methodLabel} |`);
    md.push(`| **系統參數** | 納甲：${naJiaName} ／ 伏神：${fuShenName} |`);
    md.push('');

    // 第一大部分：純文字盤面
    md.push('## 一、純文字盤面（DestinyNet 標準格式）');
    md.push('');
    md.push('```text');
    md.push(chart.textOutput);
    md.push('```');
    md.push('');

    // 第二大部分：卦象詳解與經文
    md.push('## 二、卦象詳解與經文');
    md.push('');

    // 2.1 本卦與變卦經文
    md.push(`### 1. 本卦：${chart.mainHex.symbol} ${chart.mainHex.name}（${chart.mainHex.palaceFullLabel}）`);
    md.push('');
    md.push(`- **卦象結構**：上${chart.mainHex.upperTrigram.name}（${chart.mainHex.upperTrigram.nature}）下${chart.mainHex.lowerTrigram.name}（${chart.mainHex.lowerTrigram.nature}）｜世在${LINE_NAMES[chart.mainHex.shiLine - 1]}、應在${LINE_NAMES[chart.mainHex.yingLine - 1]}`);
    if (chart.patterns.tags.length) {
      md.push(`- **卦象格局**：${chart.patterns.tags.join('、')}`);
    }
    md.push(`- **卦辭**：${chart.mainHex.guaCi}`);
    md.push(`- **象曰**：${chart.mainHex.xiangYue}`);
    md.push('');

    if (chart.hasMoving) {
      md.push(`### 2. 變卦：${chart.changedHex.symbol} ${chart.changedHex.name}（${chart.changedHex.palaceFullLabel}）`);
      md.push('');
      md.push(`- **卦象結構**：上${chart.changedHex.upperTrigram.name}（${chart.changedHex.upperTrigram.nature}）下${chart.changedHex.lowerTrigram.name}（${chart.changedHex.lowerTrigram.nature}）｜變爻六親依本卦「${chart.mainHex.palaceName}${chart.mainHex.palaceElement}宮」論定`);
      md.push(`- **卦辭**：${chart.changedHex.guaCi}`);
      md.push(`- **象曰**：${chart.changedHex.xiangYue}`);
    } else {
      md.push('### 2. 變卦狀態：六爻安靜（無變卦）');
      md.push('');
      md.push('- 本卦六爻皆為少陽或少陰，無發動之爻；傳統斷法主以本卦之世應、用神、月建、日辰、暗動與旬空論斷吉凶趨勢。');
    }
    md.push('');

    // 2.3 伏神與飛伏分析
    md.push(`### 3. 伏神與飛伏分析（${fuShenName}）`);
    md.push('');
    const fuLines = [];
    for (let i = 5; i >= 0; i--) {
      const f = chart.fuShenByLine[i];
      if (f) {
        const fly = chart.mainLines[i];
        fuLines.push(
          `- **${f.liuQin}${f.stem}${f.branch}${f.element}** 伏於 ${LINE_NAMES[i]}（飛神：${fly.liuQin}${fly.stem}${fly.branch}${fly.element}）之下 — ${f.flyRelation}`
        );
      }
    }
    if (fuLines.length) {
      md.push(`- 本卦缺六親：**${chart.missingLiuQin.join('、') || '無（對宮參照）'}**`);
      md.push(...fuLines);
    } else {
      md.push('- 本卦「父母、兄弟、子孫、妻財、官鬼」**五親俱全**，無不上卦之用神，故不須另尋伏神。');
    }
    md.push('');

    // 2.4 動爻變化與月卦身
    md.push('### 4. 動爻變化與月卦身');
    md.push('');
    md.push(
      `- **月卦身**：${chart.guaShen.text}（${chart.guaShen.isYangShi ? '陽世從子起' : '陰世從午起'}，${chart.guaShen.presentLines.length ? '現於' + chart.guaShen.presentLines.join('、') : '卦中不現'}）`
    );
    if (chart.movingIndices.length) {
      for (const idx of chart.movingIndices) {
        const m = chart.mainLines[idx];
        const c = chart.changedLines[idx];
        const notes = c.changeNotes.length ? `（${c.changeNotes.join('、')}）` : '';
        md.push(
          `- **${LINE_NAMES[idx]}**（${m.value === 9 ? '老陽 ○' : '老陰 ×'}）：${m.liuQin}${m.stem}${m.branch}${m.element} → 化出 **${c.liuQin}${c.stem}${c.branch}${c.element}**${notes}`
        );
      }
    } else {
      md.push('- 本卦無動爻，請著重檢視靜爻之月令旺衰、旬空、月破與日沖暗動。');
    }
    md.push('');

    // 2.5 各爻月令旺衰、空破與神煞速查表
    md.push('### 5. 六爻月令旺衰、空破與神煞速查表');
    md.push('');
    md.push('| 爻位 | 六獸 | 伏神 | 本卦六親干支 | 世應 | 動變 | 月令旺衰 | 狀態與神煞 |');
    md.push('| :---: | :---: | :--- | :--- | :---: | :--- | :---: | :--- |');
    for (let i = 5; i >= 0; i--) {
      const m = chart.mainLines[i];
      const c = chart.changedLines[i];
      const f = chart.fuShenByLine[i];
      const fuCol = f ? `${f.liuQin}${f.stem}${f.branch}${f.element}` : '—';
      const movCol = m.isMoving
        ? `${m.movingSymbol} → ${c.liuQin}${c.stem}${c.branch}${c.element}${c.changeNotes.length ? '（' + c.changeNotes.join('、') + '）' : ''}`
        : '靜';
      const statusParts = [];
      if (m.isKong) statusParts.push('旬空');
      if (m.isYuePo) statusParts.push('月破');
      if (m.riChongType) statusParts.push(m.riChongType);
      if (m.isLinYue) statusParts.push('臨月');
      else if (m.isYueHe) statusParts.push('月合');
      if (m.isLinRi) statusParts.push('臨日');
      else if (m.isRiHe) statusParts.push('日合');
      if (m.lineShenSha.length) statusParts.push('帶' + m.lineShenSha.join('、'));
      md.push(
        `| ${LINE_NAMES[i]} | ${m.liuShou} | ${fuCol} | ${m.liuQin} ${m.stem}${m.branch}${m.element} | ${m.shiYingLabel || '—'} | ${movCol} | ${m.monthStrength} | ${statusParts.join('、') || '—'} |`
      );
    }
    md.push('');
    md.push('---');
    md.push(`*由「文王六爻排盤系統」自動歸檔產生（檔名：\`${chart.markdownFilename}\`）*`);

    return md.join('\n');
  }

  /**
   * 產生適合交由 AI 或老師解卦的標準提問格式
   */
  function formatAIPrompt(chart) {
    return [
      '請以台灣傳統文王六爻卦（《卜筮正宗》、《增刪卜易》體系），針對以下完整卦盤進行專業解析：',
      '1. 先界定用神、原神、忌神、仇神，並檢視世應關係與動爻變化。',
      '2. 綜合月建、日辰、旬空、月破、暗動、伏神飛神、進退神與回頭生剋論斷吉凶。',
      '3. 給予明確結論、應期推算（時間點）與具體行事建議。',
      '',
      '========== 文王六爻排盤資料 ==========',
      chart.textOutput,
      '======================================'
    ].join('\n');
  }

  global.WenWangEngine = {
    LIU_SHOU,
    ALL_LIU_QIN,
    LINE_NAMES,
    getLiuQin,
    getElementRelation,
    getMonthStrength,
    getNaJiaLines,
    getLiuShouArray,
    getGuaShen,
    tossThreeCoins,
    computerDivinate,
    numberDivinate,
    buildChart,
    formatDestinyNetText,
    buildMarkdownFilename,
    formatMarkdownDocument,
    formatAIPrompt
  };
})(window);

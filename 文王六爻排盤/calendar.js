/**
 * calendar.js
 * 台灣傳統文王卦專用：高精度天文二十四節氣與干支曆法引擎
 * - 依據太陽黃經（Jean Meeus 演算法，精準至分鐘級）判定立春換年、十二節氣換月建
 * - 支援 UTC+8 台灣標準時間
 * - 支援 23:00 子時換日（傳統命理預設）與 00:00 午夜換日
 * - 計算四柱干支、日柱旬空（空亡）、完整傳統文王卦神煞表
 */
(function (global) {
  'use strict';

  const STEMS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'];
  const BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'];
  const BRANCH_ELEMENTS = {
    子: '水', 丑: '土', 寅: '木', 卯: '木', 辰: '土', 巳: '火',
    午: '火', 未: '土', 申: '金', 酉: '金', 戌: '土', 亥: '水'
  };
  const STEM_ELEMENTS = {
    甲: '木', 乙: '木', 丙: '火', 丁: '火', 戊: '土',
    己: '土', 庚: '金', 辛: '金', 壬: '水', 癸: '水'
  };

  // 二十四節氣（依太陽黃經 0° 起每 15° 一氣）
  const SOLAR_TERMS = [
    { name: '春分', lon: 0, isJie: false },
    { name: '清明', lon: 15, isJie: true, monthBranchIdx: 4 },  // 辰月
    { name: '穀雨', lon: 30, isJie: false },
    { name: '立夏', lon: 45, isJie: true, monthBranchIdx: 5 },  // 巳月
    { name: '小滿', lon: 60, isJie: false },
    { name: '芒種', lon: 75, isJie: true, monthBranchIdx: 6 },  // 午月
    { name: '夏至', lon: 90, isJie: false },
    { name: '小暑', lon: 105, isJie: true, monthBranchIdx: 7 }, // 未月
    { name: '大暑', lon: 120, isJie: false },
    { name: '立秋', lon: 135, isJie: true, monthBranchIdx: 8 }, // 申月
    { name: '處暑', lon: 150, isJie: false },
    { name: '白露', lon: 165, isJie: true, monthBranchIdx: 9 }, // 酉月
    { name: '秋分', lon: 180, isJie: false },
    { name: '寒露', lon: 195, isJie: true, monthBranchIdx: 10 }, // 戌月
    { name: '霜降', lon: 210, isJie: false },
    { name: '立冬', lon: 225, isJie: true, monthBranchIdx: 11 }, // 亥月
    { name: '小雪', lon: 240, isJie: false },
    { name: '大雪', lon: 255, isJie: true, monthBranchIdx: 0 },  // 子月
    { name: '冬至', lon: 270, isJie: false },
    { name: '小寒', lon: 285, isJie: true, monthBranchIdx: 1 },  // 丑月
    { name: '大寒', lon: 300, isJie: false },
    { name: '立春', lon: 315, isJie: true, monthBranchIdx: 2 },  // 寅月
    { name: '雨水', lon: 330, isJie: false },
    { name: '驚蟄', lon: 345, isJie: true, monthBranchIdx: 3 }   // 卯月
  ];

  // 12 節氣（決定月建）
  const JIE_TERMS = SOLAR_TERMS.filter((t) => t.isJie);

  // 十二時辰名稱
  const HOUR_BRANCH_LABELS = [
    '子時 (23:00-01:00)', '丑時 (01:00-03:00)', '寅時 (03:00-05:00)',
    '卯時 (05:00-07:00)', '辰時 (07:00-09:00)', '巳時 (09:00-11:00)',
    '午時 (11:00-13:00)', '未時 (13:00-15:00)', '申時 (15:00-17:00)',
    '酉時 (17:00-19:00)', '戌時 (19:00-21:00)', '亥時 (21:00-23:00)'
  ];

  function degToRad(d) {
    return (d * Math.PI) / 180;
  }

  function normDeg(d) {
    let x = d % 360;
    if (x < 0) x += 360;
    return x;
  }

  /**
   * 計算格里曆 UTC 時間對應的儒略日 (JD)
   */
  function utcToJD(year, month, day, hour = 0, minute = 0, second = 0) {
    let y = year;
    let m = month;
    if (m <= 2) {
      y -= 1;
      m += 12;
    }
    const A = Math.floor(y / 100);
    const B = 2 - A + Math.floor(A / 4);
    const dayFraction = (hour + minute / 60 + second / 3600) / 24;
    return (
      Math.floor(365.25 * (y + 4716)) +
      Math.floor(30.6001 * (m + 1)) +
      day +
      dayFraction +
      B -
      1524.5
    );
  }

  /**
   * 將台灣本地時間 (UTC+8) 轉為 UTC 儒略日
   */
  function twLocalToJD(year, month, day, hour = 0, minute = 0, second = 0) {
    return utcToJD(year, month, day, hour, minute, second) - 8 / 24;
  }

  /**
   * 將 UTC 儒略日轉為台灣本地時間物件 (UTC+8)
   */
  function jdToTwLocal(jdUtc) {
    const jd = jdUtc + 8 / 24 + 0.5;
    const Z = Math.floor(jd);
    const F = jd - Z;
    let A = Z;
    if (Z >= 2299161) {
      const alpha = Math.floor((Z - 1867216.25) / 36524.25);
      A = Z + 1 + alpha - Math.floor(alpha / 4);
    }
    const B = A + 1524;
    const C = Math.floor((B - 122.1) / 365.25);
    const D = Math.floor(365.25 * C);
    const E = Math.floor((B - D) / 30.6001);
    const dayFloat = B - D - Math.floor(30.6001 * E) + F;
    const day = Math.floor(dayFloat);
    const month = E < 14 ? E - 1 : E - 13;
    const year = month > 2 ? C - 4716 : C - 4715;

    let totalSeconds = Math.round((dayFloat - day) * 86400);
    if (totalSeconds >= 86400) totalSeconds = 86399;
    const hour = Math.floor(totalSeconds / 3600);
    const minute = Math.floor((totalSeconds % 3600) / 60);
    const second = totalSeconds % 60;

    return { year, month, day, hour, minute, second };
  }

  /**
   * 太陽視黃經（Jean Meeus Astronomical Algorithms Ch.25，精度 < 0.01°）
   */
  function sunApparentLongitude(jdUtc) {
    // Delta T 約 69 秒
    const jde = jdUtc + 69 / 86400;
    const T = (jde - 2451545.0) / 36525.0;
    const L0 = normDeg(280.46646 + 36000.76983 * T + 0.0003032 * T * T);
    const M = normDeg(357.52911 + 35999.05029 * T - 0.0001537 * T * T);
    const Mrad = degToRad(M);
    const C =
      (1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(Mrad) +
      (0.019993 - 0.000101 * T) * Math.sin(2 * Mrad) +
      0.000289 * Math.sin(3 * Mrad);
    const trueLon = L0 + C;
    const omega = 125.04 - 1934.136 * T;
    const appLon = trueLon - 0.00569 - 0.00478 * Math.sin(degToRad(omega));
    return normDeg(appLon);
  }

  /**
   * 求解指定西元年內，太陽抵達 targetLon 黃經的精確 UTC 儒略日
   */
  function findSolarTermJD(year, targetLon) {
    // 春分(0°)約在 3月20日，依黃經估算初始日期
    const approxDaysFromSpring = (targetLon / 360) * 365.2422;
    let jd = utcToJD(year, 3, 20, 12, 0, 0) + approxDaysFromSpring;
    // 若目標黃經 >= 285°（小寒/大寒/立春/雨水/驚蟄），對應到同一西元年的 1~3 月
    if (targetLon >= 280) {
      jd -= 365.2422;
    }
    for (let i = 0; i < 8; i++) {
      const lon = sunApparentLongitude(jd);
      let diff = targetLon - lon;
      if (diff > 180) diff -= 360;
      if (diff < -180) diff += 360;
      jd += diff / 0.98564736;
      if (Math.abs(diff) < 1e-6) break;
    }
    return jd;
  }

  /**
   * 取得指定年份前後所有 12 節氣（用於精確界定月建與節氣區間）
   */
  function getJieTermsAround(year) {
    const list = [];
    for (let y = year - 1; y <= year + 1; y++) {
      for (const term of JIE_TERMS) {
        const jd = findSolarTermJD(y, term.lon);
        list.push({
          year: y,
          name: term.name,
          lon: term.lon,
          monthBranchIdx: term.monthBranchIdx,
          jd,
          tw: jdToTwLocal(jd)
        });
      }
    }
    list.sort((a, b) => a.jd - b.jd);
    return list;
  }

  /**
   * 計算格里曆日期的整數儒略日編號 (JDN)，以中午為準
   */
  function gregorianToJDN(year, month, day) {
    const a = Math.floor((14 - month) / 12);
    const y = year + 4800 - a;
    const m = month + 12 * a - 3;
    return (
      day +
      Math.floor((153 * m + 2) / 5) +
      365 * y +
      Math.floor(y / 4) -
      Math.floor(y / 100) +
      Math.floor(y / 400) -
      32045
    );
  }

  function makePillar(stemIdx, branchIdx) {
    const s = ((stemIdx % 10) + 10) % 10;
    const b = ((branchIdx % 12) + 12) % 12;
    const stem = STEMS[s];
    const branch = BRANCHES[b];
    return {
      stemIdx: s,
      branchIdx: b,
      stem,
      branch,
      text: stem + branch,
      stemElement: STEM_ELEMENTS[stem],
      branchElement: BRANCH_ELEMENTS[branch]
    };
  }

  function parsePillarText(text) {
    if (!text || text.length < 2) return null;
    const s = STEMS.indexOf(text[0]);
    const b = BRANCHES.indexOf(text[1]);
    if (s === -1 || b === -1) return null;
    return makePillar(s, b);
  }

  /**
   * 計算日柱旬空（空亡）
   */
  function getKongWang(dayPillar) {
    const xunBranchIdx = (dayPillar.branchIdx - dayPillar.stemIdx + 12) % 12;
    const b1 = (xunBranchIdx + 10) % 12;
    const b2 = (xunBranchIdx + 11) % 12;
    const xunName = '甲' + BRANCHES[xunBranchIdx] + '旬';
    return {
      xunName,
      branches: [BRANCHES[b1], BRANCHES[b2]],
      branchIndices: [b1, b2],
      text: BRANCHES[b1] + BRANCHES[b2]
    };
  }

  /**
   * 依據傳統文王卦 / DestinyNet 命理網標準計算完整神煞表
   */
  function calculateShenSha(pillars) {
    const dayStem = pillars.day.stem;
    const dayBranch = pillars.day.branch;
    const monthBranch = pillars.month.branch;
    const kongWang = getKongWang(pillars.day);

    // 1. 天乙貴人（以日干查：甲戊庚牛羊，乙己鼠猴鄉，丙丁豬雞位，壬癸兔蛇藏，六辛逢馬虎）
    const GUI_REN_MAP = {
      甲: ['丑', '未'], 戊: ['丑', '未'], 庚: ['丑', '未'],
      乙: ['子', '申'], 己: ['子', '申'],
      丙: ['亥', '酉'], 丁: ['亥', '酉'],
      壬: ['卯', '巳'], 癸: ['卯', '巳'],
      辛: ['午', '寅']
    };

    // 2. 羊刃（台灣命理網/六爻排盤主流口訣：甲卯乙寅丙戊午，丁己巳庚酉辛申，壬子癸亥）
    const YANG_REN_MAP = {
      甲: '卯', 乙: '寅', 丙: '午', 丁: '巳', 戊: '午',
      己: '巳', 庚: '酉', 辛: '申', 壬: '子', 癸: '亥'
    };

    // 3. 祿神（以日干查）
    const LU_SHEN_MAP = {
      甲: '寅', 乙: '卯', 丙: '巳', 丁: '午', 戊: '巳',
      己: '午', 庚: '申', 辛: '酉', 壬: '亥', 癸: '子'
    };

    // 4. 文昌（以日干查）
    const WEN_CHANG_MAP = {
      甲: '巳', 乙: '午', 丙: '申', 丁: '酉', 戊: '申',
      己: '酉', 庚: '亥', 辛: '子', 壬: '寅', 癸: '卯'
    };

    // 三合局分組（以日支查驛馬、桃花、劫煞、華蓋、將星、謀星、災煞）
    function getSanHeGroup(branch) {
      if ('申子辰'.includes(branch)) return 'water'; // 申子辰水局
      if ('寅午戌'.includes(branch)) return 'fire';  // 寅午戌火局
      if ('巳酉丑'.includes(branch)) return 'metal'; // 巳酉丑金局
      return 'wood';                                  // 亥卯未木局
    }
    const group = getSanHeGroup(dayBranch);

    const YI_MA_MAP = { water: '寅', fire: '申', metal: '亥', wood: '巳' };
    const TAO_HUA_MAP = { water: '酉', fire: '卯', metal: '午', wood: '子' };
    const JIE_SHA_MAP = { water: '巳', fire: '亥', metal: '寅', wood: '申' };
    const HUA_GAI_MAP = { water: '辰', fire: '戌', metal: '丑', wood: '未' };
    const JIANG_XING_MAP = { water: '子', fire: '午', metal: '酉', wood: '卯' };
    const MOU_XING_MAP = { water: '戌', fire: '辰', metal: '未', wood: '丑' };
    const ZAI_SHA_MAP = { water: '午', fire: '子', metal: '卯', wood: '酉' };

    // 天醫（月建前一位地支）
    const monthIdx = BRANCHES.indexOf(monthBranch);
    const tianYi = BRANCHES[(monthIdx + 11) % 12];

    // 天喜（春戌夏丑秋辰冬未，以月建分四季）
    let tianXi = '戌';
    if ('寅卯辰'.includes(monthBranch)) tianXi = '戌';
    else if ('巳午未'.includes(monthBranch)) tianXi = '丑';
    else if ('申酉戌'.includes(monthBranch)) tianXi = '辰';
    else tianXi = '未';

    // 喜神（以日干查：甲己在艮乙庚乾，丙辛坤位喜神安，丁壬只在離宮坐，戊癸原在巽中看 → 方位）
    // 保留地支型神煞為主，與盤面六爻地支直接對應
    return {
      kongWang, // { xunName, branches: [b1, b2], text }
      yiMa: YI_MA_MAP[group],
      taoHua: TAO_HUA_MAP[group],
      guiRen: GUI_REN_MAP[dayStem], // array of 2 branches
      yangRen: YANG_REN_MAP[dayStem],
      luShen: LU_SHEN_MAP[dayStem],
      wenChang: WEN_CHANG_MAP[dayStem],
      jieSha: JIE_SHA_MAP[group],
      huaGai: HUA_GAI_MAP[group],
      jiangXing: JIANG_XING_MAP[group],
      mouXing: MOU_XING_MAP[group],
      zaiSha: ZAI_SHA_MAP[group],
      tianYi,
      tianXi
    };
  }

  /**
   * 根據台灣西元日期時間計算四柱干支與節氣資訊
   * @param {Object} dt { year, month, day, hour, minute, second } (UTC+8)
   * @param {Object} options { ziHourRollover: '23' | '00' }
   */
  function getFourPillars(dt, options = {}) {
    const ziRollover = options.ziHourRollover || '23';
    const { year, month, day, hour = 0, minute = 0, second = 0 } = dt;
    const jdUtc = twLocalToJD(year, month, day, hour, minute, second);

    // 1. 立春判定年柱（嚴格以立春節氣精確時刻換年）
    const lichunJD = findSolarTermJD(year, 315);
    const ganzhiYear = jdUtc >= lichunJD ? year : year - 1;
    const yearStemIdx = ((ganzhiYear - 4) % 10 + 10) % 10;
    const yearBranchIdx = ((ganzhiYear - 4) % 12 + 12) % 12;
    const yearPillar = makePillar(yearStemIdx, yearBranchIdx);

    // 2. 十二節氣判定月建（嚴格以節氣精確時刻換月）
    const jieList = getJieTermsAround(year);
    let currentJie = jieList[0];
    let nextJie = jieList[1];
    for (let i = 0; i < jieList.length - 1; i++) {
      if (jdUtc >= jieList[i].jd && jdUtc < jieList[i + 1].jd) {
        currentJie = jieList[i];
        nextJie = jieList[i + 1];
        break;
      }
    }
    const monthBranchIdx = currentJie.monthBranchIdx;
    // 五虎遁月：寅月為 offset 0
    const monthOffsetFromYin = (monthBranchIdx - 2 + 12) % 12;
    const yinStemIdx = ((yearStemIdx % 5) * 2 + 2) % 10;
    const monthStemIdx = (yinStemIdx + monthOffsetFromYin) % 10;
    const monthPillar = makePillar(monthStemIdx, monthBranchIdx);

    // 3. 日柱（依 JDN 精確計算，2000-01-01 為戊午日 index=54, JDN=2451545）
    let jdn = gregorianToJDN(year, month, day);
    const isLateZi = hour >= 23;
    if (isLateZi && ziRollover === '23') {
      jdn += 1; // 傳統命理 23:00 子時換日
    }
    const dayGanzhiIdx = ((jdn + 49) % 60 + 60) % 60;
    const dayStemIdx = dayGanzhiIdx % 10;
    const dayBranchIdx = dayGanzhiIdx % 12;
    const dayPillar = makePillar(dayStemIdx, dayBranchIdx);

    // 4. 時柱（五鼠遁時）
    const hourBranchIdx = Math.floor(((hour + 1) % 24) / 2);
    // 若選擇 00:00 午夜換日，23:00 晚子時之時干仍依「次日日干」五鼠遁起算或當日，此處以傳統晚子配次日干一致處理
    const hourBaseDayStem = isLateZi && ziRollover === '00' ? (dayStemIdx + 1) % 10 : dayStemIdx;
    const ziHourStemIdx = (hourBaseDayStem % 5) * 2;
    const hourStemIdx = (ziHourStemIdx + hourBranchIdx) % 10;
    const hourPillar = makePillar(hourStemIdx, hourBranchIdx);

    const pillars = {
      year: yearPillar,
      month: monthPillar,
      day: dayPillar,
      hour: hourPillar
    };

    const shenSha = calculateShenSha(pillars);

    return {
      datetime: { year, month, day, hour, minute, second },
      ziRollover,
      isLateZi,
      pillars,
      shenSha,
      solarTerm: {
        current: currentJie,
        next: nextJie
      }
    };
  }

  /**
   * 取得目前台灣標準時間 (UTC+8)
   */
  function getTaiwanNow() {
    const now = new Date();
    // 轉換至 UTC+8，不受使用者本機時區影響
    const utcMs = now.getTime() + now.getTimezoneOffset() * 60000;
    const tw = new Date(utcMs + 8 * 3600000);
    return {
      year: tw.getFullYear(),
      month: tw.getMonth() + 1,
      day: tw.getDate(),
      hour: tw.getHours(),
      minute: tw.getMinutes(),
      second: tw.getSeconds()
    };
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function formatTwDateTime(dt) {
    return `西元${dt.year}年${pad2(dt.month)}月${pad2(dt.day)}日 ${pad2(dt.hour)}時${pad2(dt.minute)}分${pad2(dt.second)}秒`;
  }

  function formatShortDateTime(dt) {
    return `${dt.year}/${pad2(dt.month)}/${pad2(dt.day)} ${pad2(dt.hour)}:${pad2(dt.minute)}`;
  }

  /**
   * 產生合法六十甲子陣列
   */
  function getSixtyJiazi() {
    const arr = [];
    for (let i = 0; i < 60; i++) {
      arr.push(STEMS[i % 10] + BRANCHES[i % 12]);
    }
    return arr;
  }

  global.WenWangCalendar = {
    STEMS,
    BRANCHES,
    BRANCH_ELEMENTS,
    STEM_ELEMENTS,
    HOUR_BRANCH_LABELS,
    makePillar,
    parsePillarText,
    getKongWang,
    calculateShenSha,
    getFourPillars,
    getTaiwanNow,
    formatTwDateTime,
    formatShortDateTime,
    getSixtyJiazi,
    findSolarTermJD,
    jdToTwLocal
  };
})(window);

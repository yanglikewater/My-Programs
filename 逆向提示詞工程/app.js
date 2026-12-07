/* 逆向提示詞工程 — 純前端工具
   核心流程不需要金鑰、不需要帳號、不上傳檔案。
   唯一會對外連線的情況：使用者主動按下「用 Gemini 幫我補英文提示詞」，
   且已在本機儲存自己的 Gemini 金鑰，才會把圖片（本機縮圖）傳給 Google API。 */
'use strict';
const $ = (id) => document.getElementById(id);
const toastEl = $('toast');
let toastTimer = null;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2600);
}
async function copyText(text, label) {
  try {
    await navigator.clipboard.writeText(text);
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e2) {}
    ta.remove();
  }
  toast((label || '已複製') + ' ✓');
}
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

/* ---------- 9 維度定義（依 SKILL.md 第 1 階段） ---------- */
const DIMENSIONS = [
  { id: 'd1', n: 1, title: '主體與內容', hint: '主角是誰／什麼、數量、動作、表情、服裝、道具、背景元素', chips: ['a woman', 'a man', 'two people', 'a cat', 'a city street', 'holding a pizza', 'smiling', 'wearing a suit', 'holding a cup of coffee'], zhPh: '例如：兩個穿西裝的人站在門口，左邊拿披薩、右邊拿根汁啤酒', enPh: 'e.g. two people in suits standing at a front door, one holding a pizza, one holding root beer' },
  { id: 'd2', n: 2, title: '構圖與視角', hint: '畫面比例、主體位置、景別、視角、鏡頭感（廣角／長焦／景深／魚眼）', chips: ['eye-level shot', 'low-angle shot', 'high-angle shot', 'aerial view', 'fisheye lens', 'wide-angle lens', 'shallow depth of field', 'centered composition', 'rule of thirds'], zhPh: '例如：門鈴攝影機視角、極端魚眼、圓形黑框、低角度、兩人全身置中', enPh: 'e.g. doorbell camera view, extreme fisheye lens, circular black vignette, low-angle, full-body, centered' },
  { id: 'd3', n: 3, title: '風格與媒材', hint: '寫實照片、電影感、動畫、3D 渲染、水彩、油畫、扁平插畫、賽博龐克、復古底片', chips: ['photorealistic', 'cinematic', 'anime', '3D render', 'watercolor', 'oil painting', 'flat illustration', 'cyberpunk', 'retro film', 'minimalist', 'editorial photography'], zhPh: '例如：寫實照片、隨手快照感', enPh: 'e.g. photorealistic, candid snapshot' },
  { id: 'd4', n: 4, title: '色彩與光線', hint: '主色、輔色、對比、飽和度、冷暖調、光源方向與強度、陰影', chips: ['warm tones', 'cool tones', 'golden hour', 'backlit', 'soft diffused light', 'studio lighting', 'neon light', 'high contrast', 'muted palette', 'vibrant colors'], zhPh: '例如：晴天、藍天、高飽和、正午強光、地面樹影', enPh: 'e.g. bright sunny day, clear blue sky, strong daylight, dappled tree shadows' },
  { id: 'd5', n: 5, title: '質感與細節', hint: '皮膚／材質紋理、銳利度、景深模糊、反光、粒子、決定質感的關鍵小細節', chips: ['film grain', 'ultra-detailed', 'sharp focus', 'glossy', 'matte', 'textured', 'bokeh', 'soft skin texture'], zhPh: '例如：披薩起司與餅皮紋理清楚、啤酒瓶標籤清楚、西裝反光', enPh: 'e.g. crisp food texture, clear bottle labels, subtle fabric sheen' },
  { id: 'd6', n: 6, title: '氛圍與情緒', hint: '整體感覺（寧靜、緊張、夢幻、史詩、日常）、敘事感', chips: ['cheerful', 'serene', 'tense', 'dreamy', 'epic', 'everyday life', 'humorous', 'nostalgic'], zhPh: '例如：嚴肅場合配日常外送的反差、幽默', enPh: 'e.g. humorous contrast, light-hearted everyday moment' },
  { id: 'd7', n: 7, title: '文字與排版', hint: '有文字才寫：文字內容、字體、大小層級、位置（無法辨認就寫「無法辨認」）', chips: ['"ROOT BEER"', '"REAL DRAFT"', 'bold sans-serif text', 'text on a label'], zhPh: '例如：啤酒紙盒寫 ROOT BEER、REAL DRAFT；披薩盒側面文字無法辨認', enPh: 'e.g. "ROOT BEER", "REAL DRAFT" on the carrier' },
  { id: 'd8', n: 8, title: '動態與時間（影片專用）', hint: '動作描述、速度、重複節奏、轉場方式、總長度推估、關鍵影格時間點（一次不超過 2 個同時動作）', chips: ['slow push-in', 'pull-out', 'pan left', 'tracking shot', 'walking', 'turning', 'smiling', 'slow motion', 'fast cuts', 'fade transition'], zhPh: '例如：鏡頭緩慢推近，主角轉身微笑，5 秒', enPh: 'e.g. slow push-in, subject turns and smiles, 5s' },
  { id: 'd9', n: 9, title: '技術參數（推測區）', hint: '推估比例、可能模型類型、風格強度。不知道就寫「未知 / 無法確認」，不編數字', chips: ['--ar 16:9', 'photorealistic', 'style raw'], zhPh: '例如：比例 1:1 推估；模型、seed、步數：未知 / 無法確認', enPh: 'e.g. aspect ratio 1:1 (estimated); model, seed, steps: unknown' },
];
const NEG_ITEMS = [
  { key: 'text', zh: '文字', en: 'text' },
  { key: 'watermark', zh: '浮水印', en: 'watermark' },
  { key: 'extra-fingers', zh: '多餘手指', en: 'extra fingers' },
  { key: 'blurry', zh: '模糊', en: 'blurry' },
  { key: 'distorted-face', zh: '臉部變形', en: 'distorted face' },
  { key: 'deformed-hands', zh: '手部變形', en: 'deformed hands' },
  { key: 'bad-anatomy', zh: '人體結構錯誤', en: 'bad anatomy' },
  { key: 'low-quality', zh: '低畫質', en: 'low quality' },
];
const RATIOS = [['1:1', 1], ['4:3', 4 / 3], ['3:4', 3 / 4], ['3:2', 3 / 2], ['2:3', 2 / 3], ['16:9', 16 / 9], ['9:16', 9 / 16], ['4:5', 4 / 5]];
function nearestRatio(w, h) {
  const r = w / h; let best = RATIOS[0], bd = 1e9;
  for (const item of RATIOS) { const d = Math.abs(item[1] - r); if (d < bd) { bd = d; best = item; } }
  return best[0];
}
function fmtSize(b) { if (b < 1024) return b + ' B'; if (b < 1048576) return (b / 1024).toFixed(1) + ' KB'; return (b / 1048576).toFixed(2) + ' MB'; }

/* ---------- 狀態 ---------- */
let currentFile = null, currentKind = '', suggestedRatio = '16:9';
let colourInfo = null, keyframeDataUrls = [];
let lastOutputs = {};
let lastDims = {};

/* ---------- 渲染第 1 步表單 ---------- */
function renderDims() {
  const wrap = $('dims'); wrap.innerHTML = '';
  for (const d of DIMENSIONS) {
    const box = document.createElement('div');
    box.className = 'dim'; box.id = 'dim-' + d.id;
    box.innerHTML =
      '<div class="dim-head"><h3>' + d.n + '. ' + esc(d.title) + '</h3>' +
      '<label>狀態 <select data-status="' + d.id + '"><option>觀察到</option><option>推測</option><option>無法確認</option></select></label></div>' +
      '<p class="hint">' + esc(d.hint) + '</p>' +
      '<div class="chips">' + d.chips.map((c) => '<button type="button" class="chip" data-dim="' + d.id + '" data-chip="' + esc(c) + '">' + esc(c) + '</button>').join('') + '</div>' +
      '<label class="field">中文描述<textarea data-zh="' + d.id + '" rows="2" placeholder="' + esc(d.zhPh) + '"></textarea></label>' +
      '<label class="field">英文提示詞（會進主提示詞）<textarea data-en="' + d.id + '" rows="2" placeholder="' + esc(d.enPh) + '"></textarea></label>';
    wrap.appendChild(box);
  }
  wrap.querySelectorAll('.chip').forEach((btn) => btn.addEventListener('click', () => {
    const ta = document.querySelector('textarea[data-en="' + btn.dataset.dim + '"]');
    const v = btn.dataset.chip;
    if (!ta.value.includes(v)) ta.value = ta.value ? ta.value.replace(/,\s*$/, '') + ', ' + v : v;
    ta.focus(); toast('已加入：' + v);
  }));
}
function renderNeg() {
  const wrap = $('negChecks'); wrap.innerHTML = '';
  for (const item of NEG_ITEMS) {
    const lab = document.createElement('label');
    lab.innerHTML = '<input type="checkbox" data-neg="' + item.key + '"> ' + esc(item.zh) + ' (' + esc(item.en) + ')';
    wrap.appendChild(lab);
  }
}
function getDim(id) {
  const zh = (document.querySelector('textarea[data-zh="' + id + '"]') || {}).value || '';
  const en = (document.querySelector('textarea[data-en="' + id + '"]') || {}).value || '';
  const st = (document.querySelector('select[data-status="' + id + '"]') || {}).value || '觀察到';
  return { zh: zh.trim(), en: en.trim(), status: st };
}
function setDim(id, zh, en, status) {
  const z = document.querySelector('textarea[data-zh="' + id + '"]');
  const e = document.querySelector('textarea[data-en="' + id + '"]');
  const s = document.querySelector('select[data-status="' + id + '"]');
  if (z && zh != null) z.value = zh;
  if (e && en != null) e.value = en;
  if (s && status) s.value = status;
}
function collectDims() {
  const out = {};
  for (const d of DIMENSIONS) out[d.id] = getDim(d.id);
  return out;
}

/* ---------- 範例預設 ---------- */
const PRESETS = {
  doorbell: {
    ratio: '1:1', core: '門鈴攝影機視角 + 魚眼圓框，嚴肅場合配日常外送的反差很好笑',
    top3: '魚眼圓形黑框、低角度門鈴視角、晴天強光寫實快照感',
    d1: ['兩個穿西裝的人站在門口，左邊拿披薩、右邊拿根汁啤酒', 'two people in suits standing at a front door, one holding a whole pepperoni pizza, one holding root beer', '觀察到'],
    d2: ['門鈴攝影機視角、極端魚眼、圓形黑框、低角度、兩人全身置中', 'doorbell camera view, extreme fisheye lens, circular black vignette, low-angle, full-body, centered', '觀察到'],
    d3: ['寫實照片、隨手快照感', 'photorealistic, candid snapshot', '觀察到'],
    d4: ['晴天、藍天、高飽和、正午強光、地面樹影', 'bright sunny day, clear blue sky, strong daylight, dappled tree shadows', '觀察到'],
    d5: ['披薩起司與餅皮紋理清楚、啤酒瓶標籤清楚', 'crisp food texture, clear bottle labels', '觀察到'],
    d6: ['嚴肅場合配日常外送的反差、幽默', 'humorous contrast, light-hearted everyday moment', '推測'],
    d7: ['啤酒紙盒寫 ROOT BEER、REAL DRAFT', '"ROOT BEER", "REAL DRAFT" on the carrier', '觀察到'],
    d8: ['', '', '無法確認'],
    d9: ['比例 1:1 推估；模型、seed、步數：未知 / 無法確認', 'aspect ratio 1:1 (estimated); model, seed, steps: unknown', '推測'],
  },
  portrait: {
    ratio: '3:4', core: '黃金時刻逆光 + 淺景深，電影感人像的寧靜與故事感',
    top3: '黃金時刻逆光、淺景深、電影感色調',
    d1: ['一位年輕女子側身站在窗邊，手拿一杯咖啡，望向遠方', 'a young woman standing by a window, holding a cup of coffee, looking into the distance', '觀察到'],
    d2: ['中景、平視、主體偏右三分法、淺景深', 'medium shot, eye-level, subject on the right third, shallow depth of field', '觀察到'],
    d3: ['電影感、寫實照片', 'cinematic, photorealistic', '觀察到'],
    d4: ['黃金時刻、暖色調、逆光、柔和光暈', 'golden hour, warm tones, backlit, soft glow', '觀察到'],
    d5: ['皮膚細膩、咖啡蒸氣、窗光反光', 'soft skin texture, coffee steam, window light reflection', '觀察到'],
    d6: ['寧靜、沉思、帶一點懷舊', 'serene, contemplative, slightly nostalgic', '推測'],
    d7: ['', '', '無法確認'],
    d8: ['', '', '無法確認'],
    d9: ['比例 3:4 推估；模型、seed、步數：未知 / 無法確認', 'aspect ratio 3:4 (estimated); model, seed, steps: unknown', '推測'],
  },
  cyberpunk: {
    ratio: '16:9', core: '霓虹雨夜 + 倒影，賽博龐克街景的潮濕、擁擠與未來感',
    top3: '霓虹招牌、雨夜倒影、霧氣與高對比',
    d1: ['一個穿雨衣的人走在霓虹街道上，背對鏡頭，街上有攤販與招牌', 'a person in a raincoat walking away down a neon street, street vendors and signs around', '觀察到'],
    d2: ['遠景、平視、街道引導線、主體置中偏下', 'wide shot, eye-level, street leading lines, subject centered low', '觀察到'],
    d3: ['賽博龐克、電影感、3D 渲染感', 'cyberpunk, cinematic, 3D render look', '觀察到'],
    d4: ['夜景、霓虹粉藍與橘紅對比、雨水反光、霧氣', 'night scene, neon pink-blue and orange contrast, wet reflections, haze', '觀察到'],
    d5: ['雨滴、濕地面倒影、霓虹光暈、顆粒', 'raindrops, wet pavement reflections, neon glow, film grain', '觀察到'],
    d6: ['孤獨、未來感、擁擠中的疏離', 'lonely, futuristic, alienation in a crowd', '推測'],
    d7: ['招牌上有看不懂的霓虹文字，無法逐字辨認', 'neon sign text illegible', '無法確認'],
    d8: ['', '', '無法確認'],
    d9: ['比例 16:9 推估；模型、seed、步數：未知 / 無法確認', 'aspect ratio 16:9 (estimated); model, seed, steps: unknown', '推測'],
  },
};
function applyPreset(key) {
  const p = PRESETS[key]; if (!p) return;
  for (const d of DIMENSIONS) {
    const v = p[d.id]; if (v) setDim(d.id, v[0], v[1], v[2]);
  }
  $('coreEffect').value = p.core; $('top3').value = p.top3;
  $('ratioSelect').value = p.ratio; suggestedRatio = p.ratio;
  document.getElementById('step1').scrollIntoView({ behavior: 'smooth' });
  toast('已套用範例預設，請依實際畫面修改');
}

/* ---------- 上傳 / 貼上 / 拖放 ---------- */
function handleFile(file) {
  if (!file) return;
  if (!/^(image\/(png|jpeg|webp)|video\/(mp4|webm))$/.test(file.type)) {
    toast('不支援的檔案類型，請用 PNG / JPG / WebP 圖片或 MP4 / WebM 影片'); return;
  }
  currentFile = file;
  currentKind = file.type.startsWith('video') ? 'video' : 'image';
  const url = URL.createObjectURL(file);
  $('previewArea').classList.remove('hidden');
  $('fileName').textContent = file.name;
  $('fileSize').textContent = fmtSize(file.size);
  $('fileType').textContent = file.type + '（只在本機處理，不上傳）';
  $('keyframesArea').classList.add('hidden'); $('keyframes').innerHTML = ''; keyframeDataUrls = [];
  $('colourArea').classList.add('hidden');
  if (currentKind === 'image') {
    $('imgPreview').classList.remove('hidden'); $('videoPreview').classList.add('hidden');
    $('imgPreview').src = url;
    const im = new Image();
    im.onload = () => {
      $('fileDims').textContent = im.naturalWidth + ' × ' + im.naturalHeight + ' px';
      suggestedRatio = nearestRatio(im.naturalWidth, im.naturalHeight);
      $('fileRatio').textContent = suggestedRatio;
      analyseImageElement(im);
    };
    im.src = url;
  } else {
    $('videoPreview').classList.remove('hidden'); $('imgPreview').classList.add('hidden');
    $('videoPreview').src = url;
    $('videoPreview').onloadedmetadata = () => {
      $('fileDims').textContent = $('videoPreview').videoWidth + ' × ' + $('videoPreview').videoHeight + ' px · ' + $('videoPreview').duration.toFixed(1) + ' 秒';
      suggestedRatio = nearestRatio($('videoPreview').videoWidth, $('videoPreview').videoHeight);
      $('fileRatio').textContent = suggestedRatio;
      extractKeyframes($('videoPreview'));
    };
  }
  toast('已載入：' + file.name);
}
function drawToCanvas(source, w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  c.getContext('2d').drawImage(source, 0, 0, w, h); return c;
}
function rgbToHex(r, g, b) { return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join(''); }
function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b); let h = 0, s = 0; const l = (max + min) / 2;
  if (max !== min) { const d = max - min; s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0); else if (max === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; }
  return [h, s, l];
}
/* 簡單 k-means：取樣 → 5 群 → 迭代 8 次 */
function analyseCanvas(canvas) {
  const ctx = canvas.getContext('2d');
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const pts = [];
  for (let i = 0; i < data.length; i += 16) { if (data[i + 3] > 200) pts.push([data[i], data[i + 1], data[i + 2]]); }
  if (!pts.length) return null;
  const cents = [];
  for (const p of pts) { if (!cents.some((c) => Math.abs(c[0] - p[0]) < 24 && Math.abs(c[1] - p[1]) < 24 && Math.abs(c[2] - p[2]) < 24)) cents.push(p.slice()); if (cents.length >= 5) break; }
  while (cents.length < 5) cents.push(pts[Math.floor(Math.random() * pts.length)].slice());
  let groups = [];
  for (let it = 0; it < 8; it++) {
    groups = cents.map(() => []);
    for (const p of pts) {
      let bi = 0, bd = 1e18;
      cents.forEach((c, i) => { const d = (c[0] - p[0]) ** 2 + (c[1] - p[1]) ** 2 + (c[2] - p[2]) ** 2; if (d < bd) { bd = d; bi = i; } });
      groups[bi].push(p);
    }
    cents.forEach((c, i) => { if (!groups[i].length) return; c[0] = groups[i].reduce((s, p) => s + p[0], 0) / groups[i].length; c[1] = groups[i].reduce((s, p) => s + p[1], 0) / groups[i].length; c[2] = groups[i].reduce((s, p) => s + p[2], 0) / groups[i].length; });
  }
  const total = pts.length;
  const colours = cents.map((c, i) => {
    const n = groups[i].length; const hex = rgbToHex(c[0], c[1], c[2]);
    const bright = (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
    const sat = rgbToHsl(c[0], c[1], c[2])[1];
    return { hex, pct: (n / total * 100), bright, sat };
  }).sort((a, b) => b.pct - a.pct);
  let ar = 0, ag = 0, ab = 0; for (const p of pts) { ar += p[0]; ag += p[1]; ab += p[2]; }
  ar /= total; ag /= total; ab /= total;
  const avgBright = (0.299 * ar + 0.587 * ag + 0.114 * ab) / 255;
  const avgSat = rgbToHsl(ar, ag, ab)[1];
  const tone = ar > ab + 12 ? '暖調' : (ab > ar + 12 ? '冷調' : '中性');
  return { colours, avgBright, avgSat, tone };
}
function showColours(info) {
  colourInfo = info; if (!info) return;
  $('colourArea').classList.remove('hidden');
  $('swatches').innerHTML = info.colours.map((c) =>
    '<div class="swatch"><i style="background:' + c.hex + '"></i><span>' + c.hex + '<br>' + c.pct.toFixed(1) + '% · 亮度 ' + c.bright.toFixed(2) + ' · 飽和 ' + c.sat.toFixed(2) + '</span></div>').join('');
  $('colourSummary').textContent = '整體：' + info.tone + '，平均亮度 ' + info.avgBright.toFixed(2) + '，平均飽和度 ' + info.avgSat.toFixed(2) + '。以上為本機取樣推估，僅供參考。';
}
function analyseImageElement(im) {
  const scale = Math.min(1, 120 / Math.max(im.naturalWidth, im.naturalHeight));
  const c = drawToCanvas(im, Math.max(1, Math.round(im.naturalWidth * scale)), Math.max(1, Math.round(im.naturalHeight * scale)));
  showColours(analyseCanvas(c));
}
function seekVideo(video, t) {
  return new Promise((resolve) => {
    const on = () => { video.removeEventListener('seeked', on); resolve(); };
    video.addEventListener('seeked', on); video.currentTime = Math.min(t, Math.max(0, video.duration - 0.05));
  });
}
async function extractKeyframes(video) {
  const d = video.duration; if (!d || !isFinite(d)) return;
  $('keyframesArea').classList.remove('hidden');
  const wrap = $('keyframes'); wrap.innerHTML = '';
  const times = [Math.min(0.1, d * 0.05), d * 0.5, Math.max(0, d - 0.2)];
  const labels = ['開頭', '中段', '結尾'];
  for (let i = 0; i < times.length; i++) {
    await seekVideo(video, times[i]);
    const c = drawToCanvas(video, 320, Math.round(320 * video.videoHeight / video.videoWidth));
    const url = c.toDataURL('image/jpeg', 0.85); keyframeDataUrls.push(url);
    const fig = document.createElement('figure');
    fig.innerHTML = '<img src="' + url + '" alt="' + labels[i] + '關鍵影格"><figcaption>' + labels[i] + ' · ' + times[i].toFixed(1) + 's</figcaption>';
    wrap.appendChild(fig);
    if (i === 1) showColours(analyseCanvas(drawToCanvas(video, 120, Math.round(120 * video.videoHeight / video.videoWidth))));
  }
  try { video.currentTime = 0; } catch (e) {}
}

/* ---------- 生成提示詞（第 2 步，依 SKILL.md 順序） ---------- */
function selectedNeg() { return NEG_ITEMS.filter((it) => { const el = document.querySelector('input[data-neg="' + it.key + '"]'); return el && el.checked; }); }
function joinParts(arr) { return arr.map((s) => String(s || '').trim()).filter(Boolean).join(', '); }
function generate() {
  const dims = collectDims(); lastDims = dims;
  const ratio = $('ratioSelect').value;
  const style = $('styleStrength').value, realism = $('realism').value;
  const core = $('coreEffect').value.trim(), top3 = $('top3').value.trim();
  const neg = selectedNeg();
  const negEn = neg.map((x) => x.en);
  const negText = negEn.length ? negEn.join(', ') : '';
  // A：主體+動作、場景、構圖鏡頭、風格媒材、色彩光線、氛圍、質感（只用「觀察到 / 推測」欄；無法確認不寫進主提示詞）
  const enForMain = (id) => (dims[id].status === '無法確認' ? '' : dims[id].en);
  const mainParts = [enForMain('d1'), enForMain('d2'), enForMain('d3'), enForMain('d4'), enForMain('d6'), enForMain('d5')];
  if (dims.d7.status !== '無法確認' && dims.d7.en) mainParts.push(dims.d7.en);
  if (currentKind === 'video' && dims.d8.status !== '無法確認' && dims.d8.en) mainParts.push(dims.d8.en);
  const mainBody = joinParts(mainParts);
  if (!mainBody) { toast('請先填寫至少「主體與內容」的英文欄位，或點一個範例預設'); return; }
  const A = mainBody + ' --ar ' + ratio;
  const zhParts = [dims.d1.zh, dims.d2.zh, dims.d3.zh, dims.d4.zh, dims.d6.zh, dims.d5.zh].filter((s) => s);
  const B = zhParts.join('；') + '。畫面比例 ' + ratio + '。';
  const mjNo = negText ? ' --no ' + negText : '';
  const C_MJ = A + ' --v 6.1 --style raw --chaos 5' + mjNo;
  const C_SD = 'Positive prompt:\n' + mainBody + '\n\nNegative prompt:\n' + (negText || '（未勾選明確沒有的項目，留空）') + '\n\n比例 / 步數 / CFG：依模型預設（未知 / 無法確認，不編數字）';
  const C_GEN = 'Create an image: ' + mainBody + '. ' + (dims.d7.en ? 'The image contains the text ' + dims.d7.en + '. ' : '') + 'Aspect ratio ' + ratio + ', ' + realism + ' style.';
  const motionRaw = dims.d8.en || '';
  const motion2 = motionRaw.split(/[,，]/).map((s) => s.trim()).filter(Boolean).slice(0, 2).join(', ');
  const C_VIDEO = 'Subject: ' + (dims.d1.en || '—') + '\nScene: ' + (dims.d2.en || dims.d1.en || '—') + '\nCamera movement: ' + (dims.d2.en || '—') + '\nMotion: ' + (motion2 || '—（一次不超過 2 個同時動作）') + '\nLighting: ' + (dims.d4.en || '—') + '\nDuration: ' + ($('videoDuration').value.trim() || '未指定（請填寫，不自行假設）');
  const D = negText || '（未勾選：只寫畫面裡明確沒有的東西，不要把沒看見的都列為負向）';
  const E = '畫面比例：' + ratio + '（換比例會改變構圖裁切）\n風格強度：' + style + '（越高越偏風格化、越低越貼近描述）\n寫實度：' + realism + '（影響材質與臉部細節）\n模型 / 版本 / seed / 步數 / CFG：未知 / 無法確認';
  const keepParts = joinParts([enForMain('d2'), enForMain('d3'), enForMain('d4'), enForMain('d6'), enForMain('d5')]);
  const F = '[你的主體 + 動作], [你的場景]' + (keepParts ? ', ' + keepParts : '') + ' --ar ' + ratio;
  lastOutputs = { A, B, C_MJ, C_SD, C_GEN, C_VIDEO, D, E, F, core, top3 };
  const sections = [
    ['A · 通用英文主提示詞（可直接貼到任何圖像 / 影片模型）', A],
    ['B · 繁體中文對照版', B],
    ['C1 · Midjourney', C_MJ],
    ['C2 · Stable Diffusion / Flux', C_SD],
    ['C3 · 通用圖像模型（ChatGPT / Gemini / Ideogram，自然語言版）', C_GEN],
    ['C4 · 影片模型（Sora / Runway / Kling / Pika）', C_VIDEO],
    ['D · 負向提示詞', D],
    ['E · 參數表', E],
    ['F · 換主體模板（保留風格、只換主體與場景）', F],
  ];
  const out = $('outputs'); out.innerHTML = '';
  sections.forEach(([title, text], i) => {
    const div = document.createElement('div'); div.className = 'output';
    div.innerHTML = '<div class="output-head"><h3>' + esc(title) + '</h3><button type="button" class="btn small" data-copy="' + i + '">複製</button></div><pre>' + esc(text) + '</pre>';
    out.appendChild(div);
  });
  out.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', () => copyText(sections[Number(b.dataset.copy)][1], '已複製')));
  if (core || top3) {
    const note = document.createElement('p'); note.className = 'hint';
    note.textContent = (core ? '核心效果：' + core + '　' : '') + (top3 ? '最關鍵 3 個還原要素：' + top3 : '');
    out.appendChild(note);
  }
  $('noOutputHint').classList.add('hidden');
  document.getElementById('step2').scrollIntoView({ behavior: 'smooth' });
  toast('提示詞已生成（重建推估版）');
}
function allText() {
  if (!lastOutputs.A) return '';
  const dims = lastDims;
  const lines = ['# 逆向提示詞工程 — 重建推估版', '', '⚠️ 這是重建推估版，不是原始提示詞；原提示詞無法從成品直接證實。', ''];
  if (currentFile) lines.push('參考檔案：' + currentFile.name + '（' + fmtSize(currentFile.size) + '）', '');
  if (colourInfo) lines.push('本機色彩分析：' + colourInfo.colours.map((c) => c.hex + ' ' + c.pct.toFixed(1) + '%').join('、') + '；整體' + colourInfo.tone + '。', '');
  lines.push('## 第 1 步 · 拆解', '');
  for (const d of DIMENSIONS) {
    const v = dims[d.id] || {};
    lines.push('- ' + d.n + '. ' + d.title + '（' + (v.status || '觀察到') + '）：' + (v.zh || '—') + (v.en ? ' / ' + v.en : ''));
  }
  if (lastOutputs.core) lines.push('', '核心效果：' + lastOutputs.core);
  if (lastOutputs.top3) lines.push('最關鍵 3 個還原要素：' + lastOutputs.top3);
  lines.push('', '## 第 2 步 · 提示詞', '',
    '### A 通用英文主提示詞', lastOutputs.A, '',
    '### B 繁體中文對照', lastOutputs.B, '',
    '### C1 Midjourney', lastOutputs.C_MJ, '',
    '### C2 Stable Diffusion / Flux', lastOutputs.C_SD, '',
    '### C3 通用圖像模型', lastOutputs.C_GEN, '',
    '### C4 影片模型', lastOutputs.C_VIDEO, '',
    '### D 負向提示詞', lastOutputs.D, '',
    '### E 參數表', lastOutputs.E, '',
    '### F 換主體模板', lastOutputs.F, '');
  return lines.join('\n');
}

/* ---------- 匯出 / 歷史 ---------- */
const HIST_KEY = 'rpe_history_v1';
function loadHistory() { try { return JSON.parse(localStorage.getItem(HIST_KEY) || '[]'); } catch (e) { return []; } }
function renderHistory() {
  const list = loadHistory(); const ul = $('historyList'); ul.innerHTML = '';
  if (!list.length) { ul.innerHTML = '<li><span>尚無歷史紀錄</span></li>'; return; }
  list.forEach((item, i) => {
    const li = document.createElement('li');
    li.innerHTML = '<span><strong>' + esc(item.title) + '</strong><small>' + esc(item.date) + ' · ' + esc(item.ratio || '') + '</small></span><span><button type="button" class="btn small" data-load="' + i + '">載入</button> <button type="button" class="btn ghost small" data-del="' + i + '">刪除</button></span>';
    ul.appendChild(li);
  });
  ul.querySelectorAll('[data-load]').forEach((b) => b.addEventListener('click', () => {
    const item = loadHistory()[Number(b.dataset.load)]; if (!item) return;
    for (const d of DIMENSIONS) { const v = item.dims[d.id]; if (v) setDim(d.id, v.zh, v.en, v.status); }
    $('coreEffect').value = item.core || ''; $('top3').value = item.top3 || '';
    if (item.ratio) $('ratioSelect').value = item.ratio;
    generate(); toast('已載入歷史紀錄');
  }));
  ul.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => {
    const h = loadHistory(); h.splice(Number(b.dataset.del), 1);
    localStorage.setItem(HIST_KEY, JSON.stringify(h)); renderHistory(); toast('已刪除');
  }));
}

/* ---------- 外部 AI 匯入 / 解析 ---------- */
const DIM_KEYWORDS = {
  d1: ['主體', '內容', 'subject', 'content'], d2: ['構圖', '視角', 'composition', 'camera', 'shot'],
  d3: ['風格', '媒材', 'style', 'medium'], d4: ['色彩', '光線', 'color', 'colour', 'lighting'],
  d5: ['質感', '細節', 'texture', 'detail'], d6: ['氛圍', '情緒', 'mood', 'atmosphere'],
  d7: ['文字', '排版', 'text', 'typography'], d8: ['動態', '時間', 'motion', 'duration', 'video'],
  d9: ['技術', '參數', 'technical', 'parameter', 'model'],
};
function parseImportText(text) {
  let filled = 0;
  try {
    const obj = JSON.parse(text);
    const map = { d1: ['d1', 'subject'], d2: ['d2', 'composition'], d3: ['d3', 'style'], d4: ['d4', 'color'], d5: ['d5', 'texture'], d6: ['d6', 'mood'], d7: ['d7', 'text'], d8: ['d8', 'motion'], d9: ['d9', 'technical'] };
    for (const id in map) {
      const v = obj[id] || obj[map[id][1]];
      if (v) { setDim(id, typeof v === 'string' ? v : (v.zh || ''), typeof v === 'object' ? (v.en || '') : '', '推測'); filled++; }
    }
    if (filled) return filled;
  } catch (e) {}
  const lines = String(text).split(/\r?\n/);
  for (const line of lines) {
    const clean = line.replace(/^[\s#\-*•\d.]+/, '').trim(); if (!clean) continue;
    for (const d of DIMENSIONS) {
      const kws = DIM_KEYWORDS[d.id];
      if (kws.some((k) => clean.toLowerCase().includes(k))) {
        const val = clean.split(/[:：]/).slice(1).join('：').trim() || clean;
        const cur = getDim(d.id);
        const isEn = /^[\x00-\x7F\s,.'"\-()]+$/.test(val) && /[a-zA-Z]/.test(val);
        if (isEn && !cur.en) setDim(d.id, cur.zh, val, cur.status);
        else if (!isEn && !cur.zh) setDim(d.id, val, cur.en, cur.status);
        filled++;
        break;
      }
    }
  }
  return filled;
}
const EXTERNAL_INSTRUCTION = '請分析我提供的參考圖片／影片，先不要製作任何成品。請依以下 9 個維度說明，每一項標示「觀察到 / 推測 / 無法確認」，並給中文描述 + 英文提示詞：\n1. 主體與內容\n2. 構圖與視角\n3. 風格與媒材\n4. 色彩與光線\n5. 質感與細節\n6. 氛圍與情緒\n7. 文字與排版\n8. 動態與時間（影片專用）\n9. 技術參數（推測區；模型、seed、步數不知道就寫未知 / 無法確認）\n最後寫一句核心效果，以及最關鍵的 3 個還原要素。無法讀取或觀察到的部分請明確說，不要自行補完。';

/* ---------- Gemini（選用，僅使用者主動呼叫） ---------- */
function getGeminiKey() { return localStorage.getItem('rpe_gemini_key') || ''; }
async function callGemini() {
  const key = getGeminiKey();
  if (!key) { toast('請先儲存 Gemini API 金鑰（選填功能）'); $('geminiKey').focus(); return; }
  if (!currentFile) { toast('請先上傳一張圖片'); return; }
  $('geminiStatus').textContent = '呼叫 Gemini 中…（圖片只傳給 Google API，不經本站伺服器）';
  try {
    let parts = [{ text: EXTERNAL_INSTRUCTION + '\n\n請用繁體中文回答，並在每一維度後附英文提示詞。' }];
    let base64 = null;
    const src = currentKind === 'video' ? keyframeDataUrls[1] : null;
    if (src) base64 = src.split(',')[1];
    else if (currentKind === 'image') {
      const im = $('imgPreview');
      const scale = Math.min(1, 768 / Math.max(im.naturalWidth || 768, im.naturalHeight || 768));
      const c = drawToCanvas(im, Math.max(1, Math.round((im.naturalWidth || 768) * scale)), Math.max(1, Math.round((im.naturalHeight || 768) * scale)));
      base64 = c.toDataURL('image/jpeg', 0.8).split(',')[1];
    }
    if (base64) parts.push({ inline_data: { mime_type: 'image/jpeg', data: base64 } });
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=' + encodeURIComponent(key), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts }] }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error((data.error && data.error.message) || ('HTTP ' + res.status));
    const text = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts || []).map((p) => p.text || '').join('\n');
    if (!text) throw new Error('Gemini 未回傳文字');
    $('importText').value = text;
    const n = parseImportText(text);
    $('geminiStatus').textContent = 'Gemini 已回傳，解析填入 ' + n + ' 個欄位（請檢查後再按「生成提示詞」）。';
    toast('Gemini 分析完成，已填入表單');
  } catch (e) {
    $('geminiStatus').textContent = 'Gemini 呼叫失敗：' + e.message + '（請檢查金鑰與網路；手動表單仍可完整使用）';
  }
}

/* ---------- 事件綁定 ---------- */
function init() {
  renderDims(); renderNeg(); renderHistory();
  const savedTheme = localStorage.getItem('rpe_theme');
  if (savedTheme) document.documentElement.setAttribute('data-theme', savedTheme);
  $('themeToggle').addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('rpe_theme', next);
  });
  const dz = $('dropzone');
  $('pickBtn').addEventListener('click', (e) => { e.stopPropagation(); $('fileInput').click(); });
  dz.addEventListener('click', () => $('fileInput').click());
  dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') $('fileInput').click(); });
  $('fileInput').addEventListener('change', (e) => handleFile(e.target.files[0]));
  ['dragover', 'dragenter'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('drag'); }));
  ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('drag'); }));
  dz.addEventListener('drop', (e) => handleFile(e.dataTransfer.files[0]));
  document.addEventListener('paste', (e) => {
    const items = (e.clipboardData || {}).items || [];
    for (const it of items) { if (it.type && it.type.startsWith('image/')) { handleFile(it.getAsFile()); e.preventDefault(); return; } }
  });
  $('clearFileBtn').addEventListener('click', () => {
    currentFile = null; currentKind = ''; colourInfo = null; keyframeDataUrls = [];
    $('previewArea').classList.add('hidden'); $('keyframesArea').classList.add('hidden'); $('colourArea').classList.add('hidden');
    $('imgPreview').src = ''; $('videoPreview').src = ''; $('fileInput').value = '';
    toast('已清除檔案');
  });
  $('applyRatioBtn').addEventListener('click', () => { $('ratioSelect').value = suggestedRatio; toast('已套用建議比例 ' + suggestedRatio); });
  $('applyColourBtn').addEventListener('click', () => {
    if (!colourInfo) return;
    const desc = '主色 ' + colourInfo.colours.map((c) => c.hex + ' ' + c.pct.toFixed(0) + '%').join('、') + '；整體' + colourInfo.tone + '、平均亮度 ' + colourInfo.avgBright.toFixed(2);
    const cur = getDim('d4');
    setDim('d4', cur.zh ? cur.zh + '；' + desc : desc, cur.en, cur.status);
    toast('已寫入第 4 維度');
  });
  $('loadSampleBtn').addEventListener('click', () => applyPreset('doorbell'));
  document.querySelectorAll('[data-preset]').forEach((b) => b.addEventListener('click', () => applyPreset(b.dataset.preset)));
  $('clearFormBtn').addEventListener('click', () => {
    for (const d of DIMENSIONS) setDim(d.id, '', '', '觀察到');
    $('coreEffect').value = ''; $('top3').value = '';
    document.querySelectorAll('input[data-neg]').forEach((c) => { c.checked = false; });
    toast('表單已清空');
  });
  $('generateBtn').addEventListener('click', generate);
  $('copyAllBtn').addEventListener('click', () => { const t = allText(); if (!t) { toast('請先按「生成提示詞」'); return; } copyText(t, '已複製全部'); });
  $('downloadMdBtn').addEventListener('click', () => {
    const t = allText(); if (!t) { toast('請先按「生成提示詞」'); return; }
    const blob = new Blob([t], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = '逆向提示詞-' + new Date().toISOString().slice(0, 10) + '.md'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000); toast('Markdown 已下載');
  });
  $('saveHistoryBtn').addEventListener('click', () => {
    if (!lastOutputs.A) { toast('請先按「生成提示詞」'); return; }
    const h = loadHistory();
    h.unshift({ title: (lastDims.d1 && lastDims.d1.zh ? lastDims.d1.zh.slice(0, 24) : '未命名') || '未命名', date: new Date().toLocaleString('zh-Hant'), ratio: $('ratioSelect').value, dims: lastDims, core: lastOutputs.core, top3: lastOutputs.top3, outputs: lastOutputs });
    localStorage.setItem(HIST_KEY, JSON.stringify(h.slice(0, 30)));
    renderHistory(); toast('已存入本機歷史');
  });
  $('copyExternalBtn').addEventListener('click', () => copyText(EXTERNAL_INSTRUCTION, '外部 AI 反推指令已複製'));
  $('parseImportBtn').addEventListener('click', () => {
    const n = parseImportText($('importText').value);
    toast(n ? '已解析並填入 ' + n + ' 處，請檢查後按「生成提示詞」' : '沒有解析到可填入的欄位，請確認文字包含 9 維度關鍵詞');
  });
  const savedKey = getGeminiKey();
  if (savedKey) { $('geminiKey').value = savedKey; $('geminiStatus').textContent = '已在本機儲存 Gemini 金鑰（只存在 localStorage，可隨時清除）。'; }
  $('saveKeyBtn').addEventListener('click', () => {
    const k = $('geminiKey').value.trim(); if (!k) { toast('請先輸入 Gemini API 金鑰'); return; }
    localStorage.setItem('rpe_gemini_key', k);
    $('geminiStatus').textContent = '金鑰已儲存在本機 localStorage（不會上傳到本站；清除後即刪除）。'; toast('金鑰已儲存到本機');
  });
  $('clearKeyBtn').addEventListener('click', () => {
    localStorage.removeItem('rpe_gemini_key'); $('geminiKey').value = '';
    $('geminiStatus').textContent = '金鑰已清除。沒有金鑰時，手動表單 + 本機色彩分析仍可完整使用。'; toast('金鑰已清除');
  });
  $('callGeminiBtn').addEventListener('click', callGemini);
}
document.addEventListener('DOMContentLoaded', init);

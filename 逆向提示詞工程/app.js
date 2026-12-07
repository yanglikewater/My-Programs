/* 逆向提示詞工程 — 簡化版（v2）
   頁面只有 2 步：1. 上傳圖片或影片  2. 直接逆向還原提示詞。
   拆解的 9 個維度只在內部使用（Gemini 分析 / 匯入解析 / 本機推估），
   不在頁面上顯示偵測的面向與過程。
   核心流程不需要金鑰、不需要帳號、不上傳檔案。
   唯一會對外連線的情況：使用者主動用自己的 Gemini 金鑰做 AI 看圖分析，
   且已在本機儲存金鑰，才會把圖片（本機縮圖）傳給 Google API。 */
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
function setStatus(msg) { $('statusLine').textContent = msg; }
async function copyText(text, label) {
  try { await navigator.clipboard.writeText(text); } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch (e2) {}
    ta.remove();
  }
  toast((label || '已複製') + ' ✓');
}
function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

/* ---------- 內部維度（不顯示在頁面） ---------- */
const RATIOS = [['1:1', 1], ['4:3', 4 / 3], ['3:4', 3 / 4], ['3:2', 3 / 2], ['2:3', 2 / 3], ['16:9', 16 / 9], ['9:16', 9 / 16], ['4:5', 4 / 5]];
function nearestRatio(w, h) {
  const r = w / h; let best = RATIOS[0], bd = 1e9;
  for (const item of RATIOS) { const d = Math.abs(item[1] - r); if (d < bd) { bd = d; best = item; } }
  return best[0];
}
function fmtSize(b) { if (b < 1024) return b + ' B'; if (b < 1048576) return (b / 1024).toFixed(1) + ' KB'; return (b / 1048576).toFixed(2) + ' MB'; }
function emptyDims() {
  return { d1: { en: '', zh: '' }, d2: { en: '', zh: '' }, d3: { en: '', zh: '' }, d4: { en: '', zh: '' }, d5: { en: '', zh: '' }, d6: { en: '', zh: '' }, d7: { en: '', zh: '' }, d8: { en: '', zh: '' }, d9: { en: '', zh: '' } };
}
const DEFAULT_NEG = 'no text, no watermark, no blurry, no distorted face, no extra fingers, no deformed hands';
const EXTERNAL_INSTRUCTION = '請分析我提供的參考圖片／影片，先不要製作任何成品。請依以下 9 個維度說明，每一項標示「觀察到 / 推測 / 無法確認」，並給中文描述 + 英文提示詞：\n1. 主體與內容\n2. 構圖與視角\n3. 風格與媒材\n4. 色彩與光線\n5. 質感與細節\n6. 氛圍與情緒\n7. 文字與排版\n8. 動態與時間（影片專用）\n9. 技術參數（推測區；模型、seed、步數不知道就寫未知 / 無法確認）\n最後寫一句核心效果，以及最關鍵的 3 個還原要素。無法讀取或觀察到的部分請明確說，不要自行補完。';

/* ---------- 狀態 ---------- */
let currentFile = null, currentKind = '', suggestedRatio = '16:9';
let colourInfo = null, keyframeDataUrls = [];
let lastOutputs = null, lastInternal = null, lastMode = '';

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
  keyframeDataUrls = []; colourInfo = null;
  if (currentKind === 'image') {
    $('imgPreview').classList.remove('hidden'); $('videoPreview').classList.add('hidden');
    $('imgPreview').src = url;
    const im = new Image();
    im.onload = () => {
      $('fileDims').textContent = im.naturalWidth + ' × ' + im.naturalHeight + ' px';
      suggestedRatio = nearestRatio(im.naturalWidth, im.naturalHeight);
      analyseImageElement(im);
    };
    im.src = url;
  } else {
    $('videoPreview').classList.remove('hidden'); $('imgPreview').classList.add('hidden');
    $('videoPreview').src = url;
    $('videoPreview').onloadedmetadata = () => {
      $('fileDims').textContent = $('videoPreview').videoWidth + ' × ' + $('videoPreview').videoHeight + ' px · ' + $('videoPreview').duration.toFixed(1) + ' 秒';
      suggestedRatio = nearestRatio($('videoPreview').videoWidth, $('videoPreview').videoHeight);
      extractKeyframes($('videoPreview'));
    };
  }
  setStatus('已上傳：' + file.name + '。按「直接逆向還原提示詞」即可出結果。');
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
/* 本機色彩分析（內部使用，不顯示）：取樣 → 5 群 k-means，迭代 8 次 */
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
  const toneEn = tone === '暖調' ? 'warm tones' : (tone === '冷調' ? 'cool tones' : 'neutral tones');
  return { colours, avgBright, avgSat, tone, toneEn };
}
function analyseImageElement(im) {
  const scale = Math.min(1, 120 / Math.max(im.naturalWidth, im.naturalHeight));
  const c = drawToCanvas(im, Math.max(1, Math.round(im.naturalWidth * scale)), Math.max(1, Math.round(im.naturalHeight * scale)));
  colourInfo = analyseCanvas(c);
}
function seekVideo(video, t) {
  return new Promise((resolve) => {
    const on = () => { video.removeEventListener('seeked', on); resolve(); };
    video.addEventListener('seeked', on); video.currentTime = Math.min(t, Math.max(0, video.duration - 0.05));
  });
}
async function extractKeyframes(video) {
  const d = video.duration; if (!d || !isFinite(d)) return;
  const times = [Math.min(0.1, d * 0.05), d * 0.5, Math.max(0, d - 0.2)];
  for (let i = 0; i < times.length; i++) {
    await seekVideo(video, times[i]);
    const c = drawToCanvas(video, 320, Math.round(320 * video.videoHeight / video.videoWidth));
    keyframeDataUrls.push(c.toDataURL('image/jpeg', 0.85));
    if (i === 1) colourInfo = analyseCanvas(drawToCanvas(video, 120, Math.round(120 * video.videoHeight / video.videoWidth)));
  }
  try { video.currentTime = 0; } catch (e) {}
}

/* ---------- 範例預設（內部填入，直接生成） ---------- */
const PRESETS = {
  doorbell: {
    desc: '兩個穿西裝的人站在門口，左邊拿披薩、右邊拿根汁啤酒，門鈴魚眼視角',
    dims: { d1: { en: 'two people in suits standing at a front door, one holding a whole pepperoni pizza, one holding root beer', zh: '兩個穿西裝的人站在門口，左邊拿披薩、右邊拿根汁啤酒' }, d2: { en: 'doorbell camera view, extreme fisheye lens, circular black vignette, low-angle, full-body, centered', zh: '門鈴攝影機視角、極端魚眼、圓形黑框、低角度、兩人全身置中' }, d3: { en: 'photorealistic, candid snapshot', zh: '寫實照片、隨手快照感' }, d4: { en: 'bright sunny day, clear blue sky, strong daylight, dappled tree shadows', zh: '晴天、藍天、高飽和、正午強光、地面樹影' }, d5: { en: 'crisp food texture, clear bottle labels', zh: '披薩起司與餅皮紋理清楚、啤酒瓶標籤清楚' }, d6: { en: 'humorous contrast, light-hearted everyday moment', zh: '嚴肅場合配日常外送的反差、幽默' }, d7: { en: '"ROOT BEER", "REAL DRAFT" on the carrier', zh: '啤酒紙盒寫 ROOT BEER、REAL DRAFT' }, d8: { en: '', zh: '' }, d9: { en: 'aspect ratio 1:1 (estimated); model, seed, steps: unknown', zh: '比例 1:1 推估；模型、seed、步數：未知 / 無法確認' } },
    ratio: '1:1', core: '門鈴攝影機視角 + 魚眼圓框，嚴肅場合配日常外送的反差很好笑', top3: '魚眼圓形黑框、低角度門鈴視角、晴天強光寫實快照感',
  },
};
function applySample() {
  const p = PRESETS.doorbell;
  $('subjectDesc').value = p.desc;
  suggestedRatio = p.ratio;
  renderOutputs(buildOutputs(p.dims, p.ratio, p.core, p.top3, '範例'));
  setStatus('已用範例生成：門鈴魚眼街景。換成自己的圖片，請先上傳再按「直接逆向還原提示詞」。');
}

/* ---------- 生成提示詞（內部維度 → A–F，只顯示結果） ---------- */
function joinParts(arr) { return arr.map((s) => String(s || '').trim()).filter(Boolean).join(', '); }
function buildOutputs(dims, ratio, core, top3, mode) {
  const mainParts = [dims.d1.en, dims.d2.en, dims.d3.en, dims.d4.en, dims.d6.en, dims.d5.en];
  if (dims.d7.en) mainParts.push(dims.d7.en);
  if (currentKind === 'video' && dims.d8.en) mainParts.push(dims.d8.en);
  const mainBody = joinParts(mainParts);
  const A = mainBody + ' --ar ' + ratio;
  const zhParts = [dims.d1.zh, dims.d2.zh, dims.d3.zh, dims.d4.zh, dims.d6.zh, dims.d5.zh].filter((s) => s);
  const B = (zhParts.length ? zhParts.join('；') + '。' : '') + '畫面比例 ' + ratio + '。';
  const C_MJ = A + ' --v 6.1 --style raw --chaos 5 --no ' + DEFAULT_NEG;
  const C_SD = 'Positive prompt:\n' + mainBody + '\n\nNegative prompt:\n' + DEFAULT_NEG + '\n\n比例 / 步數 / CFG：依模型預設（未知 / 無法確認，不編數字）';
  const C_GEN = 'Create an image: ' + mainBody + '. ' + (dims.d7.en ? 'The image contains the text ' + dims.d7.en + '. ' : '') + 'Aspect ratio ' + ratio + '.';
  const motion2 = (dims.d8.en || '').split(/[,，]/).map((s) => s.trim()).filter(Boolean).slice(0, 2).join(', ');
  const C_VIDEO = 'Subject: ' + (dims.d1.en || '—') + '\nScene: ' + (dims.d2.en || dims.d1.en || '—') + '\nCamera movement: ' + (dims.d2.en || '—') + '\nMotion: ' + (motion2 || '—（一次不超過 2 個同時動作）') + '\nLighting: ' + (dims.d4.en || '—') + '\nDuration: 未指定（請填寫，不自行假設）';
  const D = DEFAULT_NEG;
  const E = '畫面比例：' + ratio + '（換比例會改變構圖裁切）\n風格強度：中（越高越偏風格化、越低越貼近描述）\n寫實度：寫實（影響材質與臉部細節）\n模型 / 版本 / seed / 步數 / CFG：未知 / 無法確認';
  const keepParts = joinParts([dims.d2.en, dims.d3.en, dims.d4.en, dims.d6.en, dims.d5.en]);
  const F = '[你的主體 + 動作], [你的場景]' + (keepParts ? ', ' + keepParts : '') + ' --ar ' + ratio;
  return { A, B, C_MJ, C_SD, C_GEN, C_VIDEO, D, E, F, core: core || '', top3: top3 || '', mode: mode || '', ratio };
}
function renderOutputs(outputs) {
  lastOutputs = outputs;
  const sections = [
    ['A · 通用英文主提示詞（可直接貼到任何圖像 / 影片模型）', outputs.A],
    ['B · 繁體中文對照版', outputs.B],
    ['C1 · Midjourney', outputs.C_MJ],
    ['C2 · Stable Diffusion / Flux', outputs.C_SD],
    ['C3 · 通用圖像模型（ChatGPT / Gemini / Ideogram，自然語言版）', outputs.C_GEN],
    ['C4 · 影片模型（Sora / Runway / Kling / Pika）', outputs.C_VIDEO],
    ['D · 負向提示詞', outputs.D],
    ['E · 參數表', outputs.E],
    ['F · 換主體模板（保留風格、只換主體與場景）', outputs.F],
  ];
  const out = $('outputs'); out.innerHTML = '';
  sections.forEach(([title, text], i) => {
    const div = document.createElement('div'); div.className = 'output';
    div.innerHTML = '<div class="output-head"><h3>' + esc(title) + '</h3><button type="button" class="btn small" data-copy="' + i + '">複製</button></div><pre>' + esc(text) + '</pre>';
    out.appendChild(div);
  });
  out.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', () => copyText(sections[Number(b.dataset.copy)][1], '已複製')));
  const note = document.createElement('p'); note.className = 'hint';
  note.textContent = (outputs.core ? '核心效果：' + outputs.core + '　' : '') + (outputs.top3 ? '最關鍵 3 個還原要素：' + outputs.top3 + '　' : '') + (outputs.mode === '本機推估' ? '本次為本機推估版：風格以寫實為預設，未經 AI 看圖確認，請自行修改。' : outputs.mode === 'Gemini AI 分析' ? '本次由 Gemini 看圖分析後重建。' : outputs.mode === '外部 AI 匯入' ? '本次由你貼回的外部 AI 分析重建。' : '');
  out.appendChild(note);
  document.getElementById('step2').scrollIntoView({ behavior: 'smooth' });
  toast('提示詞已生成（重建推估版）');
}
function allText() {
  if (!lastOutputs) return '';
  const o = lastOutputs;
  const lines = ['# 逆向提示詞工程 — 重建推估版', '', '⚠️ 這是重建推估版，不是原始提示詞；原提示詞無法從成品直接證實。', ''];
  if (currentFile) lines.push('參考檔案：' + currentFile.name + '（' + fmtSize(currentFile.size) + '）', '');
  lines.push('### A 通用英文主提示詞', o.A, '', '### B 繁體中文對照', o.B, '', '### C1 Midjourney', o.C_MJ, '', '### C2 Stable Diffusion / Flux', o.C_SD, '', '### C3 通用圖像模型', o.C_GEN, '', '### C4 影片模型', o.C_VIDEO, '', '### D 負向提示詞', o.D, '', '### E 參數表', o.E, '', '### F 換主體模板', o.F, '');
  return lines.join('\n');
}

/* ---------- 本機推估（無金鑰時）：一句話描述 + 本機比例與色調 ---------- */
function fallbackDims() {
  const desc = $('subjectDesc').value.trim();
  const dims = emptyDims();
  const isEn = /^[\x00-\x7F\s,.'"\-()]+$/.test(desc) && /[a-zA-Z]/.test(desc);
  if (isEn) { dims.d1.en = desc; dims.d1.zh = ''; } else { dims.d1.zh = desc; dims.d1.en = desc; }
  dims.d3.en = 'photorealistic';
  dims.d3.zh = '寫實（本機預設，未經 AI 確認）';
  if (colourInfo) {
    const brightWord = colourInfo.avgBright > 0.6 ? 'bright' : (colourInfo.avgBright < 0.35 ? 'low-key' : 'balanced');
    dims.d4.en = colourInfo.toneEn + ', ' + brightWord + ' lighting, dominant colors ' + colourInfo.colours.slice(0, 3).map((c) => c.hex).join(', ');
    dims.d4.zh = '整體' + colourInfo.tone + '、平均亮度 ' + colourInfo.avgBright.toFixed(2) + '、主色 ' + colourInfo.colours.slice(0, 3).map((c) => c.hex).join('、');
  }
  return dims;
}

/* ---------- Gemini（選用，僅使用者主動按生成且有金鑰時） ---------- */
function getGeminiKey() { return localStorage.getItem('rpe_gemini_key') || ''; }
async function geminiAnalyse() {
  const key = getGeminiKey();
  let base64 = null;
  const src = currentKind === 'video' ? keyframeDataUrls[1] : null;
  if (src) base64 = src.split(',')[1];
  else if (currentKind === 'image') {
    const im = $('imgPreview');
    const scale = Math.min(1, 768 / Math.max(im.naturalWidth || 768, im.naturalHeight || 768));
    const c = drawToCanvas(im, Math.max(1, Math.round((im.naturalWidth || 768) * scale)), Math.max(1, Math.round((im.naturalHeight || 768) * scale)));
    base64 = c.toDataURL('image/jpeg', 0.8).split(',')[1];
  }
  if (!base64) throw new Error('沒有可分析的圖片');
  const instruction = EXTERNAL_INSTRUCTION + '\n\n請只回傳 JSON，不要有其他文字，格式如下：\n{"subject_en": "...", "subject_zh": "...", "composition_en": "...", "style_en": "...", "color_en": "...", "texture_en": "...", "mood_en": "...", "text_en": "...", "motion_en": "...", "ratio": "16:9", "core_effect_zh": "...", "top3_zh": "..."}\n不知道的欄位請寫空字串或 "未知 / 無法確認"，不要編造模型、seed、步數。';
  const parts = [{ text: instruction }];
  parts.push({ inline_data: { mime_type: 'image/jpeg', data: base64 } });
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=' + encodeURIComponent(key), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contents: [{ parts }] }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error((data.error && data.error.message) || ('HTTP ' + res.status));
  const text = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts || []).map((p) => p.text || '').join('\n');
  if (!text) throw new Error('Gemini 未回傳文字');
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('Gemini 回傳不是 JSON，請重試或改用一句話描述');
  const obj = JSON.parse(m[0]);
  const dims = emptyDims();
  dims.d1.en = obj.subject_en || ''; dims.d1.zh = obj.subject_zh || '';
  dims.d2.en = obj.composition_en || '';
  dims.d3.en = obj.style_en || '';
  dims.d4.en = obj.color_en || '';
  dims.d5.en = obj.texture_en || '';
  dims.d6.en = obj.mood_en || '';
  dims.d7.en = obj.text_en || '';
  dims.d8.en = obj.motion_en || '';
  return { dims, ratio: obj.ratio || suggestedRatio, core: obj.core_effect_zh || '', top3: obj.top3_zh || '' };
}

/* ---------- 外部 AI 匯入解析（內部使用，不顯示過程） ---------- */
const DIM_KEYWORDS = {
  d1: ['主體', '內容', 'subject', 'content'], d2: ['構圖', '視角', 'composition', 'camera', 'shot'],
  d3: ['風格', '媒材', 'style', 'medium'], d4: ['色彩', '光線', 'color', 'colour', 'lighting'],
  d5: ['質感', '細節', 'texture', 'detail'], d6: ['氛圍', '情緒', 'mood', 'atmosphere'],
  d7: ['文字', '排版', 'text', 'typography'], d8: ['動態', '時間', 'motion', 'duration', 'video'],
  d9: ['技術', '參數', 'technical', 'parameter', 'model'],
};
function parseImportToDims(text) {
  const dims = emptyDims(); let filled = 0;
  try {
    const obj = JSON.parse(text);
    const map = { d1: 'subject', d2: 'composition', d3: 'style', d4: 'color', d5: 'texture', d6: 'mood', d7: 'text', d8: 'motion', d9: 'technical' };
    for (const id in map) {
      const v = obj[id] || obj[map[id]];
      if (v) { if (typeof v === 'string') dims[id].en = v; else { dims[id].en = v.en || ''; dims[id].zh = v.zh || ''; } filled++; }
    }
    if (filled) return { dims, filled };
  } catch (e) {}
  const lines = String(text).split(/\r?\n/);
  for (const line of lines) {
    const clean = line.replace(/^[\s#\-*•\d.]+/, '').trim(); if (!clean) continue;
    for (const id of Object.keys(DIM_KEYWORDS)) {
      if (DIM_KEYWORDS[id].some((k) => clean.toLowerCase().includes(k))) {
        const val = clean.split(/[:：]/).slice(1).join('：').trim() || clean;
        const isEn = /^[\x00-\x7F\s,.'"\-()]+$/.test(val) && /[a-zA-Z]/.test(val);
        if (isEn && !dims[id].en) dims[id].en = val; else if (!isEn && !dims[id].zh) dims[id].zh = val;
        filled++;
        break;
      }
    }
  }
  return { dims, filled };
}

/* ---------- 主流程：直接生成 ---------- */
async function generateDirect() {
  const btn = $('generateBtn');
  btn.disabled = true;
  try {
    if (!currentFile && !$('subjectDesc').value.trim() && !$('importText').value.trim()) {
      setStatus('請先上傳圖片或影片，或按「沒有圖片？先用範例試一次」。');
      toast('請先上傳圖片或影片'); return;
    }
    const key = getGeminiKey();
    if (key && currentFile) {
      setStatus('Gemini 正在看圖分析中…（圖片縮圖只傳給 Google API）');
      const result = await geminiAnalyse();
      lastInternal = result.dims;
      renderOutputs(buildOutputs(result.dims, result.ratio || suggestedRatio, result.core, result.top3, 'Gemini AI 分析'));
      setStatus('已生成（Gemini AI 分析）。');
      return;
    }
    const desc = $('subjectDesc').value.trim();
    if (!desc && !currentFile) { setStatus('請用一句話描述畫面，或上傳圖片。'); toast('請用一句話描述畫面'); return; }
    if (!desc && currentFile) {
      setStatus('沒有金鑰時，請用一句話描述畫面（上面那欄），或到「進階」貼入自己的 Gemini 金鑰再按一次。');
      toast('請用一句話描述畫面，或填入 Gemini 金鑰'); return;
    }
    lastInternal = fallbackDims();
    renderOutputs(buildOutputs(lastInternal, suggestedRatio, '', '', '本機推估'));
    setStatus('已生成（本機推估版）。想更準確，請到「進階」填入 Gemini 金鑰再按一次。');
  } catch (e) {
    setStatus('生成失敗：' + e.message + '。請重試，或改用一句話描述生成。');
    toast('生成失敗：' + e.message);
  } finally { btn.disabled = false; }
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
    const item = loadHistory()[Number(b.dataset.load)]; if (!item || !item.outputs) return;
    renderOutputs(item.outputs); setStatus('已載入歷史紀錄。');
  }));
  ul.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => {
    const h = loadHistory(); h.splice(Number(b.dataset.del), 1);
    localStorage.setItem(HIST_KEY, JSON.stringify(h)); renderHistory(); toast('已刪除');
  }));
}

/* ---------- 事件綁定 ---------- */
function init() {
  renderHistory();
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
    $('previewArea').classList.add('hidden');
    $('imgPreview').src = ''; $('videoPreview').src = ''; $('fileInput').value = '';
    setStatus('已清除檔案。'); toast('已清除檔案');
  });
  $('loadSampleBtn').addEventListener('click', applySample);
  $('generateBtn').addEventListener('click', generateDirect);
  $('copyAllBtn').addEventListener('click', () => { const t = allText(); if (!t) { toast('請先按「直接逆向還原提示詞」'); return; } copyText(t, '已複製全部'); });
  $('downloadMdBtn').addEventListener('click', () => {
    const t = allText(); if (!t) { toast('請先按「直接逆向還原提示詞」'); return; }
    const blob = new Blob([t], { type: 'text/markdown;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
    a.download = '逆向提示詞-' + new Date().toISOString().slice(0, 10) + '.md'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000); toast('Markdown 已下載');
  });
  $('saveHistoryBtn').addEventListener('click', () => {
    if (!lastOutputs) { toast('請先按「直接逆向還原提示詞」'); return; }
    const h = loadHistory();
    h.unshift({ title: ($('subjectDesc').value.trim() || (currentFile ? currentFile.name : '未命名')).slice(0, 24), date: new Date().toLocaleString('zh-Hant'), ratio: lastOutputs.ratio, outputs: lastOutputs });
    localStorage.setItem(HIST_KEY, JSON.stringify(h.slice(0, 30)));
    renderHistory(); toast('已存入本機歷史');
  });
  $('copyExternalBtn').addEventListener('click', () => copyText(EXTERNAL_INSTRUCTION, '外部 AI 反推指令已複製'));
  $('parseImportBtn').addEventListener('click', () => {
    const text = $('importText').value.trim();
    if (!text) { toast('請先貼上外部 AI 的分析結果'); return; }
    const { dims, filled } = parseImportToDims(text);
    if (!filled) { toast('沒有解析到可用的內容，請確認文字包含主體、構圖、風格等關鍵詞'); return; }
    lastInternal = dims;
    renderOutputs(buildOutputs(dims, suggestedRatio, '', '', '外部 AI 匯入'));
    setStatus('已用貼回的外部 AI 結果生成。');
  });
  const savedKey = getGeminiKey();
  if (savedKey) $('geminiKey').value = savedKey;
  $('saveKeyBtn').addEventListener('click', () => {
    const k = $('geminiKey').value.trim(); if (!k) { toast('請先輸入 Gemini API 金鑰'); return; }
    localStorage.setItem('rpe_gemini_key', k); toast('金鑰已儲存到本機');
  });
  $('clearKeyBtn').addEventListener('click', () => {
    localStorage.removeItem('rpe_gemini_key'); $('geminiKey').value = ''; toast('金鑰已清除');
  });
}
document.addEventListener('DOMContentLoaded', init);

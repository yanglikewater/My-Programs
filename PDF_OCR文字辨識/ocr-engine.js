/* =========================================================
   DocSight OCR — PDF Rasterizer & Sequential OCR Engine
   Uses PDF.js v3 + Tesseract.js v5 completely client-side
   ========================================================= */

(function (global) {
  'use strict';

  const PDFJS_WORKER_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
  const PDFJS_CMAP_URL = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/cmaps/';

  const CJK_CHAR_CLASS =
    '\\u3000-\\u303f\\u3040-\\u309f\\u30a0-\\u30ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff\\uff00-\\uffef';
  const CJK_SPACE_RE = new RegExp(`([${CJK_CHAR_CLASS}])[ \\t]+(?=[${CJK_CHAR_CLASS}])`, 'g');
  const CJK_PUNCT_LEFT_RE = new RegExp(`[ \\t]+([，。、；：？！）】》」』])`, 'g');
  const CJK_PUNCT_RIGHT_RE = new RegExp(`([（【《「『])[ \\t]+`, 'g');

  const STATUS_MAP = {
    'loading tesseract core': '正在載入 OCR 核心引擎...',
    'initializing tesseract': '正在初始化辨識環境...',
    'loading language traineddata': '正在下載並快取語言模型（首次需數秒）...',
    'initialized tesseract': 'OCR 引擎初始化完成',
    'initializing api': '正在準備辨識介面...',
    'recognizing text': '正在辨識文字...'
  };

  function translateTesseractStatus(status) {
    if (!status) return '處理中...';
    const key = String(status).toLowerCase();
    return STATUS_MAP[key] || status;
  }

  /**
   * Clean OCR recognized text: normalize line endings and optionally remove
   * spurious horizontal spaces between CJK characters.
   */
  function cleanOcrText(rawText, options) {
    if (!rawText) return '';
    const opts = options || {};
    let text = String(rawText).replace(/\r\n/g, '\n').replace(/\r/g, '\n');

    // Strip trailing horizontal whitespace on every line
    text = text
      .split('\n')
      .map((line) => line.replace(/[ \t]+$/g, ''))
      .join('\n');

    if (opts.cleanCjkSpaces !== false) {
      // Run twice to catch consecutive single-char CJK runs
      text = text.replace(CJK_SPACE_RE, '$1').replace(CJK_SPACE_RE, '$1');
      text = text.replace(CJK_PUNCT_LEFT_RE, '$1').replace(CJK_PUNCT_RIGHT_RE, '$1');
    }

    // Collapse excessive blank lines
    text = text.replace(/\n{3,}/g, '\n\n');
    return text.trim();
  }

  /**
   * Apply gentle grayscale + contrast enhancement on a copy of the source canvas
   * to boost OCR accuracy on scanned pages without eroding thin CJK strokes.
   */
  function createEnhancedOcrCanvas(sourceCanvas) {
    const w = sourceCanvas.width;
    const h = sourceCanvas.height;
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(sourceCanvas, 0, 0);

    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;
    const contrast = 1.28;
    const intercept = 128 * (1 - contrast);

    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      let v = lum * contrast + intercept;
      // Gently brighten near-white paper backgrounds to clean white
      if (v > 235) v = 255;
      else if (v < 0) v = 0;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
    }

    ctx.putImageData(imgData, 0, 0);
    return out;
  }

  /**
   * Generate a lightweight thumbnail data URL from a rendered canvas.
   */
  function createThumbnailDataUrl(sourceCanvas, maxWidth) {
    const targetW = Math.min(sourceCanvas.width, maxWidth || 220);
    const ratio = targetW / sourceCanvas.width;
    const targetH = Math.max(1, Math.round(sourceCanvas.height * ratio));
    const thumb = document.createElement('canvas');
    thumb.width = targetW;
    thumb.height = targetH;
    const ctx = thumb.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(sourceCanvas, 0, 0, targetW, targetH);
    return thumb.toDataURL('image/jpeg', 0.78);
  }

  /**
   * Draw an HTMLImageElement onto a canvas with optional 90-degree rotation.
   */
  function renderImageToCanvas(img, rotationDeg) {
    const rot = ((rotationDeg || 0) % 360 + 360) % 360;
    const swap = rot === 90 || rot === 270;
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;

    const canvas = document.createElement('canvas');
    canvas.width = swap ? h : w;
    canvas.height = swap ? w : h;

    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    ctx.restore();
    return canvas;
  }

  function loadImageFromFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error(`無法讀取圖片檔案：${file.name}`));
      };
      img.src = url;
    });
  }

  let resolvedPdfWorkerUrl = null;

  async function ensurePdfWorkerReady() {
    if (resolvedPdfWorkerUrl) {
      global.pdfjsLib.GlobalWorkerOptions.workerSrc = resolvedPdfWorkerUrl;
      return;
    }

    // Wrap cross-origin CDN worker in a same-origin Blob URL so PDF.js works
    // reliably both on http(s):// and when opened directly via file://
    try {
      const resp = await fetch(PDFJS_WORKER_URL, { mode: 'cors' });
      if (resp.ok) {
        const scriptText = await resp.text();
        const blob = new Blob([scriptText], { type: 'application/javascript' });
        resolvedPdfWorkerUrl = URL.createObjectURL(blob);
        global.pdfjsLib.GlobalWorkerOptions.workerSrc = resolvedPdfWorkerUrl;
        return;
      }
    } catch (_) {
      // Fallback to direct CDN URL
    }

    resolvedPdfWorkerUrl = PDFJS_WORKER_URL;
    global.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
  }

  function ensureLibrariesReady() {
    if (!global.pdfjsLib) {
      throw new Error('PDF.js 函式庫尚未載入，請確認網路連線後重新整理頁面。');
    }
    if (!global.Tesseract) {
      throw new Error('Tesseract.js OCR 引擎尚未載入，請確認網路連線後重新整理頁面。');
    }
    if (!global.pdfjsLib.GlobalWorkerOptions.workerSrc) {
      global.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER_URL;
    }
  }

  class OcrEngine {
    constructor() {
      this.worker = null;
      this.workerLang = null;
      this.pdfDoc = null;
      this.imageSources = null;
      this.sourceType = null; // 'pdf' | 'images'
      this.activeLogger = null;
    }

    async loadPdfFile(file) {
      ensureLibrariesReady();
      await ensurePdfWorkerReady();
      await this.disposeDocument();

      const arrayBuffer = await file.arrayBuffer();
      const loadingTask = global.pdfjsLib.getDocument({
        data: arrayBuffer,
        cMapUrl: PDFJS_CMAP_URL,
        cMapPacked: true
      });

      this.pdfDoc = await loadingTask.promise;
      this.sourceType = 'pdf';
      return {
        pageCount: this.pdfDoc.numPages,
        sourceType: 'pdf'
      };
    }

    async loadImageFiles(files) {
      ensureLibrariesReady();
      await this.disposeDocument();

      const sorted = Array.from(files).sort((a, b) =>
        a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
      );

      const loadedImages = [];
      for (const f of sorted) {
        const img = await loadImageFromFile(f);
        loadedImages.push({ file: f, img });
      }

      this.imageSources = loadedImages;
      this.sourceType = 'images';
      return {
        pageCount: loadedImages.length,
        sourceType: 'images'
      };
    }

    /**
     * Render a 1-based page index to canvas + preview + thumbnail.
     */
    async renderPage(pageNum, options) {
      const opts = options || {};
      const scale = Number(opts.scale) || 2.0;
      const extraRotation = Number(opts.rotation) || 0;

      let canvas;

      if (this.sourceType === 'pdf') {
        if (!this.pdfDoc) throw new Error('尚未載入 PDF 文件');
        const page = await this.pdfDoc.getPage(pageNum);
        const totalRotation = ((page.rotate || 0) + extraRotation) % 360;
        const viewport = page.getViewport({ scale, rotation: totalRotation });

        canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));

        const ctx = canvas.getContext('2d', { alpha: false });
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        await page.render({ canvasContext: ctx, viewport }).promise;
      } else if (this.sourceType === 'images') {
        if (!this.imageSources || !this.imageSources[pageNum - 1]) {
          throw new Error(`找不到第 ${pageNum} 張圖片`);
        }
        canvas = renderImageToCanvas(this.imageSources[pageNum - 1].img, extraRotation);
      } else {
        throw new Error('尚未載入任何檔案');
      }

      const previewUrl = canvas.toDataURL('image/jpeg', 0.86);
      const thumbUrl = createThumbnailDataUrl(canvas, 210);
      const ocrCanvas = opts.enhanceImage ? createEnhancedOcrCanvas(canvas) : canvas;

      return {
        ocrCanvas,
        previewUrl,
        thumbUrl,
        width: canvas.width,
        height: canvas.height
      };
    }

    async ensureWorker(lang, onProgress) {
      ensureLibrariesReady();
      this.activeLogger = onProgress || null;

      if (this.worker && this.workerLang === lang) {
        return this.worker;
      }

      await this.terminateWorker();

      if (onProgress) {
        onProgress({
          status: 'loading language traineddata',
          statusText: translateTesseractStatus('loading language traineddata'),
          progress: 0.05
        });
      }

      const self = this;
      this.worker = await global.Tesseract.createWorker(lang, 1, {
        logger: function (msg) {
          if (typeof self.activeLogger === 'function') {
            self.activeLogger({
              status: msg.status,
              statusText: translateTesseractStatus(msg.status),
              progress: typeof msg.progress === 'number' ? msg.progress : 0
            });
          }
        }
      });
      this.workerLang = lang;
      return this.worker;
    }

    /**
     * Run OCR on a single rendered canvas using the active worker.
     */
    async recognizeCanvas(canvas, lang, options, onProgress) {
      const worker = await this.ensureWorker(lang, onProgress);
      this.activeLogger = onProgress || null;

      const result = await worker.recognize(canvas);
      const rawText = (result && result.data && result.data.text) || '';
      const confidence =
        result && result.data && typeof result.data.confidence === 'number'
          ? Math.round(result.data.confidence)
          : 0;

      const cleanedText = cleanOcrText(rawText, options);
      return {
        text: cleanedText,
        rawText,
        confidence
      };
    }

    async terminateWorker() {
      if (this.worker) {
        const w = this.worker;
        this.worker = null;
        this.workerLang = null;
        try {
          await w.terminate();
        } catch (_) {
          // Ignore termination errors
        }
      }
    }

    async disposeDocument() {
      if (this.pdfDoc) {
        try {
          await this.pdfDoc.destroy();
        } catch (_) {
          // Ignore destroy errors
        }
        this.pdfDoc = null;
      }
      this.imageSources = null;
      this.sourceType = null;
    }
  }

  global.OcrEngineModule = {
    OcrEngine,
    cleanOcrText,
    translateTesseractStatus
  };
})(window);

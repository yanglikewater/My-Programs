/* =========================================================
   DocSight OCR — TXT, Markdown & Pure-JS OOXML DOCX Exporters
   Zero external dependencies; produces standards-compliant files
   ========================================================= */

(function (global) {
  'use strict';

  const textEncoder = new TextEncoder();

  // Precompute standard IEEE 802.3 CRC32 table for ZIP archive creation
  const CRC32_TABLE = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    CRC32_TABLE[i] = c >>> 0;
  }

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function getDosDateTime(date) {
    const d = date || new Date();
    const year = Math.max(1980, d.getFullYear());
    const dosTime =
      ((d.getHours() & 0x1f) << 11) |
      ((d.getMinutes() & 0x3f) << 5) |
      ((Math.floor(d.getSeconds() / 2)) & 0x1f);
    const dosDate =
      (((year - 1980) & 0x7f) << 9) |
      (((d.getMonth() + 1) & 0x0f) << 5) |
      (d.getDate() & 0x1f);
    return { dosTime, dosDate };
  }

  /**
   * Build a valid PKZIP (STORE / method 0) archive in a Uint8Array.
   * entries: Array<{ name: string, data: Uint8Array | string }>
   */
  function buildZipArchive(entries) {
    const { dosTime, dosDate } = getDosDateTime(new Date());
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const entry of entries) {
      const nameBytes = textEncoder.encode(entry.name);
      const dataBytes =
        entry.data instanceof Uint8Array
          ? entry.data
          : textEncoder.encode(String(entry.data));
      const checksum = crc32(dataBytes);
      const size = dataBytes.length;

      // Local File Header (30 bytes + filename)
      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true); // signature
      lv.setUint16(4, 20, true);         // version needed (2.0)
      lv.setUint16(6, 0x0800, true);     // UTF-8 filename flag
      lv.setUint16(8, 0, true);          // compression: STORE (0)
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, checksum, true);
      lv.setUint32(18, size, true);      // compressed size
      lv.setUint32(22, size, true);      // uncompressed size
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);         // extra length
      localHeader.set(nameBytes, 30);

      localParts.push(localHeader, dataBytes);

      // Central Directory Header (46 bytes + filename)
      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(centralHeader.buffer);
      cv.setUint32(0, 0x02014b50, true); // signature
      cv.setUint16(4, 20, true);         // version made by
      cv.setUint16(6, 20, true);         // version needed
      cv.setUint16(8, 0x0800, true);     // UTF-8 flag
      cv.setUint16(10, 0, true);         // STORE
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, checksum, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);         // extra length
      cv.setUint16(32, 0, true);         // comment length
      cv.setUint16(34, 0, true);         // disk number
      cv.setUint16(36, 0, true);         // internal attrs
      cv.setUint32(38, 0, true);         // external attrs
      cv.setUint32(42, offset, true);    // local header offset
      centralHeader.set(nameBytes, 46);

      centralParts.push(centralHeader);
      offset += localHeader.length + dataBytes.length;
    }

    const centralOffset = offset;
    let centralSize = 0;
    for (const part of centralParts) centralSize += part.length;

    // End of Central Directory Record (22 bytes)
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, centralOffset, true);
    ev.setUint16(20, 0, true);

    const totalLen = centralOffset + centralSize + eocd.length;
    const result = new Uint8Array(totalLen);
    let cursor = 0;
    for (const part of localParts) {
      result.set(part, cursor);
      cursor += part.length;
    }
    for (const part of centralParts) {
      result.set(part, cursor);
      cursor += part.length;
    }
    result.set(eocd, cursor);
    return result;
  }

  /**
   * Escape XML special characters and strip illegal XML 1.0 control chars.
   */
  function escapeXml(str) {
    return String(str || '')
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function sanitizeFilename(name) {
    const clean = String(name || 'ocr_result')
      .replace(/\.[^/.]+$/, '')
      .replace(/[\\/:*?"<>|]+/g, '_')
      .trim();
    return clean || 'ocr_result';
  }

  function formatTimestamp(date) {
    const d = date || new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  /**
   * Assemble ordered plain text from pages (used both for live preview and TXT export).
   */
  function buildPlainText(pages, options) {
    const opts = options || {};
    if (typeof opts.customCombinedText === 'string') {
      return opts.customCombinedText;
    }
    const includeMarkers = opts.includePageMarkers !== false;
    const chunks = [];

    for (let i = 0; i < pages.length; i++) {
      const p = pages[i];
      const pageNo = p.pageNumber || i + 1;
      const body = (p.text || '').trim();
      if (includeMarkers) {
        chunks.push(`===== 第 ${pageNo} 頁 =====\n${body}`);
      } else {
        chunks.push(body);
      }
    }

    return chunks.join('\n\n').trim();
  }

  /**
   * Build well-structured Markdown output.
   */
  function buildMarkdown(pages, options) {
    const opts = options || {};
    const title = sanitizeFilename(opts.title || 'OCR 辨識結果');
    const includeMarkers = opts.includePageMarkers !== false;
    const lines = [];

    lines.push(`# ${title}`);
    lines.push('');
    lines.push(`> 總頁數：${pages.length} 頁 · 產生時間：${formatTimestamp(new Date())}`);
    lines.push('');

    if (typeof opts.customCombinedText === 'string') {
      lines.push(opts.customCombinedText.trim());
      lines.push('');
      return lines.join('\n');
    }

    for (let i = 0; i < pages.length; i++) {
      const p = pages[i];
      const pageNo = p.pageNumber || i + 1;
      const body = (p.text || '').trim();

      if (includeMarkers) {
        lines.push(`## 第 ${pageNo} 頁`);
        lines.push('');
      }

      lines.push(body || '*(此頁無辨識文字)*');
      lines.push('');

      if (includeMarkers && i < pages.length - 1) {
        lines.push('---');
        lines.push('');
      }
    }

    return lines.join('\n').trim() + '\n';
  }

  function makeWordParagraph(text, styleId) {
    const pPr = styleId
      ? `<w:pPr><w:pStyle w:val="${styleId}"/></w:pPr>`
      : '';
    if (!text) {
      return `<w:p>${pPr}</w:p>`;
    }
    return `<w:p>${pPr}<w:r><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
  }

  function makeWordPageBreak() {
    return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
  }

  /**
   * Generate a genuine, standards-compliant .docx Blob (OOXML).
   */
  function buildDocxBlob(pages, options) {
    const opts = options || {};
    const title = sanitizeFilename(opts.title || 'OCR 辨識結果');
    const includeMarkers = opts.includePageMarkers !== false;
    const insertPageBreaks = opts.docxPageBreak !== false;

    const bodyParts = [];

    // Document Title
    bodyParts.push(makeWordParagraph(title, 'Heading1'));
    bodyParts.push(
      makeWordParagraph(
        `總頁數：${pages.length} 頁 ｜ 產生時間：${formatTimestamp(new Date())}`,
        'MetaSubtitle'
      )
    );

    if (typeof opts.customCombinedText === 'string') {
      const lines = opts.customCombinedText.replace(/\r\n/g, '\n').split('\n');
      for (const line of lines) {
        bodyParts.push(makeWordParagraph(line, null));
      }
    } else {
      for (let i = 0; i < pages.length; i++) {
        const p = pages[i];
        const pageNo = p.pageNumber || i + 1;

        if (i > 0 && insertPageBreaks) {
          bodyParts.push(makeWordPageBreak());
        }

        if (includeMarkers) {
          bodyParts.push(makeWordParagraph(`第 ${pageNo} 頁`, 'Heading2'));
        }

        const pageLines = (p.text || '').replace(/\r\n/g, '\n').split('\n');
        for (const line of pageLines) {
          bodyParts.push(makeWordParagraph(line, null));
        }
      }
    }

    const contentTypesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
      '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
      '</Types>';

    const rootRelsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
      '</Relationships>';

    const docRelsXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '</Relationships>';

    const stylesXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:docDefaults>' +
      '<w:rPrDefault><w:rPr>' +
      '<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Microsoft JhengHei" w:cs="Calibri"/>' +
      '<w:sz w:val="22"/><w:szCs w:val="22"/>' +
      '<w:lang w:val="en-US" w:eastAsia="zh-TW"/>' +
      '</w:rPr></w:rPrDefault>' +
      '<w:pPrDefault><w:pPr>' +
      '<w:spacing w:after="100" w:line="320" w:lineRule="auto"/>' +
      '</w:pPr></w:pPrDefault>' +
      '</w:docDefaults>' +
      '<w:style w:type="paragraph" w:default="1" w:styleId="Normal">' +
      '<w:name w:val="Normal"/>' +
      '</w:style>' +
      '<w:style w:type="paragraph" w:styleId="Heading1">' +
      '<w:name w:val="heading 1"/>' +
      '<w:basedOn w:val="Normal"/>' +
      '<w:pPr><w:spacing w:before="120" w:after="140"/></w:pPr>' +
      '<w:rPr><w:b/><w:color w:val="1E3A8A"/><w:sz w:val="34"/><w:szCs w:val="34"/></w:rPr>' +
      '</w:style>' +
      '<w:style w:type="paragraph" w:styleId="MetaSubtitle">' +
      '<w:name w:val="Meta Subtitle"/>' +
      '<w:basedOn w:val="Normal"/>' +
      '<w:pPr><w:spacing w:after="240"/></w:pPr>' +
      '<w:rPr><w:color w:val="64748B"/><w:sz w:val="19"/><w:szCs w:val="19"/></w:rPr>' +
      '</w:style>' +
      '<w:style w:type="paragraph" w:styleId="Heading2">' +
      '<w:name w:val="heading 2"/>' +
      '<w:basedOn w:val="Normal"/>' +
      '<w:pPr><w:spacing w:before="200" w:after="120"/><w:pBdr><w:bottom w:val="single" w:sz="4" w:space="4" w:color="CBD5E1"/></w:pBdr></w:pPr>' +
      '<w:rPr><w:b/><w:color w:val="2563EB"/><w:sz w:val="26"/><w:szCs w:val="26"/></w:rPr>' +
      '</w:style>' +
      '</w:styles>';

    const documentXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
      '<w:body>' +
      bodyParts.join('') +
      '<w:sectPr>' +
      '<w:pgSz w:w="11906" w:h="16838"/>' +
      '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>' +
      '</w:sectPr>' +
      '</w:body>' +
      '</w:document>';

    const zipBytes = buildZipArchive([
      { name: '[Content_Types].xml', data: contentTypesXml },
      { name: '_rels/.rels', data: rootRelsXml },
      { name: 'word/_rels/document.xml.rels', data: docRelsXml },
      { name: 'word/styles.xml', data: stylesXml },
      { name: 'word/document.xml', data: documentXml }
    ]);

    return new Blob([zipBytes], {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    });
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function exportAsTxt(pages, options) {
    const opts = options || {};
    const base = sanitizeFilename(opts.title);
    const content = buildPlainText(pages, opts);
    // Include UTF-8 BOM for full compatibility with Windows Notepad
    const blob = new Blob(['\uFEFF' + content], { type: 'text/plain;charset=utf-8' });
    const filename = `${base}.txt`;
    triggerDownload(blob, filename);
    return { filename, size: blob.size };
  }

  function exportAsMd(pages, options) {
    const opts = options || {};
    const base = sanitizeFilename(opts.title);
    const content = buildMarkdown(pages, opts);
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const filename = `${base}.md`;
    triggerDownload(blob, filename);
    return { filename, size: blob.size };
  }

  function exportAsDocx(pages, options) {
    const opts = options || {};
    const base = sanitizeFilename(opts.title);
    const blob = buildDocxBlob(pages, opts);
    const filename = `${base}.docx`;
    triggerDownload(blob, filename);
    return { filename, size: blob.size };
  }

  global.ExportersModule = {
    sanitizeFilename,
    buildPlainText,
    buildMarkdown,
    buildDocxBlob,
    exportAsTxt,
    exportAsMd,
    exportAsDocx
  };
})(window);

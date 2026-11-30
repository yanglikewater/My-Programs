/**
 * MarkFlow Conversion Engine
 * Supports: HTML, Rich Text, Plain Text (Smart), CSV/TSV, JSON, RTF, Code,
 * DOCX (via Mammoth.js), XLSX/XLS (via SheetJS), PDF (via PDF.js),
 * plus a built-in zero-dependency Markdown -> HTML renderer.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.MarkFlowConverters = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DEFAULT_OPTIONS = {
    bullet: '-',
    jsonMode: 'smart', // 'smart' | 'outline' | 'code'
    codeFence: '```',
    smartText: true,
    autoLink: true,
    addFilename: true,
    frontMatter: false,
    keepImages: true
  };

  const CODE_LANG_MAP = {
    js: 'javascript',
    mjs: 'javascript',
    cjs: 'javascript',
    jsx: 'jsx',
    ts: 'typescript',
    tsx: 'tsx',
    py: 'python',
    java: 'java',
    c: 'c',
    h: 'c',
    cpp: 'cpp',
    hpp: 'cpp',
    cs: 'csharp',
    go: 'go',
    rs: 'rust',
    rb: 'ruby',
    php: 'php',
    css: 'css',
    scss: 'scss',
    less: 'less',
    sql: 'sql',
    sh: 'bash',
    bash: 'bash',
    ps1: 'powershell',
    yaml: 'yaml',
    yml: 'yaml',
    xml: 'xml',
    ini: 'ini',
    toml: 'toml',
    log: 'text'
  };

  function mergeOptions(opts) {
    return Object.assign({}, DEFAULT_OPTIONS, opts || {});
  }

  function normalizeNewlines(str) {
    return String(str || '').replace(/\r\n?/g, '\n');
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeUrl(url) {
    const trimmed = String(url || '').trim();
    if (!trimmed) return '';
    if (/^(javascript|vbscript|data:text\/html):/i.test(trimmed)) {
      return '';
    }
    return trimmed;
  }

  function escapeTableCell(str) {
    return String(str == null ? '' : str)
      .replace(/\r\n?/g, '\n')
      .replace(/\n+/g, '<br>')
      .replace(/\|/g, '\\|')
      .trim();
  }

  function buildMarkdownTable(rows) {
    if (!rows || !rows.length) return '';
    const cleaned = rows.filter(r => r && r.some(cell => String(cell == null ? '' : cell).trim() !== ''));
    if (!cleaned.length) return '';

    const colCount = Math.max(...cleaned.map(r => r.length));
    if (colCount === 0) return '';

    const normalized = cleaned.map(row => {
      const cells = [];
      for (let i = 0; i < colCount; i++) {
        cells.push(escapeTableCell(row[i]));
      }
      return cells;
    });

    const header = normalized[0];
    const body = normalized.slice(1);
    const sep = Array(colCount).fill('---');

    const lines = [
      '| ' + header.join(' | ') + ' |',
      '| ' + sep.join(' | ') + ' |'
    ];
    for (const row of body) {
      lines.push('| ' + row.join(' | ') + ' |');
    }
    return lines.join('\n');
  }

  /* ========================================================================
   * 1. HTML / DOM -> Markdown
   * ======================================================================== */

  function wrapInline(content, marker) {
    if (!content || !content.trim()) return content;
    const match = content.match(/^(\s*)([\s\S]*?)(\s*)$/);
    if (!match) return marker + content + marker;
    const [, lead, core, trail] = match;
    if (!core) return content;
    return lead + marker + core + marker + trail;
  }

  function inlineCode(text) {
    const raw = String(text || '');
    if (!raw) return '';
    const matches = raw.match(/`+/g);
    let maxTicks = 0;
    if (matches) {
      for (const m of matches) {
        if (m.length > maxTicks) maxTicks = m.length;
      }
    }
    const ticks = '`'.repeat(maxTicks + 1);
    const needsSpace = raw.startsWith('`') || raw.endsWith('`') || (raw.startsWith(' ') && raw.endsWith(' ') && raw.trim().length > 0);
    return needsSpace ? `${ticks} ${raw} ${ticks}` : `${ticks}${raw}${ticks}`;
  }

  function extractCodeLanguage(el) {
    const candidates = [el.getAttribute && el.getAttribute('class')];
    if (el.firstElementChild && el.firstElementChild.getAttribute) {
      candidates.push(el.firstElementChild.getAttribute('class'));
    }
    if (el.parentElement && el.parentElement.getAttribute) {
      candidates.push(el.parentElement.getAttribute('class'));
    }
    for (const cls of candidates) {
      if (!cls) continue;
      const m = cls.match(/(?:language|lang|brush)[:\-]\s*([a-zA-Z0-9_+#.-]+)/i);
      if (m) return m[1].toLowerCase();
    }
    return '';
  }

  function htmlToMarkdown(html, options) {
    const opts = mergeOptions(options);
    const rawHtml = String(html || '').trim();
    if (!rawHtml) return '';

    if (typeof DOMParser === 'undefined') {
      // Fallback for non-DOM environments: basic tag stripping
      return plainTextToMarkdown(
        rawHtml
          .replace(/<script[\s\S]*?<\/script>/gi, '')
          .replace(/<style[\s\S]*?<\/style>/gi, '')
          .replace(/<br\s*\/?>/gi, '\n')
          .replace(/<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
          .replace(/<[^>]+>/g, ''),
        opts
      );
    }

    // Remove MS Word conditional comments
    const cleanedHtml = rawHtml
      .replace(/<!--\[if[\s\S]*?endif\]-->/gi, '')
      .replace(/<!--[\s\S]*?-->/g, '');

    const parser = new DOMParser();
    const doc = parser.parseFromString(cleanedHtml, 'text/html');

    // Remove non-content elements
    doc.querySelectorAll('script, style, noscript, template, iframe, head, meta, link').forEach(el => el.remove());

    function convertChildren(node, ctx) {
      let out = '';
      for (const child of node.childNodes) {
        out += convertNode(child, ctx);
      }
      return out;
    }

    function convertTable(tableEl, ctx) {
      const rows = [];
      const trs = tableEl.querySelectorAll('tr');
      trs.forEach(tr => {
        if (tr.closest('table') !== tableEl) return;
        const row = [];
        tr.querySelectorAll(':scope > th, :scope > td').forEach(cell => {
          const cellText = convertChildren(cell, Object.assign({}, ctx, { inTable: true }))
            .replace(/\n+/g, ' ')
            .trim();
          row.push(cellText);
        });
        if (row.length) rows.push(row);
      });
      if (!rows.length) return '';
      return '\n\n' + buildMarkdownTable(rows) + '\n\n';
    }

    function convertList(listEl, ctx) {
      const isOrdered = listEl.tagName.toLowerCase() === 'ol';
      const depth = ctx.listDepth || 0;
      const startAttr = parseInt(listEl.getAttribute('start') || '1', 10);
      let index = Number.isNaN(startAttr) ? 1 : startAttr;
      const indent = '  '.repeat(depth);
      const lines = [];

      for (const child of listEl.children) {
        if (child.tagName.toLowerCase() !== 'li') continue;

        // Check for task list checkbox
        let checkboxPrefix = '';
        const firstEl = child.firstElementChild;
        if (firstEl && firstEl.tagName.toLowerCase() === 'input' && firstEl.getAttribute('type') === 'checkbox') {
          checkboxPrefix = firstEl.checked || firstEl.hasAttribute('checked') ? '[x] ' : '[ ] ';
        }

        const rawContent = convertChildren(child, Object.assign({}, ctx, { listDepth: depth + 1 }))
          .replace(/^\n+|\n+$/g, '');

        const bullet = isOrdered ? `${index++}. ` : `${opts.bullet} `;
        const subLines = rawContent.split('\n');
        const firstLine = (subLines[0] || '').trim();
        const restLines = subLines.slice(1).map(l => (l.trim() ? indent + '  ' + l : '')).filter((_, i, arr) => {
          return !(i === 0 && arr[0] === '');
        });

        let itemLine = `${indent}${bullet}${checkboxPrefix}${firstLine}`;
        if (restLines.length) {
          itemLine += '\n' + restLines.join('\n');
        }
        lines.push(itemLine);
      }

      const block = lines.join('\n');
      return depth === 0 ? `\n\n${block}\n\n` : `\n${block}`;
    }

    function convertNode(node, ctx) {
      if (node.nodeType === 3) { // Text node
        if (ctx.inPre) return node.nodeValue || '';
        const text = (node.nodeValue || '').replace(/[\t\n\r]+/g, ' ');
        return text.replace(/ {2,}/g, ' ');
      }
      if (node.nodeType !== 1) return '';

      const tag = node.tagName.toLowerCase();

      if (tag === 'input' && node.getAttribute('type') === 'checkbox') {
        return '';
      }

      // Headings
      if (/^h[1-6]$/.test(tag)) {
        const level = parseInt(tag[1], 10);
        const content = convertChildren(node, ctx).replace(/\s+/g, ' ').trim();
        if (!content) return '';
        return `\n\n${'#'.repeat(level)} ${content}\n\n`;
      }

      switch (tag) {
        case 'br':
          return ctx.inTable ? '<br>' : '  \n';

        case 'hr':
          return '\n\n---\n\n';

        case 'p': {
          const content = convertChildren(node, ctx).trim();
          if (!content) return '';
          if (ctx.inTable) return content + '<br>';
          return `\n\n${content}\n\n`;
        }

        case 'div':
        case 'section':
        case 'article':
        case 'main':
        case 'header':
        case 'footer':
        case 'aside':
        case 'nav':
        case 'figure': {
          const content = convertChildren(node, ctx).trim();
          if (!content) return '';
          if (ctx.inTable) return content;
          return `\n\n${content}\n\n`;
        }

        case 'figcaption': {
          const content = convertChildren(node, ctx).trim();
          return content ? `\n*${content}*\n` : '';
        }

        case 'strong':
        case 'b': {
          const content = convertChildren(node, ctx);
          return wrapInline(content, '**');
        }

        case 'em':
        case 'i': {
          const content = convertChildren(node, ctx);
          return wrapInline(content, '*');
        }

        case 'del':
        case 's':
        case 'strike': {
          const content = convertChildren(node, ctx);
          return wrapInline(content, '~~');
        }

        case 'mark': {
          const content = convertChildren(node, ctx);
          return wrapInline(content, '==');
        }

        case 'u':
          return convertChildren(node, ctx);

        case 'code': {
          if (ctx.inPre) return node.textContent || '';
          return inlineCode(node.textContent || '');
        }

        case 'pre': {
          const lang = extractCodeLanguage(node);
          const codeEl = node.querySelector('code');
          const rawCode = normalizeNewlines((codeEl ? codeEl.textContent : node.textContent) || '')
            .replace(/^\n+|\n+$/g, '');
          const fence = opts.codeFence || '```';
          return `\n\n${fence}${lang}\n${rawCode}\n${fence}\n\n`;
        }

        case 'a': {
          const href = sanitizeUrl(node.getAttribute('href'));
          const text = convertChildren(node, ctx).replace(/\s+/g, ' ').trim();
          if (!href) return text;
          if (!text) return `<${href}>`;
          if (text === href) return `<${href}>`;
          const title = node.getAttribute('title');
          return title ? `[${text}](${href} "${title.replace(/"/g, '\\"')}")` : `[${text}](${href})`;
        }

        case 'img': {
          if (!opts.keepImages) return '';
          const src = sanitizeUrl(node.getAttribute('src'));
          if (!src) return '';
          const alt = (node.getAttribute('alt') || '').replace(/[\[\]]/g, '').trim();
          const title = node.getAttribute('title');
          return title ? `![${alt}](${src} "${title.replace(/"/g, '\\"')}")` : `![${alt}](${src})`;
        }

        case 'blockquote': {
          const content = convertChildren(node, ctx).trim();
          if (!content) return '';
          const quoted = content
            .split('\n')
            .map(line => (line.trim() ? `> ${line}` : '>'))
            .join('\n');
          return `\n\n${quoted}\n\n`;
        }

        case 'ul':
        case 'ol':
          return convertList(node, ctx);

        case 'table':
          return convertTable(node, ctx);

        case 'dt': {
          const content = convertChildren(node, ctx).trim();
          return content ? `\n\n**${content}**\n` : '';
        }

        case 'dd': {
          const content = convertChildren(node, ctx).trim();
          return content ? `: ${content}\n` : '';
        }

        case 'span': {
          const style = (node.getAttribute('style') || '').toLowerCase();
          let content = convertChildren(node, ctx);
          if (!content.trim()) return content;
          if (/font-weight\s*:\s*(bold|[6-9]00)/.test(style)) {
            content = wrapInline(content, '**');
          }
          if (/font-style\s*:\s*italic/.test(style)) {
            content = wrapInline(content, '*');
          }
          if (/text-decoration[^;]*line-through/.test(style)) {
            content = wrapInline(content, '~~');
          }
          return content;
        }

        default:
          return convertChildren(node, ctx);
      }
    }

    const md = convertChildren(doc.body, { listDepth: 0, inPre: false, inTable: false });
    return cleanupMarkdown(md);
  }

  function cleanupMarkdown(md) {
    return normalizeNewlines(md)
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  /* ========================================================================
   * 2. CSV / TSV -> Markdown Table
   * ======================================================================== */

  function detectDelimiter(text) {
    const sampleLines = normalizeNewlines(text).split('\n').filter(l => l.trim()).slice(0, 6);
    if (!sampleLines.length) return ',';
    const candidates = ['\t', ',', ';'];
    let best = ',';
    let bestScore = -1;

    for (const delim of candidates) {
      const counts = sampleLines.map(line => line.split(delim).length - 1);
      const min = Math.min(...counts);
      const max = Math.max(...counts);
      const avg = counts.reduce((a, b) => a + b, 0) / counts.length;
      if (avg <= 0) continue;
      const consistency = min === max ? 2 : (min > 0 ? 1 : 0.3);
      const score = avg * consistency;
      if (score > bestScore) {
        bestScore = score;
        best = delim;
      }
    }
    return best;
  }

  function parseCsv(text, delimiter) {
    const input = normalizeNewlines(text).replace(/^\uFEFF/, '');
    const delim = !delimiter || delimiter === 'auto' ? detectDelimiter(input) : delimiter;
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < input.length; i++) {
      const ch = input[i];
      const next = input[i + 1];

      if (inQuotes) {
        if (ch === '"' && next === '"') {
          field += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          field += ch;
        }
      } else {
        if (ch === '"' && field === '') {
          inQuotes = true;
        } else if (ch === delim) {
          row.push(field);
          field = '';
        } else if (ch === '\n') {
          row.push(field);
          rows.push(row);
          row = [];
          field = '';
        } else {
          field += ch;
        }
      }
    }

    if (field.length > 0 || row.length > 0) {
      row.push(field);
      rows.push(row);
    }

    return rows;
  }

  function csvToMarkdown(text, delimiter) {
    const rows = parseCsv(text, delimiter);
    return buildMarkdownTable(rows);
  }

  /* ========================================================================
   * 3. JSON -> Markdown
   * ======================================================================== */

  function isFlatObjectArray(val) {
    if (!Array.isArray(val) || val.length === 0) return false;
    return val.every(item =>
      item !== null &&
      typeof item === 'object' &&
      !Array.isArray(item) &&
      Object.values(item).every(v => v === null || typeof v !== 'object')
    );
  }

  function objectArrayToTable(arr) {
    const keys = [];
    const seen = new Set();
    for (const item of arr) {
      for (const k of Object.keys(item)) {
        if (!seen.has(k)) {
          seen.add(k);
          keys.push(k);
        }
      }
    }
    const rows = [keys];
    for (const item of arr) {
      rows.push(keys.map(k => (item[k] === undefined || item[k] === null ? '' : String(item[k]))));
    }
    return buildMarkdownTable(rows);
  }

  function jsonValueToMarkdown(value, depth, opts) {
    const bullet = opts.bullet || '-';
    const useTables = opts.jsonMode === 'smart';

    if (value === null) return '`null`';
    if (typeof value !== 'object') return String(value);

    if (Array.isArray(value)) {
      if (value.length === 0) return '*(空陣列)*';
      if (useTables && isFlatObjectArray(value)) {
        return objectArrayToTable(value);
      }
      return value
        .map((item, idx) => {
          if (item !== null && typeof item === 'object') {
            const nested = jsonValueToMarkdown(item, depth + 1, opts);
            const indented = nested.split('\n').map(l => '  ' + l).join('\n');
            return `${bullet} **項目 ${idx + 1}**\n${indented}`;
          }
          return `${bullet} ${String(item)}`;
        })
        .join('\n');
    }

    const entries = Object.entries(value);
    if (entries.length === 0) return '*(空物件)*';

    const blocks = [];
    for (const [key, val] of entries) {
      if (val !== null && typeof val === 'object') {
        const headingLevel = Math.min(depth + 2, 6);
        const body = jsonValueToMarkdown(val, depth + 1, opts);
        if (depth <= 2) {
          blocks.push(`${'#'.repeat(headingLevel)} ${key}\n\n${body}`);
        } else {
          const indented = body.split('\n').map(l => '  ' + l).join('\n');
          blocks.push(`${bullet} **${key}**\n${indented}`);
        }
      } else {
        blocks.push(`${bullet} **${key}**: ${val === null ? '`null`' : String(val)}`);
      }
    }
    return blocks.join('\n\n');
  }

  function jsonToMarkdown(text, options) {
    const opts = mergeOptions(options);
    const trimmed = String(text || '').trim();
    if (!trimmed) return '';

    const parsed = JSON.parse(trimmed);

    if (opts.jsonMode === 'code') {
      const fence = opts.codeFence || '```';
      return `${fence}json\n${JSON.stringify(parsed, null, 2)}\n${fence}`;
    }

    return cleanupMarkdown(jsonValueToMarkdown(parsed, 0, opts));
  }

  /* ========================================================================
   * 4. Smart Plain Text -> Markdown
   * ======================================================================== */

  function autoLinkUrls(line) {
    // Avoid modifying existing markdown links, angle-bracket links, or inline code
    return line.replace(/(^|[\s(（【「])((?:https?:\/\/)[^\s)）】」<>]+)/g, (match, prefix, url) => {
      // Strip trailing punctuation often attached in prose
      const trailingMatch = url.match(/([.,;!?。，；！？]+)$/);
      const trailing = trailingMatch ? trailingMatch[1] : '';
      const cleanUrl = trailing ? url.slice(0, -trailing.length) : url;
      return `${prefix}[${cleanUrl}](${cleanUrl})${trailing}`;
    });
  }

  function looksLikeTsvTable(lines) {
    const nonEmpty = lines.filter(l => l.trim().length > 0);
    if (nonEmpty.length < 2) return false;
    const tabCounts = nonEmpty.map(l => (l.match(/\t/g) || []).length);
    const minTabs = Math.min(...tabCounts);
    const maxTabs = Math.max(...tabCounts);
    return minTabs >= 1 && maxTabs - minTabs <= 1;
  }

  function plainTextToMarkdown(text, options) {
    const opts = mergeOptions(options);
    const normalized = normalizeNewlines(text);
    if (!normalized.trim()) return '';

    const rawLines = normalized.split('\n');

    // If the entire block looks like a pasted TSV table (e.g. from Excel)
    if (opts.smartText && looksLikeTsvTable(rawLines)) {
      return csvToMarkdown(normalized, '\t');
    }

    const bullet = opts.bullet || '-';
    const out = [];
    let inCodeFence = false;
    let codeFenceMarker = '';

    for (let i = 0; i < rawLines.length; i++) {
      let line = rawLines[i];
      const trimmed = line.trim();

      // Track existing fenced code blocks so we don't alter their content
      const fenceMatch = trimmed.match(/^(`{3,}|~{3,})/);
      if (fenceMatch) {
        if (!inCodeFence) {
          inCodeFence = true;
          codeFenceMarker = fenceMatch[1][0];
        } else if (trimmed[0] === codeFenceMarker) {
          inCodeFence = false;
          codeFenceMarker = '';
        }
        out.push(line);
        continue;
      }

      if (inCodeFence) {
        out.push(line);
        continue;
      }

      if (!trimmed) {
        out.push('');
        continue;
      }

      if (!opts.smartText) {
        out.push(opts.autoLink ? autoLinkUrls(line) : line);
        continue;
      }

      // Already a Markdown heading / quote / hr / table
      if (/^#{1,6}\s+/.test(trimmed) || /^>\s?/.test(trimmed) || /^(-{3,}|\*{3,}|_{3,})$/.test(trimmed) || /^\|.*\|$/.test(trimmed)) {
        out.push(opts.autoLink ? autoLinkUrls(line) : line);
        continue;
      }

      // Setext-style underlined heading on next line
      const nextLine = (rawLines[i + 1] || '').trim();
      if (/^={3,}$/.test(nextLine)) {
        out.push(`# ${trimmed}`);
        i++;
        continue;
      }
      if (/^-{3,}$/.test(nextLine) && trimmed.length < 80) {
        out.push(`## ${trimmed}`);
        i++;
        continue;
      }

      // Chinese / English structured headings
      if (/^第[一二三四五六七八九十百千\d]+[章篇部][\s　:：]/.test(trimmed) || /^第[一二三四五六七八九十百千\d]+[章篇部]$/.test(trimmed)) {
        out.push(`# ${trimmed}`);
        continue;
      }
      if (/^(?:第[一二三四五六七八九十百千\d]+[節條]|[一二三四五六七八九十]+、)/.test(trimmed) && trimmed.length <= 60) {
        out.push(`## ${trimmed}`);
        continue;
      }
      if (/^[（(][一二三四五六七八九十\d]+[)）]\s*\S+/.test(trimmed) && trimmed.length <= 50 && !/[。！？!?]$/.test(trimmed)) {
        out.push(`### ${trimmed}`);
        continue;
      }

      // First non-empty line heuristic: short standalone title followed by a blank line
      if (
        out.every(l => l === '') &&
        trimmed.length <= 45 &&
        !/[。，、；：.,;:!?！？]$/.test(trimmed) &&
        !/^[\d\-*+•●▪▸◆]/.test(trimmed) &&
        rawLines[i + 1] !== undefined &&
        rawLines[i + 1].trim() === ''
      ) {
        out.push(`# ${trimmed}`);
        continue;
      }

      // Bullet symbols -> Markdown bullet
      const bulletMatch = line.match(/^(\s*)[•●○▪▫▸▹◆◇★☆・–—]\s+(.+)$/);
      if (bulletMatch) {
        const indent = '  '.repeat(Math.floor(bulletMatch[1].length / 2));
        const body = opts.autoLink ? autoLinkUrls(bulletMatch[2]) : bulletMatch[2];
        out.push(`${indent}${bullet} ${body}`);
        continue;
      }

      // Numbered list variants: "1、" or "1)" -> "1. "
      const numMatch = line.match(/^(\s*)(\d+)[、)]\s*(.+)$/);
      if (numMatch) {
        const indent = '  '.repeat(Math.floor(numMatch[1].length / 2));
        const body = opts.autoLink ? autoLinkUrls(numMatch[3]) : numMatch[3];
        out.push(`${indent}${numMatch[2]}. ${body}`);
        continue;
      }

      // Standard bullet list normalization
      const stdBullet = line.match(/^(\s*)[-*+]\s+(.+)$/);
      if (stdBullet) {
        const indent = '  '.repeat(Math.floor(stdBullet[1].length / 2));
        const body = opts.autoLink ? autoLinkUrls(stdBullet[2]) : stdBullet[2];
        out.push(`${indent}${bullet} ${body}`);
        continue;
      }

      out.push(opts.autoLink ? autoLinkUrls(line) : line);
    }

    return cleanupMarkdown(out.join('\n'));
  }

  /* ========================================================================
   * 5. RTF -> Markdown
   * ======================================================================== */

  function rtfToMarkdown(rtfText, options) {
    let text = String(rtfText || '');
    // Remove header groups like fonttbl, colortbl, stylesheet, info, pict (leave a space delimiter)
    text = text.replace(/\{\\\*?(?:fonttbl|colortbl|stylesheet|info|pict|header|footer|listtable|listoverridetable)[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/gi, ' ');
    // Decode Unicode escapes \uNNNN?
    text = text.replace(/\\u(-?\d+)\??/g, (_, code) => {
      let num = parseInt(code, 10);
      if (num < 0) num += 65536;
      return String.fromCharCode(num);
    });
    // Decode hex escapes \'xx
    text = text.replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    // Structural commands (consume optional single delimiter space)
    text = text
      .replace(/\\par\b ?/g, '\n')
      .replace(/\\line\b ?/g, '\n')
      .replace(/\\tab\b ?/g, '\t')
      .replace(/\\~/g, ' ')
      .replace(/\\_/g, '-')
      .replace(/\\\\/g, '\\')
      .replace(/\\\{/g, '{')
      .replace(/\\\}/g, '}')
      .replace(/\\[a-zA-Z]+-?\d*\s?/g, '')
      .replace(/[{}]/g, '');

    return plainTextToMarkdown(text, options);
  }

  /* ========================================================================
   * 6. Code File -> Markdown Fenced Block
   * ======================================================================== */

  function codeToMarkdown(text, ext, options) {
    const opts = mergeOptions(options);
    const fence = opts.codeFence || '```';
    const lang = CODE_LANG_MAP[(ext || '').toLowerCase()] || '';
    const cleaned = normalizeNewlines(text).replace(/\n+$/, '');
    return `${fence}${lang}\n${cleaned}\n${fence}`;
  }

  /* ========================================================================
   * 7. Auto-detect Raw Data Format (HTML / JSON / CSV / Text)
   * ======================================================================== */

  function detectRawFormat(text) {
    const trimmed = String(text || '').trim();
    if (!trimmed) return 'empty';

    // JSON check
    if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
      try {
        JSON.parse(trimmed);
        return 'json';
      } catch (_) {
        // Not valid JSON
      }
    }

    // HTML check
    if (/<(?:!doctype|html|head|body|h[1-6]|p|div|table|ul|ol|li|a|img|strong|em|blockquote|pre|code)\b[^>]*>/i.test(trimmed)) {
      return 'html';
    }

    // CSV / TSV check
    const lines = normalizeNewlines(trimmed).split('\n').filter(l => l.trim());
    if (lines.length >= 2) {
      const delim = detectDelimiter(trimmed);
      const counts = lines.slice(0, 6).map(l => parseCsv(l, delim)[0].length);
      const minCols = Math.min(...counts);
      const maxCols = Math.max(...counts);
      if (minCols >= 2 && maxCols - minCols <= 1) {
        return 'csv';
      }
    }

    return 'text';
  }

  /* ========================================================================
   * 8. File Converters (DOCX, XLSX, PDF, & Text-based Formats)
   * ======================================================================== */

  async function convertDocxArrayBuffer(arrayBuffer, options) {
    if (typeof mammoth === 'undefined') {
      throw new Error('DOCX 解析引擎 (Mammoth.js) 尚未載入，請確認網路連線後重新整理頁面。');
    }
    const result = await mammoth.convertToHtml({ arrayBuffer });
    return htmlToMarkdown(result.value, options);
  }

  async function convertXlsxArrayBuffer(arrayBuffer) {
    if (typeof XLSX === 'undefined') {
      throw new Error('Excel 解析引擎 (SheetJS) 尚未載入，請確認網路連線後重新整理頁面。');
    }
    const workbook = XLSX.read(arrayBuffer, { type: 'array' });
    const sections = [];
    for (const sheetName of workbook.SheetNames) {
      const sheet = workbook.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
      const tableMd = buildMarkdownTable(rows);
      if (tableMd) {
        sections.push(`## ${sheetName}\n\n${tableMd}`);
      }
    }
    return sections.join('\n\n') || '*(工作表沒有可轉換的資料)*';
  }

  async function convertPdfArrayBuffer(arrayBuffer, options) {
    if (typeof pdfjsLib === 'undefined') {
      throw new Error('PDF 解析引擎 (PDF.js) 尚未載入，請確認網路連線後重新整理頁面。');
    }
    if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
      pdfjsLib.GlobalWorkerOptions.workerSrc =
        'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js';
    }

    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const allLines = [];
    const fontSizes = [];

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();
      const lineMap = new Map();

      for (const item of content.items) {
        if (!item.str) continue;
        const y = Math.round(item.transform[5] / 2) * 2;
        const x = item.transform[4];
        const height = Math.abs(item.transform[0]) || Math.abs(item.height) || 12;
        if (item.str.trim()) fontSizes.push(height);

        if (!lineMap.has(y)) lineMap.set(y, []);
        lineMap.get(y).push({ x, text: item.str, height });
      }

      // Sort lines top to bottom (higher Y first in PDF coordinates)
      const sortedYs = Array.from(lineMap.keys()).sort((a, b) => b - a);
      const pageLines = [];

      for (const y of sortedYs) {
        const items = lineMap.get(y).sort((a, b) => a.x - b.x);
        const avgHeight = items.reduce((s, it) => s + it.height, 0) / items.length;
        const text = items.map(it => it.text).join(' ').replace(/\s{2,}/g, ' ').trim();
        if (text) {
          pageLines.push({ text, height: avgHeight });
        }
      }

      if (pageLines.length) {
        if (pdf.numPages > 1 && pageNum > 1) {
          allLines.push({ text: '', height: 0, pageBreak: true });
        }
        allLines.push(...pageLines);
      }
    }

    // Compute median font size to infer headings
    let medianSize = 12;
    if (fontSizes.length) {
      const sorted = fontSizes.slice().sort((a, b) => a - b);
      medianSize = sorted[Math.floor(sorted.length / 2)];
    }

    const mdLines = [];
    for (const entry of allLines) {
      if (entry.pageBreak) {
        mdLines.push('\n---\n');
        continue;
      }
      if (entry.height >= medianSize * 1.45 && entry.text.length <= 80) {
        mdLines.push(`\n# ${entry.text}\n`);
      } else if (entry.height >= medianSize * 1.2 && entry.text.length <= 80) {
        mdLines.push(`\n## ${entry.text}\n`);
      } else {
        mdLines.push(entry.text);
      }
    }

    return plainTextToMarkdown(mdLines.join('\n'), options);
  }

  function applyDocumentWrappers(markdown, filename, options) {
    const opts = mergeOptions(options);
    let result = String(markdown || '').trim();
    const baseName = filename ? filename.replace(/\.[^.]+$/, '') : '';

    if (opts.addFilename && baseName && !/^#\s+/.test(result)) {
      result = `# ${baseName}\n\n${result}`;
    }

    if (opts.frontMatter) {
      const safeTitle = (baseName || 'Converted Document').replace(/"/g, '\\"');
      const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
      const fm = [
        '---',
        `title: "${safeTitle}"`,
        filename ? `source: "${filename.replace(/"/g, '\\"')}"` : null,
        `converted_at: "${now}"`,
        '---',
        ''
      ].filter(Boolean).join('\n');
      result = fm + '\n' + result;
    }

    return result;
  }

  async function convertFile(file, options) {
    const opts = mergeOptions(options);
    const name = file.name || 'untitled.txt';
    const extMatch = name.match(/\.([^.]+)$/);
    const ext = extMatch ? extMatch[1].toLowerCase() : 'txt';

    let body = '';

    if (ext === 'docx') {
      const buf = await file.arrayBuffer();
      body = await convertDocxArrayBuffer(buf, opts);
    } else if (ext === 'xlsx' || ext === 'xls') {
      const buf = await file.arrayBuffer();
      body = await convertXlsxArrayBuffer(buf);
    } else if (ext === 'pdf') {
      const buf = await file.arrayBuffer();
      body = await convertPdfArrayBuffer(buf, opts);
    } else {
      const text = await file.text();
      if (ext === 'html' || ext === 'htm') {
        body = htmlToMarkdown(text, opts);
      } else if (ext === 'csv') {
        body = csvToMarkdown(text, ',');
      } else if (ext === 'tsv') {
        body = csvToMarkdown(text, '\t');
      } else if (ext === 'json') {
        body = jsonToMarkdown(text, opts);
      } else if (ext === 'rtf') {
        body = rtfToMarkdown(text, opts);
      } else if (ext === 'md' || ext === 'markdown') {
        body = cleanupMarkdown(text);
      } else if (CODE_LANG_MAP[ext]) {
        body = codeToMarkdown(text, ext, opts);
      } else {
        body = plainTextToMarkdown(text, opts);
      }
    }

    return applyDocumentWrappers(body, name, opts);
  }

  /* ========================================================================
   * 9. Built-in Zero-Dependency Markdown -> HTML Renderer (Safe Preview)
   * ======================================================================== */

  function renderInlineMarkdown(str) {
    // Extract inline code first to protect its contents
    const codeSlots = [];
    let text = String(str || '').replace(/(`+)([^`]+?)\1/g, (_, ticks, code) => {
      const idx = codeSlots.length;
      codeSlots.push(`<code>${escapeHtml(code.trim())}</code>`);
      return `\u0000CODE${idx}\u0000`;
    });

    text = escapeHtml(text);

    // Images ![alt](url "title")
    text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g, (_, alt, url, title) => {
      const safe = sanitizeUrl(url);
      if (!safe) return '';
      const titleAttr = title ? ` title="${title}"` : '';
      return `<img src="${safe}" alt="${alt}"${titleAttr} />`;
    });

    // Links [text](url "title")
    text = text.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;([^&]*)&quot;)?\)/g, (_, label, url, title) => {
      const safe = sanitizeUrl(url);
      if (!safe) return label;
      const titleAttr = title ? ` title="${title}"` : '';
      return `<a href="${safe}" target="_blank" rel="noopener noreferrer"${titleAttr}>${label}</a>`;
    });

    // Autolinks <https://...>
    text = text.replace(/&lt;(https?:\/\/[^&\s]+)&gt;/g, (_, url) => {
      const safe = sanitizeUrl(url);
      return safe ? `<a href="${safe}" target="_blank" rel="noopener noreferrer">${url}</a>` : url;
    });

    // Bold + Italic
    text = text.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
    text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    text = text.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    text = text.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    text = text.replace(/(^|\W)_([^_]+)_(?=\W|$)/g, '$1<em>$2</em>');
    text = text.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    text = text.replace(/==([^=]+)==/g, '<mark>$1</mark>');

    // Restore inline code
    text = text.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeSlots[Number(idx)]);
    // Allow escaped <br> inside table cells
    text = text.replace(/&lt;br\s*\/?&gt;/gi, '<br>');

    return text;
  }

  function splitTableRow(line) {
    let trimmed = line.trim();
    if (trimmed.startsWith('|')) trimmed = trimmed.slice(1);
    if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1);
    // Split on unescaped |
    const cells = [];
    let current = '';
    for (let i = 0; i < trimmed.length; i++) {
      if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
        current += '|';
        i++;
      } else if (trimmed[i] === '|') {
        cells.push(current.trim());
        current = '';
      } else {
        current += trimmed[i];
      }
    }
    cells.push(current.trim());
    return cells;
  }

  function renderMarkdownToHtml(markdown) {
    let source = normalizeNewlines(markdown || '');
    if (!source.trim()) return '';

    const htmlParts = [];

    // Optional YAML Front Matter
    const fmMatch = source.match(/^---\n([\s\S]*?)\n---\n?/);
    if (fmMatch) {
      htmlParts.push(`<pre class="front-matter"><code>${escapeHtml(fmMatch[1].trim())}</code></pre>`);
      source = source.slice(fmMatch[0].length);
    }

    const lines = source.split('\n');
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      // Fenced code block
      const fenceMatch = trimmed.match(/^(`{3,}|~{3,})(.*)$/);
      if (fenceMatch) {
        const fenceChar = fenceMatch[1][0];
        const fenceLen = fenceMatch[1].length;
        const lang = fenceMatch[2].trim().split(/\s+/)[0] || '';
        const codeLines = [];
        i++;
        while (i < lines.length) {
          const closeMatch = lines[i].trim().match(new RegExp(`^${fenceChar}{${fenceLen},}$`));
          if (closeMatch) {
            i++;
            break;
          }
          codeLines.push(lines[i]);
          i++;
        }
        const cls = lang ? ` class="language-${escapeHtml(lang)}"` : '';
        htmlParts.push(`<pre><code${cls}>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        continue;
      }

      // Heading
      const headingMatch = trimmed.match(/^(#{1,6})\s+(.+?)(?:\s+#+)?$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        htmlParts.push(`<h${level}>${renderInlineMarkdown(headingMatch[2])}</h${level}>`);
        i++;
        continue;
      }

      // Horizontal Rule
      if (/^([-*_])(?:\s*\1){2,}$/.test(trimmed)) {
        htmlParts.push('<hr />');
        i++;
        continue;
      }

      // Table (header row + separator row)
      if (
        trimmed.includes('|') &&
        i + 1 < lines.length &&
        /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(lines[i + 1].trim())
      ) {
        const headers = splitTableRow(line);
        const aligns = splitTableRow(lines[i + 1]).map(cell => {
          const c = cell.trim();
          if (c.startsWith(':') && c.endsWith(':')) return 'center';
          if (c.endsWith(':')) return 'right';
          return 'left';
        });
        i += 2;
        const bodyRows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
          bodyRows.push(splitTableRow(lines[i]));
          i++;
        }

        let tbl = '<table><thead><tr>';
        headers.forEach((h, idx) => {
          const al = aligns[idx] ? ` style="text-align:${aligns[idx]}"` : '';
          tbl += `<th${al}>${renderInlineMarkdown(h)}</th>`;
        });
        tbl += '</tr></thead><tbody>';
        for (const r of bodyRows) {
          tbl += '<tr>';
          headers.forEach((_, idx) => {
            const al = aligns[idx] ? ` style="text-align:${aligns[idx]}"` : '';
            tbl += `<td${al}>${renderInlineMarkdown(r[idx] || '')}</td>`;
          });
          tbl += '</tr>';
        }
        tbl += '</tbody></table>';
        htmlParts.push(tbl);
        continue;
      }

      // Blockquote
      if (/^>\s?/.test(trimmed)) {
        const quoteLines = [];
        while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
          i++;
        }
        htmlParts.push(`<blockquote>${renderMarkdownToHtml(quoteLines.join('\n'))}</blockquote>`);
        continue;
      }

      // Unordered or Ordered List
      const ulMatch = line.match(/^(\s*)[-*+]\s+(.+)$/);
      const olMatch = line.match(/^(\s*)\d+\.\s+(.+)$/);
      if (ulMatch || olMatch) {
        const isOl = Boolean(olMatch);
        const tag = isOl ? 'ol' : 'ul';
        const items = [];
        const pattern = isOl ? /^(\s*)\d+\.\s+(.+)$/ : /^(\s*)[-*+]\s+(.+)$/;

        while (i < lines.length) {
          const m = lines[i].match(pattern);
          if (!m) break;
          let content = m[2];
          const taskMatch = content.match(/^\[( |x|X)\]\s+(.+)$/);
          if (taskMatch) {
            const checked = taskMatch[1].toLowerCase() === 'x' ? ' checked' : '';
            items.push(`<li class="task-list-item"><input type="checkbox" disabled${checked} />${renderInlineMarkdown(taskMatch[2])}</li>`);
          } else {
            items.push(`<li>${renderInlineMarkdown(content)}</li>`);
          }
          i++;
        }
        htmlParts.push(`<${tag}>${items.join('')}</${tag}>`);
        continue;
      }

      // Paragraph
      const paraLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(#{1,6}\s+|```|~~~|>\s?|[-*+]\s+|\d+\.\s+|([-*_])(?:\s*\1){2,}$)/.test(lines[i].trim())
      ) {
        // Stop if next line starts a table
        if (
          lines[i].includes('|') &&
          i + 1 < lines.length &&
          /^\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?$/.test(lines[i + 1].trim())
        ) {
          break;
        }
        paraLines.push(lines[i].trim());
        i++;
      }
      if (paraLines.length) {
        htmlParts.push(`<p>${paraLines.map(renderInlineMarkdown).join('<br />')}</p>`);
      }
    }

    return htmlParts.join('\n');
  }

  return {
    DEFAULT_OPTIONS,
    CODE_LANG_MAP,
    htmlToMarkdown,
    plainTextToMarkdown,
    csvToMarkdown,
    parseCsv,
    jsonToMarkdown,
    rtfToMarkdown,
    codeToMarkdown,
    detectRawFormat,
    convertFile,
    applyDocumentWrappers,
    renderMarkdownToHtml
  };
});

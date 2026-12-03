/**
 * cloud-sync.js
 * Google 雲端硬碟自動歸檔引擎（「文王六爻占卜歷史記錄」資料夾）
 * - 支援兩種無伺服器純前端上傳模式：
 *   1. Google Apps Script 網頁應用程式（推薦：30秒部署、免每次登入、零過期）
 *   2. Google Identity Services (OAuth 2.0) 直連 Google Drive API v3
 * - 每次占卜後自動將「純文字盤面」+「卦象詳解與經文」存成 [日期]_文王六爻_[占卜類型].md 並上傳
 * - 同時提供一鍵本機下載 .md 備援
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'wenwang_gua_drive_cfg_v1';
  const DEFAULT_FOLDER_NAME = '文王六爻占卜歷史記錄';
  const DEFAULT_FOLDER_ID = '1e5wZwzwKAWp1WiQcton9LvqWFxdHnhHZ';
  const DEFAULT_FOLDER_URL = `https://drive.google.com/drive/folders/${DEFAULT_FOLDER_ID}`;

  const APPS_SCRIPT_TEMPLATE = `var TARGET_FOLDER_NAME = '${DEFAULT_FOLDER_NAME}';
var TARGET_FOLDER_ID = '${DEFAULT_FOLDER_ID}';
var SECRET_TOKEN = '';

function getOrCreateTargetFolder(customFolderName, customFolderId) {
  var folderId = customFolderId || TARGET_FOLDER_ID;
  if (folderId) {
    try {
      var byId = DriveApp.getFolderById(folderId);
      if (byId && !byId.isTrashed()) return byId;
    } catch (e) {}
  }
  var name = customFolderName || TARGET_FOLDER_NAME;
  var folders = DriveApp.getFoldersByName(name);
  while (folders.hasNext()) {
    var f = folders.next();
    if (!f.isTrashed()) return f;
  }
  return DriveApp.createFolder(name);
}

function resolveUniqueFileName(folder, desiredName) {
  var dotIdx = desiredName.lastIndexOf('.');
  var base = dotIdx > 0 ? desiredName.slice(0, dotIdx) : desiredName;
  var ext = dotIdx > 0 ? desiredName.slice(dotIdx) : '';
  var candidate = desiredName;
  var seq = 2;
  while (folder.getFilesByName(candidate).hasNext()) {
    candidate = base + '_' + seq + ext;
    seq += 1;
    if (seq > 99) break;
  }
  return candidate;
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return jsonResponse({ ok: true, folderName: TARGET_FOLDER_NAME });
}

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents);
    if (SECRET_TOKEN && data.token !== SECRET_TOKEN) {
      return jsonResponse({ ok: false, error: '安全密鑰驗證失敗' });
    }
    var folder = getOrCreateTargetFolder(data.folderName, data.folderId);
    if (data.action === 'ping') {
      return jsonResponse({
        ok: true,
        action: 'ping',
        folderName: folder.getName(),
        folderId: folder.getId(),
        folderUrl: folder.getUrl()
      });
    }
    var finalName = resolveUniqueFileName(folder, String(data.fileName || '').trim());
    var blob = Utilities.newBlob(String(data.content || ''), 'text/markdown; charset=utf-8', finalName);
    var file = folder.createFile(blob);
    return jsonResponse({
      ok: true,
      action: 'upload',
      fileName: finalName,
      fileId: file.getId(),
      fileUrl: file.getUrl(),
      folderName: folder.getName(),
      folderUrl: folder.getUrl()
    });
  } catch (err) {
    return jsonResponse({ ok: false, error: err && err.message ? err.message : String(err) });
  }
}`;

  const DEFAULT_CONFIG = {
    mode: 'appsScript',          // 'appsScript' | 'oauth'
    autoUpload: true,            // 每次占卜後自動上傳
    folderName: DEFAULT_FOLDER_NAME,
    folderId: DEFAULT_FOLDER_ID,
    appsScriptUrl: '',
    secretToken: '',
    oauthClientId: ''
  };

  let oauthAccessToken = null;
  let oauthTokenExpiresAt = 0;
  let gsiLoadPromise = null;

  function loadConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_CONFIG };
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_CONFIG,
        ...parsed,
        folderName: (parsed.folderName || DEFAULT_FOLDER_NAME).trim() || DEFAULT_FOLDER_NAME
      };
    } catch (_) {
      return { ...DEFAULT_CONFIG };
    }
  }

  function saveConfig(partial) {
    const next = { ...loadConfig(), ...partial };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (_) {
      // ignore storage quota
    }
    return next;
  }

  function isConfigured(cfg = loadConfig()) {
    if (cfg.mode === 'oauth') {
      return Boolean(cfg.oauthClientId && cfg.oauthClientId.trim());
    }
    return Boolean(cfg.appsScriptUrl && /^https:\/\/script\.google\.com\/macros\/s\/.+/.test(cfg.appsScriptUrl.trim()));
  }

  /**
   * 透過 Google Apps Script 網頁應用程式上傳或測試連線
   * 使用 text/plain;charset=utf-8 避免瀏覽器觸發 CORS preflight OPTIONS 請求
   */
  async function callAppsScript(cfg, payload) {
    const url = (cfg.appsScriptUrl || '').trim();
    if (!url || !/^https:\/\/script\.google\.com\/macros\/s\/.+/.test(url)) {
      throw new Error('請輸入正確的 Google Apps Script 網頁應用程式網址（https://script.google.com/macros/s/.../exec）');
    }

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        ...payload,
        token: (cfg.secretToken || '').trim(),
        folderName: cfg.folderName || DEFAULT_FOLDER_NAME,
        folderId: (cfg.folderId || DEFAULT_FOLDER_ID).trim()
      })
    });

    const text = await res.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch (_) {
      throw new Error('Apps Script 回傳格式異常，請確認部署設定為「誰可以存取：所有人」');
    }

    if (!json.ok) {
      throw new Error(json.error || '雲端硬碟上傳失敗');
    }
    return json;
  }

  /**
   * 動態載入 Google Identity Services (GIS) SDK（僅在 OAuth 模式使用）
   */
  function loadGsiScript() {
    if (global.google && global.google.accounts && global.google.accounts.oauth2) {
      return Promise.resolve();
    }
    if (gsiLoadPromise) return gsiLoadPromise;
    gsiLoadPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true;
      s.defer = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('無法載入 Google 身分驗證元件，請檢查網路連線'));
      document.head.appendChild(s);
    });
    return gsiLoadPromise;
  }

  async function ensureOAuthToken(cfg, interactive = true) {
    if (oauthAccessToken && Date.now() < oauthTokenExpiresAt - 60000) {
      return oauthAccessToken;
    }
    const clientId = (cfg.oauthClientId || '').trim();
    if (!clientId) {
      throw new Error('請先填寫 Google OAuth 2.0 用戶端 ID');
    }
    await loadGsiScript();
    return new Promise((resolve, reject) => {
      const tokenClient = global.google.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: 'https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive',
        callback: (resp) => {
          if (resp.error) {
            reject(new Error(resp.error_description || resp.error));
            return;
          }
          oauthAccessToken = resp.access_token;
          oauthTokenExpiresAt = Date.now() + (Number(resp.expires_in) || 3500) * 1000;
          resolve(oauthAccessToken);
        }
      });
      tokenClient.requestAccessToken({ prompt: interactive ? '' : 'none' });
    });
  }

  async function findOrCreateFolderViaDriveApi(token, folderName, folderId) {
    if (folderId) {
      const checkRes = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,name,trashed,webViewLink`,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (checkRes.ok) {
        const meta = await checkRes.json();
        if (meta.id && !meta.trashed) return meta;
      }
    }

    const q = `mimeType='application/vnd.google-apps.folder' and name='${folderName.replace(/'/g, "\\'")}' and trashed=false`;
    const searchRes = await fetch(
      `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name,webViewLink)&pageSize=1`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (searchRes.ok) {
      const data = await searchRes.json();
      if (data.files && data.files.length > 0) return data.files[0];
    }

    const createRes = await fetch('https://www.googleapis.com/drive/v3/files?fields=id,name,webViewLink', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        name: folderName,
        mimeType: 'application/vnd.google-apps.folder'
      })
    });
    if (!createRes.ok) {
      throw new Error('建立 Google 雲端硬碟資料夾失敗');
    }
    return createRes.json();
  }

  async function uploadViaOAuth(cfg, fileName, content) {
    const token = await ensureOAuthToken(cfg, true);
    const folder = await findOrCreateFolderViaDriveApi(
      token,
      cfg.folderName || DEFAULT_FOLDER_NAME,
      (cfg.folderId || DEFAULT_FOLDER_ID).trim()
    );

    const metadata = {
      name: fileName,
      mimeType: 'text/markdown',
      parents: [folder.id]
    };

    const boundary = '-------wenwang_md_boundary_' + Date.now();
    const multipartBody =
      `--${boundary}\r\n` +
      `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: text/markdown; charset=UTF-8\r\n\r\n` +
      `${content}\r\n` +
      `--${boundary}--`;

    const uploadRes = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': `multipart/related; boundary=${boundary}`
        },
        body: multipartBody
      }
    );

    if (!uploadRes.ok) {
      const errText = await uploadRes.text();
      throw new Error(`Google Drive API 上傳失敗 (${uploadRes.status}): ${errText.slice(0, 120)}`);
    }
    const file = await uploadRes.json();
    return {
      ok: true,
      fileName: file.name,
      fileId: file.id,
      fileUrl: file.webViewLink || `https://drive.google.com/file/d/${file.id}/view`,
      folderName: folder.name,
      folderUrl: folder.webViewLink || `https://drive.google.com/drive/folders/${folder.id}`
    };
  }

  /**
   * 測試雲端硬碟連線與目標資料夾
   */
  async function testConnection(cfg = loadConfig()) {
    if (cfg.mode === 'oauth') {
      const token = await ensureOAuthToken(cfg, true);
      const folder = await findOrCreateFolderViaDriveApi(
        token,
        cfg.folderName || DEFAULT_FOLDER_NAME,
        (cfg.folderId || DEFAULT_FOLDER_ID).trim()
      );
      return {
        ok: true,
        folderName: folder.name,
        folderId: folder.id,
        folderUrl: folder.webViewLink || `https://drive.google.com/drive/folders/${folder.id}`
      };
    }
    return callAppsScript(cfg, { action: 'ping' });
  }

  /**
   * 上傳單筆占卜 Markdown 檔至 Google 雲端硬碟
   */
  async function uploadChartMarkdown(chart, cfg = loadConfig()) {
    if (!chart || !chart.markdownOutput || !chart.markdownFilename) {
      throw new Error('無有效的排盤 Markdown 資料可上傳');
    }
    if (cfg.mode === 'oauth') {
      return uploadViaOAuth(cfg, chart.markdownFilename, chart.markdownOutput);
    }
    return callAppsScript(cfg, {
      action: 'upload',
      fileName: chart.markdownFilename,
      content: chart.markdownOutput
    });
  }

  /**
   * 本機下載 .md 檔案（支援 UTF-8 BOM-free 標準 Markdown）
   */
  function downloadMarkdownFile(fileName, content) {
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  global.WenWangCloudSync = {
    DEFAULT_FOLDER_NAME,
    DEFAULT_FOLDER_ID,
    DEFAULT_FOLDER_URL,
    APPS_SCRIPT_TEMPLATE,
    loadConfig,
    saveConfig,
    isConfigured,
    testConnection,
    uploadChartMarkdown,
    downloadMarkdownFile
  };
})(window);

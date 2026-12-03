/**
 * 文王六爻排盤系統 — Google 雲端硬碟自動存檔接收端 (Google Apps Script)
 *
 * 【30 秒部署步驟】
 * 1. 前往 https://script.google.com/ ，點選左上角「新專案」。
 * 2. 刪除編輯器中預設的 myFunction()，將本檔案完整內容貼上並儲存（Ctrl+S）。
 * 3. 點選右上角「部署」→「新增部署作業」：
 *    - 類型：網頁應用程式
 *    - 執行身分：我（您的 Google 帳號）
 *    - 誰可以存取：所有人
 * 4. 點選「部署」並完成 Google 授權，複製產生的「網頁應用程式網址（.../exec）」。
 * 5. 回到「文王六爻排盤系統」右上角點「☁️ 雲端硬碟設定」，貼上網址並點「測試連線」即完成！
 */

var TARGET_FOLDER_NAME = '文王六爻占卜歷史記錄';
// 已預先在您的 Google 雲端硬碟建立之資料夾 ID（若移動或刪除會自動依名稱尋找／重建）
var TARGET_FOLDER_ID = '1e5wZwzwKAWp1WiQcton9LvqWFxdHnhHZ';
// 選填：可自訂個人安全密鑰（若填寫，請在網頁端「雲端硬碟設定」同步填入相同密鑰）
var SECRET_TOKEN = '';

function getOrCreateTargetFolder(customFolderName, customFolderId) {
  var folderId = customFolderId || TARGET_FOLDER_ID;
  if (folderId) {
    try {
      var byId = DriveApp.getFolderById(folderId);
      if (byId && !byId.isTrashed()) {
        return byId;
      }
    } catch (e) {
      // Fallback to search by name
    }
  }

  var name = customFolderName || TARGET_FOLDER_NAME;
  var folders = DriveApp.getFoldersByName(name);
  while (folders.hasNext()) {
    var f = folders.next();
    if (!f.isTrashed()) {
      return f;
    }
  }
  return DriveApp.createFolder(name);
}

/**
 * 若同日同類型已存在同名檔，自動加上 _2、_3 避免覆蓋歷史紀錄
 */
function resolveUniqueFileName(folder, desiredName) {
  var base = desiredName;
  var ext = '';
  var dotIdx = desiredName.lastIndexOf('.');
  if (dotIdx > 0) {
    base = desiredName.slice(0, dotIdx);
    ext = desiredName.slice(dotIdx);
  }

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
  return jsonResponse({
    ok: true,
    service: '文王六爻占卜歷史記錄 雲端自動歸檔接收端',
    folderName: TARGET_FOLDER_NAME
  });
}

function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse({ ok: false, error: '未收到有效請求內容' });
    }

    var data = JSON.parse(e.postData.contents);

    if (SECRET_TOKEN && data.token !== SECRET_TOKEN) {
      return jsonResponse({ ok: false, error: '安全密鑰驗證失敗，請核對網頁端設定' });
    }

    var folder = getOrCreateTargetFolder(data.folderName, data.folderId);

    // 連線測試模式
    if (data.action === 'ping') {
      return jsonResponse({
        ok: true,
        action: 'ping',
        folderName: folder.getName(),
        folderId: folder.getId(),
        folderUrl: folder.getUrl()
      });
    }

    var fileName = String(data.fileName || '').trim();
    var content = String(data.content || '');
    if (!fileName || !content) {
      return jsonResponse({ ok: false, error: '缺少檔名或 Markdown 內容' });
    }

    var finalName = resolveUniqueFileName(folder, fileName);
    var blob = Utilities.newBlob(content, 'text/markdown; charset=utf-8', finalName);
    var file = folder.createFile(blob);

    return jsonResponse({
      ok: true,
      action: 'upload',
      fileName: finalName,
      fileId: file.getId(),
      fileUrl: file.getUrl(),
      folderName: folder.getName(),
      folderId: folder.getId(),
      folderUrl: folder.getUrl()
    });
  } catch (err) {
    return jsonResponse({
      ok: false,
      error: err && err.message ? err.message : String(err)
    });
  }
}

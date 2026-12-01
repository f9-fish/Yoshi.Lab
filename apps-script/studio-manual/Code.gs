/** Deploy from an administrator-controlled Editor add-on project. */
function onOpen() {
  SpreadsheetApp.getUi().createAddonMenu()
    .addItem('このタブに入力欄を準備', 'prepareStudioManual')
    .addItem('選択行を下書きに取り込む', 'importStudioManual')
    .addItem('選択行の保存内容を承認', 'approveStudioManual')
    .addItem('選択行の公開内容を確認', 'publishStudioManual')
    .addItem('接続用クライアントIDを確認', 'showStudioManualAudience')
    .addItem('本人の認証を確認', 'checkStudioManualOwner')
    .addToUi();
}

function onInstall(event) {
  onOpen(event);
}

function studioManualRequest_(operation, input) {
  const token = ScriptApp.getIdentityToken();
  if (!token) throw new Error('Google認証を確認してください');
  const response = UrlFetchApp.fetch(
    'https://studioapi-bfaa4wjjga-an.a.run.app/question-master/manual/' + operation, {
      method: 'post', contentType: 'application/json', headers: { Authorization: 'Bearer ' + token },
      payload: JSON.stringify(input), muteHttpExceptions: true, followRedirects: false,
    }
  );
  let data;
  try { data = JSON.parse(response.getContentText()); } catch (_) { throw new Error('Studio APIの応答を確認できません'); }
  if (response.getResponseCode() !== 200) throw new Error(data.error || 'Studio APIで失敗しました');
  return data;
}

function studioManualAction_(operation) {
  const ui = SpreadsheetApp.getUi();
  try {
    const book = SpreadsheetApp.getActiveSpreadsheet(), sheet = book.getActiveSheet();
    const active = sheet.getActiveRange();
    const input = { spreadsheetId: book.getId(), sheetId: sheet.getSheetId() };
    if (operation === 'prepare') {
      if (ui.alert('この教材タブの右側に自作入力欄を準備しますか？', ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;
      studioManualRequest_(operation, input);
      ui.alert('同じタブのU2:X101に入力してください。分類は vocabulary、idiom、cloze、qa、discussion または trueFalse です。');
      return;
    }
    if (!active || active.getNumRows() !== 1 || active.getColumn() < 21 || active.getLastColumn() > 24)
      throw new Error('U〜X列で操作する問題の行を1つ選んでください');
    input.rowNumber = active.getRow();
    const item = studioManualRequest_('inspect', input);
    const details = [item.subject, item.lesson, item.part, item.question, item.answer, item.translation, item.status].join('\n');
    input.fingerprint = item.fingerprint;
    if (operation === 'publish') {
      const preview = studioManualRequest_('preview', input);
      input.expectedSha = preview.sha;
    }
    const labels = { import: '下書きに取り込む', approve: '承認する', publish: '生徒向け教材へ公開する' };
    if (ui.alert(labels[operation], details, ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;
    const result = studioManualRequest_(operation, input);
    ui.alert(operation === 'publish' ? '公開しました。コミット ' + result.commit : '処理を完了しました。');
  } catch (error) {
    ui.alert(error.message);
  }
}

function prepareStudioManual() { studioManualAction_('prepare'); }
function importStudioManual() { studioManualAction_('import'); }
function approveStudioManual() { studioManualAction_('approve'); }
function publishStudioManual() { studioManualAction_('publish'); }

/** Setup only. Display the OAuth client audience without showing the identity token. */
function showStudioManualAudience() {
  const token = ScriptApp.getIdentityToken();
  if (!token) throw new Error('Google認証を確認してください');
  const payload = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(token.split('.')[1])).getDataAsString());
  SpreadsheetApp.getUi().alert(String(payload.aud));
}


function checkStudioManualOwner() {
  const ui = SpreadsheetApp.getUi();
  try {
    const result = studioManualRequest_('auth-check', {});
    ui.alert(result.authorized && !result.writesEnabled ? '本人の認証に成功しました。書き込みは無効です。' :
      '本人の認証に成功しました。書き込みは有効です。');
  } catch (error) {
    ui.alert(error.message);
  }
}

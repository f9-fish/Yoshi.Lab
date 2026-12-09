/** Deploy from an administrator-controlled Editor add-on project. */
function onOpen() {
  SpreadsheetApp.getUi().createAddonMenu()
    .addItem('手動問題を直接公開', 'publishStudioDirect')
    .addItem('G〜J列の追記位置を確認', 'prepareStudioInline')
    .addItem('U〜X入力欄を準備（既存方式）', 'prepareStudioManual')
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
    const selected = book.getActiveRangeList();
    if (selected && selected.getRanges().length !== 1)
      throw new Error('連続した行を1つの範囲として選んでください');
    const wholeRows = active && active.getColumn() === 1 && active.getLastColumn() === sheet.getMaxColumns();
    const inline = wholeRows || (active && active.getColumn() >= 7 && active.getLastColumn() <= 10);
    const legacy = active && active.getNumRows() === 1 && active.getColumn() >= 21 && active.getLastColumn() <= 24;
    if (!inline && !legacy) throw new Error('行番号、G〜J列の対象行、または既存のU〜X列の1行を選んでください');
    input.rowNumber = active.getRow();
    if (inline) input.rowCount = active.getNumRows();
    const route = inline ? 'inline-' : '';
    const item = studioManualRequest_(route + 'inspect', input);
    const questions = inline ? item.items : [item];
    const details = [item.subject, item.lesson, item.part,
      ...questions.map(q => [q.question, q.answer, q.translation, q.status].join(' / '))].join('\n');
    input.fingerprint = item.fingerprint;
    if (operation === 'publish') {
      const preview = studioManualRequest_(route + 'preview', input);
      input.expectedSha = preview.sha;
    }
    const labels = { import: '下書きに取り込む', approve: '承認する', publish: '生徒向け教材へ公開する' };
    if (ui.alert(labels[operation], details, ui.ButtonSet.OK_CANCEL) !== ui.Button.OK) return;
    const result = studioManualRequest_(route + operation, input);
    ui.alert(operation === 'publish' ? '公開しました。コミット ' + result.commit : inline && operation === 'import' ? '取り込みました。承認・公開には表に追加された自作問題の行番号またはG〜J列を選択してください。' : '処理を完了しました。');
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

function prepareStudioInline() {
  const ui = SpreadsheetApp.getUi();
  try {
    const book = SpreadsheetApp.getActiveSpreadsheet();
    const result = studioManualRequest_('inline-prepare', {spreadsheetId: book.getId(), sheetId: book.getActiveSheet().getSheetId()});
    ui.alert('原本と本文を保護しました。シート所有者は G' + result.firstInputRow + ':J' + result.firstInputRow + ' から追記できます。');
  } catch (error) {
    ui.alert(error.message);
  }
}

function publishStudioDirect() {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  try {
    studioManualRequest_('direct-publish', {spreadsheetId: book.getId(), sheetId: book.getActiveSheet().getSheetId()});
  } catch (error) {
    SpreadsheetApp.getUi().alert(error.message);
  }
}

# Editor add-onの配布前認可テスト

本番の手動公開を無効のまま、Cloud Shellのローカルプロセスで実際のStudio APIの認証コードを実行します。Googleの署名・期限・audienceはGoogle公式ライブラリで検証し、Firebaseは既存のGoogleアカウントと対応する `teacherUids` だけを読み取ります。Sheets、Gemini、GitHub、公開処理へのアクセスは遮断します。Cloud Shellの実行者には既存のFirebase Authユーザー照会・Database読み取り権限が必要です。権限が足りない場合は権限を追加せず、既存の権限を持つ管理者が実施します。

## 学校側での準備

1. テスト版のメニューで表示したクライアントIDと、配布設定に使うOAuthクライアントIDを控えます。両方を同じGoogle Cloud / Apps Scriptプロジェクトの管理画面で照合してください。
2. 学校の教員アカウントと、FirebaseにGoogleログイン済みで教員フラグのない学校アカウントを1つずつ使います。テストのために教員フラグやユーザーを変更する必要はありません。
3. トークンを取得できる学校の承認済み手順がある場合はそれを使います。なければ、配布版を変更せず、管理者所有プロジェクトの**開発用テスト版だけ**で下記の関数を一時追加できます。一時的に `onOpen` のメニューへ `.addItem('認証検証用', 'showTemporaryAuthCheckToken')` を追加し、テストシートで教員・非教員が各1回選びます。新しい公開版やデプロイ済みの版は更新しません。トークンをコピーしたら直ちに非表示のCloud Shell入力欄に貼り付けます。チャット・ログ・共有文書に保存しません。終了時は開発用メニューと関数を取り除きます。学校がトークン移送を認めない場合、この方法は使用せず、隔離APIでの直接検証を保留します。

```javascript
function showTemporaryAuthCheckToken() {
  const token = ScriptApp.getIdentityToken();
  if (!token || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) {
    throw new Error('学校アカウントでOAuth同意を確認してください');
  }
  SpreadsheetApp.getUi().showModalDialog(
    HtmlService.createHtmlOutput('<textarea readonly rows="8" cols="55">' + token + '</textarea>'),
    'Cloud Shellの非表示欄にだけ入力'
  );
}
```

## Cloud Shellで1回実行

事前に学校で認められたApplication Default Credentialsを利用します。通常の `gcloud` ログインだけでADCの読み取り権限が確認できるとは限りません。

```bash
(
  set +x
  set -euo pipefail
  studio_tmp=$(mktemp -d)
  git clone --quiet --branch ops/studio-addon-auth-verification \
    https://github.com/f9-fish/Yoshi.Lab.git "$studio_tmp/repo"
  cd "$studio_tmp/repo"
  python3 scripts/studio-publication-runtime-preflight.py --sheet-manual > "$studio_tmp/runtime.json"
  python3 - "$studio_tmp/runtime.json" <<'PY'
import json, sys
with open(sys.argv[1]) as file:
    result = json.load(file)
if (result.get('revision') != 'studioapi-00018-baz'
    or result.get('sheet-manualDeployed') is not True
    or result.get('editorAddonEnabled') is not False):
    raise SystemExit('STOP: 想定リビジョン・ソース・無効状態を確認してください')
PY
  npm --prefix studio-functions ci --ignore-scripts --no-audit --no-fund
  read -rp 'テスト版のOAuthクライアントID: ' studio_test_aud
  read -rp '配布予定のOAuthクライアントID: ' studio_dist_aud
  read -rsp '教員のアドオンIDトークン: ' studio_teacher
  printf '\n' >&2
  read -rsp '教員フラグのないアカウントのアドオンIDトークン: ' studio_non_teacher
  printf '\n' >&2
  printf '%s\n%s\n' "$studio_teacher" "$studio_non_teacher" |
    node scripts/studio-addon-auth-check.cjs "$studio_test_aud" "$studio_dist_aud"
)
```

`passed: true`、3件すべて `passed: true` が合格です。ローカル試験では教員は認可後に書き込み遮断へ到達して503、Firebase登録済みの非教員は403、誤ったaudienceは教員フラグを読まず401になることを確認します。非教員が401の場合、Firebaseユーザー未登録、トークン不正、または照会権限不足の可能性があるため、教員フラグで拒否した検証としては合格にしません。結果にはIDトークン・メール・UIDを含めません。

このテストは有効化操作、Marketplace配布の設定確認、Cloud Runの実行アカウントによる稼働時認証までは行いません。学校管理者の配布確認と結果レビューが完了するまでは、手動公開を無効のままにします。

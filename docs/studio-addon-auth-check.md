# Editor add-onの配布前認可テスト

本番が無効のまま、テスト版と配布予定版のOAuthクライアントIDを比較し、既存Firebaseへ対象2アカウントを読み取り専用で照会します。IDトークンの表示・コピーは不要です。結果にはメール・UID・認証情報を含めません。Sheets、Gemini、GitHubへの書き込みや教員フラグ変更は行いません。

## 学校管理者が確認する項目

- Apps Scriptのテストメニューが示すOAuthクライアントIDと、配布用アドオンが関連付けられているGoogle CloudプロジェクトのOAuthクライアントIDを照合します。管理者が確認した配布用IDを使用します。異なる場合は配布用IDのアドオンで再試験します。
- Workspace管理コンソールのAPIの制御とMarketplaceの設定で、対象のOAuthクライアント、要求スコープ、許可対象の教員グループ、組織内配布を確認します。
- シート編集者に、独立したApps Scriptのコード変更・再デプロイ権限がないことを確認します。

## Cloud Shellで一度実行

既存のCloud Shellアカウントと、学校で承認済みのFirebase読み取り用ADCを使用します。通常の `gcloud` ログインとADCは別です。権限を変更せず、既存権限で操作できなければ権限を持つ管理者に実行を引き継ぎます。テスト対象はGoogle連携済みの教員と、Google連携済みで教員フラグのない学校アカウントです。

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
print('PASS: 稼働ソースと無効状態')
PY
  npm --prefix studio-functions ci --ignore-scripts --no-audit --no-fund
  read -rp 'テスト版のOAuthクライアントID: ' studio_test_aud
  read -rp '管理者が確認した配布版のOAuthクライアントID: ' studio_dist_aud
  read -rsp '教員メールアドレス: ' studio_teacher
  printf '\n' >&2
  read -rsp '非教員メールアドレス: ' studio_non_teacher
  printf '\n' >&2
  printf '%s\n%s\n' "$studio_teacher" "$studio_non_teacher" |
    node scripts/studio-addon-role-preflight.cjs "$studio_test_aud" "$studio_dist_aud"
)
```

`authRead` と `databaseRead` は対象の実レコードへの既存権限での照会結果です。前者の `account_not_found` は対象アカウントが見つからなかったことを示します。成功しても `runtimeTokenVerified` は `false` で、配布版が発行した署名付きトークンを本番相当の実行環境で通した結果ではありません。

## トークンを表示しない実認証試験

隔離されたHTTPS APIが利用できる場合、アドオンは `ScriptApp.getIdentityToken()` を `UrlFetchApp` のAuthorizationヘッダーに直接付けられます。学校承認済みの隔離先で、既存のGoogle署名・audience・Firebase教員判定だけを実行し、成功・拒否の結果だけを返します。テスト先に本番問題マスターや公開用Secretを渡しません。教員と非教員がテストメニューを1回ずつ実行します。別audienceも拒否することを確認します。

この経路は、アドオン開発版・隔離先と学校管理者の承認が必要です。現在の本番APIは認証有効化前に停止するため、既存の本番URLで実認証を検証することはできません。隔離先が用意できない場合、実認証は保留し、本番手動公開を無効のままにします。

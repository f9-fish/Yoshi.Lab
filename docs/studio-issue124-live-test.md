# Issue #124のテスト用シート検証

実行時にはリポジトリのStudio APIをローカルで動かし、Google Sheets APIだけに接続します。原本の作成・保護、編集タブと管理列、取込・再承認・公開と取り下げに伴うシート状態を検証します。Google Sheetsの編集者による原本・見出し・ID列への変更は、実APIが「保護範囲」を理由に拒否した場合のみ合格です。

GitHubの公開先とコミットはプロセス内のモックです。Firebaseの教員認証と利用枠もローカル代替です。実Googleログイン、GitHubの公開先権限や配信、本番Cloud Runのサービスアカウントからのトークン発行は、この結果の対象外です。本番APIやGeminiには生成・更新リクエストを送信しません。

## 最初に用意するもの

- この検証専用の空のスプレッドシートを1つ用意し、最初の1タブのA1に `YOSHILAB_ISSUE124_SANDBOX` と入力します。
- 書き込み用サービスアカウントと通常の教員アカウントを、テスト用シートだけに編集者として共有します。教員には、シートのオーナー権限や保護範囲を管理する権限のないアカウントを使います。
- 両者にGoogle Sheetsの読み書きスコープ `https://www.googleapis.com/auth/spreadsheets` を持つ短命OAuthアクセストークンが必要です。組織で承認済みのOAuth経路を使ってください。Firebase IDトークン、APIキー、IDトークンでは実行できません。Cloud Shellの操作者に既存の代理権限がなければ、ロールを追加せず、権限を持つ管理者が取得したトークンを使います。トークンはチャットやコマンド引数に貼らないでください。

## 学校PCのCloud Shellで実行

本番関数の設定は参照のみ行い、現在の問題マスターIDを照合用に取得します。既知の本番・本文マスターIDと、実際に構成中の本番問題マスターIDを拒否します。トークンを非表示で入力して実行するため、以下をまとめて貼り付けます。

```bash
(
  set +x
  set -euo pipefail
  studio_tmp=$(mktemp -d)
  git clone -q --branch test/studio-sheets-live-124 \
    https://github.com/f9-fish/Yoshi.Lab.git "$studio_tmp/repo"
  cd "$studio_tmp/repo"
  studio_live=$(gcloud functions describe studioApi --gen2 \
    --project=yoshi-lab-db3eb --region=asia-northeast1 \
    --format='value(serviceConfig.environmentVariables.STUDIO_QUESTION_MASTER_SPREADSHEET_ID)')
  studio_writer=$(gcloud functions describe studioApi --gen2 \
    --project=yoshi-lab-db3eb --region=asia-northeast1 \
    --format='value(serviceConfig.environmentVariables.STUDIO_QUESTION_MASTER_WRITER_SERVICE_ACCOUNT)')
  read -rp 'テスト専用シートID: ' studio_sheet
  read -rsp 'テストシートを書き込める書き込み用SAのOAuthトークン: ' studio_write_token
  printf '\n' >&2
  read -rsp '通常の教員編集者のOAuthトークン: ' studio_edit_token
  printf '\n' >&2
  printf '%s\n%s\n' "$studio_write_token" "$studio_edit_token" |
    node scripts/studio-issue124-sandbox.cjs "$studio_sheet" "$studio_live" "$studio_writer"
)
```

`PASS` 4行で完了です。エラー本文、シートID、教材内容、トークンは出力しません。検証の途中で停止した場合、テスト用の原本・編集タブが残ることがあります。内容を確認できるよう自動削除は行いません。再試験には新しい専用シートを使ってください。

## Cloud Shell操作者に代理権限がない場合

`iam.serviceAccounts.getAccessToken` の拒否はCloud IAMの結果です。シートの共有設定とは独立しています。実サービスアカウントでの完全な検証は、現在すでに代理権限を持つ実行主体が、安全にトークンを発行できる場合に限り、上の通常モードで実施してください。

先に通常編集者の保護とSheets処理を確認する場合は、テストシートのオーナーなど、保護を作成できるGoogleアカウントをテスト書き込み主体として使えます。通常編集者には別のアカウントを使います。このモードはテストシートの保護対象ユーザー欄だけを置き換え、本番の書き込みSA、Cloud Runからのトークン取得、GitHubへの公開は検証しません。

組織内で承認されたOAuth経路から短命トークンを取得します。テスト書き込み主体には `openid email https://www.googleapis.com/auth/spreadsheets`、通常編集者には `https://www.googleapis.com/auth/spreadsheets` が必要です。トークンはチャットに貼らず、次の非表示入力欄にのみ入力します。

```bash
(
  set +x
  set -euo pipefail
  studio_tmp=$(mktemp -d)
  git clone -q --branch test/studio-sheets-live-124 \
    https://github.com/f9-fish/Yoshi.Lab.git "$studio_tmp/repo"
  cd "$studio_tmp/repo"
  studio_live=$(gcloud functions describe studioApi --gen2 \
    --project=yoshi-lab-db3eb --region=asia-northeast1 \
    --format='value(serviceConfig.environmentVariables.STUDIO_QUESTION_MASTER_SPREADSHEET_ID)')
  read -rp 'テスト書き込み主体のGoogleアカウントのメール: ' studio_maintainer
  read -rsp 'テスト書き込み主体のOAuthトークン: ' studio_write_token
  printf '\n' >&2
  read -rsp '別の通常編集者のOAuthトークン: ' studio_edit_token
  printf '\n' >&2
  printf '%s\n%s\n' "$studio_write_token" "$studio_edit_token" |
    node scripts/studio-issue124-sandbox.cjs \
      1UcSODwpJU-TuqeZMS00xateu_VLVYoUQCl21E5EgFLM "$studio_live" \
      yoshilab-question-writer@yoshi-lab-db3eb.iam.gserviceaccount.com "$studio_maintainer"
)
```

`MODE` の表示に続いて `PASS` が4行出れば、代替主体での検証は完了です。準備済みシートで一度でも書き込み試験を途中まで実行していた場合は、新しい専用シートを作り、コマンド内のテストシートIDを置き換えてください。

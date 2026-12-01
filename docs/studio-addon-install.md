# Sheets Editor add-onの設置と認証確認

PR #138のレビュー済みアドオンを使います。本書では、手動公開を無効のまま配布前の準備をします。既存の問題マスターへスクリプトを貼り付けると、シート編集者がスクリプトを変更できるため、独立したApps Scriptプロジェクトを使用します。

## Cloud Shellで1回実行

稼働中のAPIが `studioapi-00018-baz`、ソース適用済み、トラフィック100%、手動公開無効であることを読み取り専用で照合します。続けてレビュー済みの2ファイルだけを取得します。手動公開が有効、ソースが不一致、またはリビジョンが変わっている場合は止まります。実行による書き込みはCloud Shell内のZIP作成だけです。

```bash
studio_work=$(mktemp -d) &&
git clone -q --branch ops/studio-addon-install https://github.com/f9-fish/Yoshi.Lab.git "$studio_work/repo" &&
cd "$studio_work/repo" &&
python3 scripts/studio-addon-install-preflight.py --output "$studio_work/studio-editor-addon.zip" &&
unzip -q "$studio_work/studio-editor-addon.zip" -d "$studio_work/addon" &&
printf '設置用ファイル: %s\n' "$studio_work/addon"
```

出力の `editorAddonEnabled: false` を確認します。学校権限の照合は別工程なので、この時点の `workspaceAuthorizationVerified` は `false` です。

## 設置担当者が行う操作

1. [Apps Script](https://script.google.com/home) → **新しいプロジェクト**で独立プロジェクトを作ります。問題マスターの **拡張機能 → Apps Script** は使いません。プロジェクトの編集者・デプロイ担当は管理者だけにし、シート編集者にプロジェクトを共有しないでください。
2. 左の **プロジェクトの設定** で `appsscript.json` 表示をオンにし、ZIPの `Code.gs` と `appsscript.json` をそれぞれ貼り付けて保存します。既存のスクリプトやトリガーへの貼り付け・上書きは不要です。
3. **デプロイ → デプロイをテスト**で **Editor add-on** とSheetsのテスト文書を選び、学校の教員アカウントで同意画面とメニューを確認します。テスト文書は既存の専用シートを指定します。アドオンの **接続用クライアントIDを確認** を1回押し、表示値を控えます。本番では「入力欄を準備」「承認」「公開」のメニューはまだ実行しません。[Editor add-onのテスト手順](https://developers.google.com/apps-script/add-ons/how-tos/testing-editor-addons)

この手順で確認するのは、Sheetsでのメニュー表示、学校アカウントでの同意、Googleによるトークン発行、クライアントIDです。本番APIは無効状態で認証照合より先に停止するため、この時点では本番APIの教員認可を実測できません。教員・非教員の比較は、別途承認された隔離APIで、同じクライアントIDを使う**読み取り専用の認証試験**として実施します。隔離APIには本番の問題マスター、GitHub公開用Secretを接続しません。利用できる隔離APIがなければ、この試験を保留します。

## 学校Workspace管理者に必要な確認

- 管理コンソールの **セキュリティ → アクセスとデータ管理 → APIの制御** で、アドオンのOAuthクライアント、申請スコープ、対象OU・グループを照合します。学校が許可制の場合に限り、承認済みの教員グループに対して許可します。自動化には管理者認証が必要であり、この手順では変更しません。[WorkspaceのAPI制御](https://support.google.com/a/answer/7281227)
- 学校全体に配布する必要が生じた場合は、承認されたGoogle CloudプロジェクトのMarketplace SDKで**非公開・組織内の配布**を確認し、学校のMarketplace設定に沿って対象教員へ配布します。新規プロジェクト、API有効化、全校配布は本手順の範囲外です。[アドオンの公開](https://developers.google.com/apps-script/add-ons/how-tos/publish-add-on-overview)
- 配布に使う版のOAuthクライアントIDをテスト結果と照合します。テストと配布でIDが変わった場合は、そのIDで認証試験をやり直します。OAuthクライアントIDのみ記録し、トークンやシークレットは共有しません。

学校側の実認証が確認できるまで、本番の `--enable-script-audience` は実行しません。[既存の段階導入・復旧手順](studio-sheet-manual-publication.md)

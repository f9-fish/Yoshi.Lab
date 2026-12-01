# Studio履歴とSTEP 2・3の導入

履歴のエラー文は、タブ一覧取得後、Sheetsの `values:batchGetByDataFilter` がエラーを返した場合に出ます。旧ログには上流HTTPコードや理由がないため、対象本番リクエストのGoogle側の理由は未特定です。修正版はステータスと許可リスト内の理由を記録します。本文、タブ名、メール、トークン、上流のエラー本文は記録しません。

400/404ではタブごとの読取りと、必要に応じて引用符で保護したA1参照で試します。取得できた結果は元のバッチIDと同じ判定を通します。未取得タブは画面に件数を表示し、全件失敗、認証・利用枠・サービス障害は引き続きエラーにします。書き込みや公開は従来どおり固定シートIDで読み取るため、名前による代替は履歴検索に限定されます。

生成後、共有保存が成功するとSTEP 3へ進めます。STEP 2の編集内容と採用状態を確認して一括承認し、公開内容を確認してから公開します。未採用問題は共有下書きとして残ります。公開の確定結果が通信エラーなどで不明な場合は、既存の共有履歴で結果や保留状態を確認します。旧APIとの組み合わせでは共有バッチの履歴導線を使えます。

## Cloud Shellでの反映

レビュー済み実装コミットを履歴に残してマージし、最新mainを履歴付きで取得します。次は読み取り専用です。

```sh
python3 scripts/studio-publication-runtime-preflight.py --sheet-review
```

稼働ソースはIssue #142適用済みを想定し、更新対象は `index.js` と `question-master.cjs` の2件です。Pagesの対象は `teacher-studio.html` です。承認後、同じコマンドに次の2引数を付けます。

```sh
--apply-approved <今回のpreflightSha256> --receipt "$HOME/studio-sheet-review-before.json"
```

実行後に `sourceMatches: true`、`unexpectedSettingsDiff: []`、`publishedFileUnchanged: true` を確認します。履歴から既存の英C Lesson 8 Part 2を検索します。検索で失敗した場合は下の読み取り専用コマンドで、上流の分類のみを確認します。

```sh
gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="studioapi" AND (jsonPayload.event="studio_sheet_values_failed" OR jsonPayload.event="studio_sheet_values_fallback")' \
  --project=yoshi-lab-db3eb --freshness=1h --limit=20 \
  --format='table(timestamp,resource.labels.revision_name,jsonPayload.event,jsonPayload.httpStatus,jsonPayload.reason,jsonPayload.tabCount)'
```

公開試験は別途承認後に行います。切り戻しは `rollback --sheet-review --receipt "$HOME/studio-sheet-review-before.json"` でまず照合します。既存シートと公開教材は切り戻しで変更されません。

## 追補 403と読み取り専用スコープ

`studioapi-00025-bij` の実測は `values:batchGetByDataFilter` でHTTP 403 / `PERMISSION_DENIED`。接続確認が使うメタデータGETは成功しています。Google Sheets v4の公式Discovery定義では `values.batchGetByDataFilter` と `getByDataFilter` が `spreadsheets.readonly` を許容せず、`values.batchGet` と `values.get` は許容しています。旧履歴が要求したOAuthスコープとメソッドの不一致を確認できました。本番の旧ログにはErrorInfoの内訳がないため、Googleがそのリクエストで返した詳細コードは未採取です。[公式Discovery定義](https://github.com/googleapis/google-api-go-client/blob/main/sheets/v4/sheets-api.json) · [values.batchGet](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/batchGet)

修正後はリストのタブ名をA1として安全に引用し、読み取り専用の `values.batchGet` で取得します。結果を固定シートIDに対応づけ、管理ヘッダーと `numericId(batchId)` を検証します。400/404のみ単独GETで切り分け、403はエラーとして返します。スコープ不足・API無効・IAM拒否など許可リスト内の理由だけをログに追加します。書き込みが必要な経路は既存のID指定APIを維持します。

レビュー用ブランチで、承認前の読み取り専用照合を行えます。

```sh
python3 scripts/studio-publication-runtime-preflight.py --sheet-history-readonly --before-merge
```

レビュー済みコミットを履歴に残してマージした後は最新mainを取得し、`--before-merge` を外します。稼働ソースが `pre-sheet-history-readonly`、対象が `question-master.cjs` だけの場合に限り、承認後に改めて取得した照合値を `--apply-approved`、復旧レシートを `--receipt "$HOME/studio-sheet-history-readonly-before.json"` に渡します。IAM・Secret・環境変数は更新しません。切り戻しは同じレシートを使い、`rollback --sheet-history-readonly` で読み取り専用照合してから承認します。

実稼働確認は、履歴検索で対象バッチを取得できること、既存の保護タブとG〜J入力行がある場合にも原本の問題件数が一致することを確認します。上のログ照会の表示項目に `jsonPayload.method,jsonPayload.scopeReason` を追加すると、残る403を分類できます。

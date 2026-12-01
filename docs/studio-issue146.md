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

# PR #116 の事前確認、切り替え、復旧

PR #116の実行ソースは `studio-functions/index.js` と新規 `studio-functions/generation-quota.cjs` です。教員画面の変更は `teacher-studio.html` です。既存Practice、XP、Daily、ランキング、教材JSONの変更は含まれません。

## Cloud Shellで今すぐ実行できる読み取り専用チェック

```bash
work=$(mktemp -d) && git clone -q -b ops/studio-pr116-rollout https://github.com/f9-fish/Yoshi.Lab.git "$work/repo" && cd "$work/repo" && python3 scripts/studio-publication-runtime-preflight.py --pr 116
```

`pr116Deployed: false` はPR #113と同一の既知の実行ソースです。`true` はPR #116反映済みです。最後に確認済みの `studioapi-00009-wuc` は比較の目安です。現行リビジョンはコマンドの出力で確認してください。未知のソース、依存ロックの相違、90秒未満の実行期限、関数と稼働リビジョンの設定不一致、分割トラフィックは停止条件です。FirestoreやRTDBのカウント、Sheets、教材の内容は参照しません。Geminiも呼びません。

## 明示承認後の切り替え

新旧版で同じクォータレコードを使用するため、**分割トラフィックを使わず、旧版と新版の生成受付を重ねない**ことが必要です。

1. 管理者が旧版への新規生成受付を停止できる運用経路を用意し、Cloud Runの直接URLや既に開いた教員画面も含め、実際に旧版へ生成要求を送れないことを確認します。学校内の告知、画面ボタンの非表示、Cloud Loggingに記録が見えないことだけでは受付を保証できません。既存経路で止められない場合は適用を保留します。IAMや入口の一時的な変更が必要なら、その変更と復元を別途承認・検証します。このツールはそれらを操作しません。
2. 受付停止を確認したUTCの時刻を控え、実行期限＋30秒（90秒構成なら120秒）以上待ちます。Cloud LoggingのCloud Runリクエストログで対象リビジョンへのPOSTの完了を確認します。メンテナンス中に追加の成功した到達があれば停止時刻を取り直します。Cloud RunがHTTP期限で応答しても処理終了を単独では証明できないため、継続中の処理や障害を疑う場合は適用を保留します。
3. 受付を止めた状態で、読み取り専用チェックを再実行し、新しい照合値を取得します。明示承認後に次を実行します。

```bash
python3 scripts/studio-publication-runtime-preflight.py --pr 116 --receipt "$HOME/studio-pr116-before.json" --generation-paused-since '受付停止を確認したUTC時刻' --apply-approved '事前チェックの照合値'
```

時刻の形式は `YYYY-MM-DDTHH:MM:SSZ` です。ガードは管理者申告の時刻を検証します。実際の入口停止や実行中プロセスの有無は管理者が確認します。申告を開始前の時刻に置き換えて回避しないでください。

適用するCloud Functionsの項目は `buildConfig.source` だけです。元のZIPを基に、実行ファイル2件だけを更新します。新リビジョンが単独で100%を受け、`sourceMatches: true`、`unexpectedSettingsDiff: []`、`publishedFileUnchanged: true` になることを確認します。Geminiモデル、再試行、55秒、Secret参照、IAM、CORS、接続設定、トラフィックはソース・設定の照合対象です。既存の公開JSONに別作業による差分があれば、そのコミットを確認します。

## 生成を実行せずに検証

新しい教員画面を開いて、教員認証後に **成功枠 / リクエスト枠** が表示されることを確認します。Chromeの開発者ツールのNetwork欄で `generate/quota` のステータスが200であることを確認できます。HTTP POSTを使用しますが、ハンドラーはRealtime Databaseの `get()` だけを行います。生成ボタンは押す必要がありません。投入直後は旧カウントの一時的な確保が表示に反映される場合があります。

## ロールバック

`$HOME/studio-pr116-before.json` は、適用直前の元ソースの保管場所・世代・SHA-256、既存設定の全体と項目別の照合値を保存します。Secret値や設定の生値は記録しません。元の世代が必要なので、記録とアクセスを維持してください。

```bash
python3 scripts/studio-publication-runtime-preflight.py --pr 116 rollback --receipt "$HOME/studio-pr116-before.json"
```

これは読み取り専用です。復旧を承認した場合は受付停止・待機を再度確認した後、同じコマンドに `--generation-paused-since` と `--apply-approved` を追加します。元のアーカイブにない新規モジュールも除去されます。途中で未承認の設定・ソース変更が見つかるか、元の世代が失効していれば停止します。

DBの値は手動で編集しません。旧APIは既存の `count` を使用できます。旧APIが生成を受けると新形式の予約・成功内訳を保持できないため、復旧後に生成を再開するかは別途判断してください。Pagesの表示も戻す必要がある場合は、現在のmainを基に教員画面だけの復旧を別PRで扱います。

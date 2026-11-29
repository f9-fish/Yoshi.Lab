# PR #113 の反映前確認

PR #113 が変更した関数の実行ファイルは `studio-functions/index.js` だけです。PR #110 の実行ファイル一式と PR #113 の版を、最新 main と世代固定の稼働ZIPに対して照合します。

## 読み取り専用

Cloud Shell に次を1行で貼り付けます。Gemini、Sheets、教材公開は呼び出しません。

```bash
work=$(mktemp -d) && git clone -q -b ops/studio-pr113-rollout https://github.com/f9-fish/Yoshi.Lab.git "$work/repo" && cd "$work/repo" && python3 scripts/studio-publication-runtime-preflight.py --pr 113
```

`pr113Deployed: false` は既知のPR #110版、`true` はPR #113の実行ソースです。未知の稼働ソース、依存ファイルの差分、90秒未満または関数とCloud Runで不一致の実行期限、分割トラフィック、関数とリビジョン間の接続設定の不一致があれば停止します。最後に確認した `studioapi-00008-quy` と現在のリビジョンを比較してください。

## デプロイの明示承認後

`pr113Deployed: false` の場合に限り、同じチェックアウトで直近の照合値を指定します。

```bash
python3 scripts/studio-publication-runtime-preflight.py --pr 113 --apply-approved 'preflightSha256'
```

既存 Gen 2 関数の `buildConfig.source` だけを更新します。ZIPの変更対象は `index.js` です。既存モデル、Secret参照、CORS、IAM、トラフィック、本文・問題マスター、関数設定は前後で比較されます。LOW設定はレビュー済みソースとテストで確認します。 `sourceMatches: true`、`unexpectedSettingsDiff: []`、`publishedFileUnchanged: true`、新リビジョンを確認します。公開教材JSONに差分があれば、その間の公開コミットを確認します。このコマンド自体は公開教材ファイルを編集しません。

## バックアップと復旧

適用の直前に作られる `studio-pr113-before.json` を同じCloud Shellに保存します。接続前のソースアーカイブの保存場所・世代・SHA-256、既存設定の照合値が入ります。復旧用ソースはその世代から取得します。世代が失効した場合は自動復旧を停止します。

```bash
python3 scripts/studio-publication-runtime-preflight.py --pr 113 rollback
```

これは読み取り専用です。復旧を明示承認した場合に限り、同じコマンドに `--apply-approved 'rollbackの照合値'` を追加します。現在のソース・設定に想定外の変更があれば停止します。復旧対象は関数ソースだけです。Sheets、公開JSONやGitHub Pagesは操作しません。

テストは429・503、55秒の総期限、待機中断、他のHTTPエラーや通信例外を再試行しないことをモックで実行します。既存Practice、XP、Daily、Sheets下書き、公開処理は既存回帰テストを実行します。実Gemini再試行は別途承認後です。

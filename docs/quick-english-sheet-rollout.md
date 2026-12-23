# 一言英会話：問題マスター直接公開の稼働API更新（PR #274）

この手順は、PR #274をマージ済みで、PR #268の稼働ソースが適用済みであることを前提にする。既存Gen 2関数のソースZIPの `index.js`、`question-master.cjs` と新規 `quick-english-publish.cjs` だけを更新する。IAM、Secret参照、環境変数、Apps Script、学習履歴、教材JSONには書き込まない。

Cloud Shellで読み取り専用の事前確認を実行する。

```bash
work=$(mktemp -d) && git clone -q -b ops/quick-english-sheet-rollout https://github.com/f9-fish/Yoshi.Lab.git "$work/repo" && cd "$work/repo" && python3 scripts/studio-publication-runtime-preflight.py --quick-english-sheet
```

`runtimeSource: pre-quick-english-sheet`、`merged: true`、`sourceChanges` が3ファイルだけ、`editorAddonEnabled: true`、`editorAddonWritesEnabled: true` を確認する。既に `quick-english-sheetDeployed: true` なら更新不要。前提が異なる場合は停止する。APIの実行構成・全対象ソースと公開JSONは照合され、秘密値は表示されない。

同じチェックアウトで事前確認結果をレビューし、更新の承認後にだけ実行する。

```bash
python3 scripts/studio-publication-runtime-preflight.py --quick-english-sheet --receipt "$HOME/studio-quick-english-sheet-before.json" --apply-approved '事前確認のpreflightSha256'
```

`sourceMatches: true`、`unexpectedSettingsDiff: []`、`publishedFileUnchanged: true`、`quickEnglishFileUnchanged: true` を確認する。新リビジョンでの直接公開はこの操作には含まれない。

ロールバックもまず読み取り専用で確認する。

```bash
python3 scripts/studio-publication-runtime-preflight.py rollback --quick-english-sheet --receipt "$HOME/studio-quick-english-sheet-before.json"
```

復旧承認後に同じコマンドにその段階の `--apply-approved` を追加する。異なるソース・設定や元ソース世代が参照できない場合は停止する。

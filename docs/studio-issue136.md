# 本文Q&A（オープン）の導入

新規AI生成では、疑問詞で始まり、本文にある情報や本文から根拠をもって導ける内容を問う読解問題を作ります。英語の模範解答と質問の日本語訳も生成します。機械検証は疑問文、典型的な意見・仮定表現、英語と日本語の文字、Yes/No短答などの形式を確認します。質問への回答の正確さと本文との整合性は教員が確認してください。

内部キーは引き続き `discussion` です。既存の意見問題や手動編集データも従来どおり使用できます。Practiceでは新旧どちらも解答例と比較できる案内を表示します。

## Cloud Shell

マージ時は固定した実装コミットを履歴に残してください。マージ後、承認前は読み取り専用で照合します。

```sh
studio_work=$(mktemp -d) &&
git clone -q --branch main https://github.com/f9-fish/Yoshi.Lab.git "$studio_work/repo" &&
cd "$studio_work/repo" &&
python3 scripts/studio-publication-runtime-preflight.py --issue-136
```

想定は `studioapi-00016-dug` のIssue #134適用済みソースと、更新対象 `index.js`・`studio-core.cjs` の2件です。想定外のソースや設定で停止したら、上書きせずに差分を確認します。

承認後、同じディレクトリで直前の照合値を指定します。

```sh
read -r -p '承認済み preflightSha256: ' studio_fp &&
python3 scripts/studio-publication-runtime-preflight.py --issue-136 \
  --apply-approved "$studio_fp" --receipt "$HOME/studio-issue136-before.json"
```

`sourceMatches: true`、`unexpectedSettingsDiff: []`、`publishedFileUnchanged: true` を確認します。別途承認後、架空本文でオープンとクローズドを生成し、件数と形式を確認してください。

切り戻しの事前確認は次のとおりです。実際に復旧する場合は承認後に切り戻し用の照合値を `--apply-approved` に渡します。Pages、保存済み教材、公開JSONの切り戻しは含まれません。

```sh
python3 scripts/studio-publication-runtime-preflight.py rollback --issue-136 \
  --receipt "$HOME/studio-issue136-before.json"
```

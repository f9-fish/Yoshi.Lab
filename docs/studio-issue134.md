# Issue #134の導入と確認

新規AI生成の「本文Q&A（クローズド）」は、本文に基づくYes/No疑問文とYesまたはNoで始まる短答を要求します。根拠の補足は可能です。サーバーでは形式を検査します。短答の文法や本文との一致は教員が確認します。オープンQ&A、手動編集、保存済み・公開済み教材は従来の規則で扱います。

## Cloud Shell

100問の実生成試験が終わり、本番反映が承認されるまで適用を保留します。ガードはIssue #134の固定ソースがmainの履歴に存在し、最新mainの実行ソースと一致することを要求します。PRのマージ時は固定した実装コミットを履歴に残してください。

マージ後、読み取り専用で照合します。

```sh
studio_work=$(mktemp -d) &&
git clone -q --branch main https://github.com/f9-fish/Yoshi.Lab.git "$studio_work/repo" &&
cd "$studio_work/repo" &&
python3 scripts/studio-publication-runtime-preflight.py --issue-134
```

稼働版がPR #129相当で、対象が `index.js` と `studio-core.cjs` のみであることを確認します。承認後、同じディレクトリで今回の照合値を指定します。

```sh
read -r -p '承認済み preflightSha256: ' studio_fp &&
python3 scripts/studio-publication-runtime-preflight.py --issue-134 \
  --apply-approved "$studio_fp" --receipt "$HOME/studio-issue134-before.json"
```

`sourceMatches: true`、`unexpectedSettingsDiff: []`、`publishedFileUnchanged: true` を確認します。実生成は別途承認後、架空本文でクローズドのYes/No短答、オープンQ&A、指定件数を確認します。

切り戻しの事前確認は次のとおりです。実際に戻す場合は、承認後に切り戻し用の `--apply-approved` と照合値を追加します。

```sh
python3 scripts/studio-publication-runtime-preflight.py rollback --issue-134 \
  --receipt "$HOME/studio-issue134-before.json"
```

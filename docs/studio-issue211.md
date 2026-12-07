# 論表のおまかせ生成

教員画面で論表・Lesson・Partを選び、参考問題を貼り付けて生成します。初期設定では参考問題から文法事項と難易度を読み取り、適した形式と問題数を決めます。STEP 2で分類ごとの件数と問題を確認できます。

| 問題数の指定 | 生成数の検証 |
|---|---|
| AIにおまかせ | 1〜20問の範囲で出題構成を決定 |
| 少なめ／標準／多め | 10／20／30問 |
| 詳細設定の形式別指定 | 各形式0〜20問で指定した件数に一致 |

おまかせ生成は1つのGemini応答で出題構成と問題を取得します。各形式20問までとし、不要な形式は0問です。既存の8,192出力トークン、最大55秒の生成期限、エラー時の限定再試行の範囲で実行します。出題構成と分類別件数が一致しない応答や形式検証に失敗した応答は成功枠を消費せず、下書きへ進みません。詳細設定では既存の分割生成と補完処理を使います。

## Cloud Shellでの反映

デプロイガードが固定の実装コミットを照合します。レビュー後はコミット履歴を保持する通常のマージでmainに取り込んでください。Pagesが先に更新されても、論表のおまかせ生成はAPIが対応を返してから表示されます。

以下は最新mainで実行する読み取り専用の事前確認です。

```bash
git clone https://github.com/f9-fish/Yoshi.Lab.git
cd Yoshi.Lab
python3 scripts/studio-publication-runtime-preflight.py --issue-211
```

`runtimeSource: pre-issue211` かつ更新対象が `index.js` だけであることを確認します。稼働ソースがIssue #206適用版と一致しない場合は停止します。#206未適用なら [#206の手順](studio-issue206.md) で順に照合してください。

次の操作は本番反映の明示承認後に実施します。

```bash
read -r -p '#211の承認済みpreflightSha256: ' studio_approval
python3 scripts/studio-publication-runtime-preflight.py --issue-211 \
  --apply-approved "$studio_approval" --receipt "$HOME/studio-issue211-before.json"
```

`sourceMatches: true`、`unexpectedSettingsDiff: []`、`publishedFileUnchanged: true` を確認します。教員画面で論表を選択し、問題数の初期値に「AIにおまかせ」が表示されることを確認します。生成の確認も行う場合は、保存が有効な環境では下書きが作られるため、承認を得てから検証用の参考問題と単元を使います。

復旧の事前確認は `python3 scripts/studio-publication-runtime-preflight.py rollback --issue-211 --receipt "$HOME/studio-issue211-before.json"` です。出力された復旧用の照合値に対して別途承認を得てから、同じコマンドに `--apply-approved` と照合値を付けます。旧APIに戻ると教員画面では従来の設定欄が表示されます。

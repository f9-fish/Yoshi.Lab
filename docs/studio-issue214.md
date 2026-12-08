# 英C オープンQ&Aの模範解答

AI教材スタジオでは、英CのオープンQ&Aに「簡単 ver.」と「難しい ver.」が表示されます。STEP 2と保存済み教材の編集で、それぞれの文面を確認・編集できます。採用・承認・公開の対象は1問です。

問題マスターのI列（解答）は引き続き1セルです。2種類を編集する場合は、同じセルの中で次の形式を使います。J列は従来どおり日本語訳・補足です。

```text
簡単 ver.：To show respect for Dick.
難しい ver.：He accepted the offer because he wanted to show his respect for Dick.
```

公開済みの行を編集した後は、Studioの「シートの編集内容を反映」で差分を確認して公開できます。見出しのない従来の解答セルは、引き続き単一の模範解答として扱います。既存タブの列変更やデータ移行は不要です。

## Cloud Shellでの導入

固定の実行ソースを照合するため、レビュー後は実装コミットの履歴を保持する通常マージを使用します。最新mainのリポジトリ内で次の読み取り専用コマンドを実行します。

```bash
python3 scripts/studio-publication-runtime-preflight.py --issue-214
```

`runtimeSource: pre-issue214` の場合は#211を適用済みです。稼働版の照合に失敗した場合は、`--issue-211` で#206適用状態を確認します。#206も未適用の場合は `--issue-206` から確認し、#206、#211、#214の順で段階適用します。各段階で読み取り専用の照合値を採取し、個別に承認を得てください。

#214の実際のデプロイは承認後に実行します。

```bash
read -r -p '#214の承認済みpreflightSha256: ' studio_approval
python3 scripts/studio-publication-runtime-preflight.py --issue-214 \
  --apply-approved "$studio_approval" --receipt "$HOME/studio-issue214-before.json"
```

`sourceMatches: true`、`unexpectedSettingsDiff: []`、`publishedFileUnchanged: true` を確認します。実機で生成・保存・公開を検証する場合は別途承認を得て、検証用単元を使います。

復旧の読み取り専用確認は `python3 scripts/studio-publication-runtime-preflight.py rollback --issue-214 --receipt "$HOME/studio-issue214-before.json"` です。復旧の適用にも別途承認と復旧用照合値が必要です。2種類の解答を保存した後に旧APIへ戻す場合は、旧APIでの対象行の編集・再公開・取り下げを控えてください。旧版は2種類の解答を区別して扱えません。

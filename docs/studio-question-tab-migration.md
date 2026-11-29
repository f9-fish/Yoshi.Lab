# Issue #120 問題マスターのタブ名変更

タブの識別・読取は `gridRange.sheetId` を指定する Sheets API で行います。保存・編集・承認・公開の更新もこれまでと同じIDを使います。ヘッダー、UUID、決定的なタブID、行のバッチ・単元の一致を検査します。該当しないタブは履歴に表示しません。検索は数値ID順のカーソルを使い、以前の `batch_<uuid>` カーソルも対応するIDへ読み替えます。改名してもカーソルの位置は変わりません。

新規タブは `英C_Lesson9_Part3` のように登録し、同名なら `_02`、`_03` と続けます。科目・単元・Partの表示名だけを整形し、行に保存する元の値は維持します。競合後は先に同一IDの保存結果を照合し、タイトル競合であることを確認した場合だけ再試行します。

## 読み取り専用の本番確認

```bash
work=$(mktemp -d) && git clone -q -b fix/studio-sheet-id-tabs https://github.com/f9-fish/Yoshi.Lab.git "$work/repo" && cd "$work/repo" && python3 scripts/studio-publication-runtime-preflight.py --issue-120
```

既知のソースと最新main、稼働アーカイブ、設定、両マスターの接続状態を確認します。Gemini 3.6 Flash、90秒以上の関数期限、単一リビジョン100%を前提にします。LOW、55秒期限、生成枠などの既存コードが既知の基準と一致しなければ停止します。

PRのマージとデプロイを承認後、`merged: true` と直近の照合値を確認した場合だけ、次を実行します。

```bash
python3 scripts/studio-publication-runtime-preflight.py --issue-120 --receipt "$HOME/studio-issue120-before.json" --apply-approved '事前確認の照合値'
```

既存Gen 2関数のソースZIPの `question-master.cjs` のみを更新します。環境変数・Secret・IAM・トラフィックを更新対象に含めません。新リビジョン、`sourceMatches: true`、`unexpectedSettingsDiff: []` と `publishedFileUnchanged: true` を確認します。

## 反映後の確認と既存2タブの改名

1. 教員画面で、旧UUID名のタブにある既存バッチを履歴検索で開けることを確認します。`generate/quota` の表示も確認できます。既存バッチの編集・公開や新規生成は不要です。書き込みを伴う確認は、承認済みのテスト環境またはテストデータで行います。
2. 既存の問題マスターに対する承認済みのSheets OAuthトークンを利用し、読み取り専用の計画を作成します。計画では旧形式のタブがちょうど2件である場合に限り、実データの科目・Lesson・Partから移行先を決定します。Bearerトークンをチャット、コマンド引数、作業ログに保存しないでください。

```bash
read -r -p '問題マスターのシートID: ' question_sheet
rename_receipt="$HOME/studio-issue120-tab-plan.json"
( set +x; read -rsp '承認済みSheets OAuthトークン: ' sheets_token && printf '\n' >&2 && printf '%s' "$sheets_token" | node scripts/studio-question-tab-migration.cjs plan --sheet-id "$question_sheet" --receipt "$rename_receipt" )
```

3. 表示されたIDと改名内容を確認し、反映済みAPIの動作確認を完了してから、他のタブ改名を一時停止した状態で適用します。タブ名にはSheetsの同時編集に対する条件付き更新APIがないため、管理者同士で作業時間を調整してください。

```bash
( set +x; read -rsp '承認済みSheets OAuthトークン: ' sheets_token && printf '\n' >&2 && printf '%s' "$sheets_token" | node scripts/studio-question-tab-migration.cjs apply --sheet-id "$question_sheet" --receipt "$rename_receipt" --approved --smoke-verified )
```

適用時に最新の稼働ソース、設定中のシートID、改名前の計画を再検証します。単一の `batchUpdate` で `title` フィールドだけを更新し、IDとバッチ構造を再確認します。シートの行を削除・再作成する手順はありません。

## 復旧

改名後の旧APIは新しいタブ名を参照できません。旧APIへ戻す場合、先にこのツールの `rollback` を使って2件の名前を戻します。`apply` を `rollback` に変更し、同じ移行記録と承認フラグを使用します。別の改名や衝突が検出された場合は停止し、Sheets上の名前を管理者が確認します。通信が切れて成否が不明な場合は、IDと現行名を先に読み取り確認してください。

ソースの復旧は以下で事前確認します。改名後に新しい名称で作成されたバッチがあれば、そのまま旧APIに戻すと見えなくなるため、事前に対象タブを確認し、必要なら互換性を保つ修正を優先します。

```bash
python3 scripts/studio-publication-runtime-preflight.py --issue-120 rollback --receipt "$HOME/studio-issue120-before.json"
```

ソースの復旧を承認した場合のみ、同じコマンドに `--apply-approved` と新しい照合値を追加します。元ソース世代や設定の検証ができなければ停止します。

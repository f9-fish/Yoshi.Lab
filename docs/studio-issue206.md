# 問題マスターで修正した公開済み問題を反映する

教員はAI教材スタジオのSTEP 1で科目、Lesson、Partを指定し、**シートの編集内容を反映**を押します。公開元のタブが複数ある場合は編集したタブを選択します。対象タブのリンクから問題マスターを開けます。変更前と変更後を読み、**確認した変更を公開**で反映します。英C Lesson 8 Part 2では、対象タブの名前とリンク先の `gid=1235312718` を照合してください。

対象は、公開JSONに同じIDで存在する公開済み・採用済み行です。H〜Jの差分のみ反映します。G列の形式変更、IDの変更や削除、空欄や数式、重複、他のタブを検出した場合は対象の公開を停止します。承認済みでも未公開の行は公開対象外です。Geminiの呼び出しや生成枠の予約はなく、通常の公開枠を使います。

公開時はGitHubのファイルSHAとシートの版・内容を再確認します。GitHubの保存とSheetsのコミット欄更新をまたぐ処理なので、通信エラー時は確認画面に留まり、同じ変更を再試行してください。試行済みのコミットを履歴から検証し、同じ差分の再コミットを避けます。Google Sheetsのブラウザ編集とGitHub保存を一つのトランザクションにすることはできません。最後の読み取り後に直接編集した場合は、確認済みの内容が先に公開され、後からの編集はシートに残ります。シートのH〜Jは書き戻しません。競合の表示が出たら、公開済みJSONとシートを確認し、新しい差分を取り直してください。復旧のために手動でステータスを変更する必要はありません。

## 事前確認と反映

PRブランチのCloud Shellで実行する読み取り専用チェックです。

```sh
studio206=$(mktemp -d) &&
git clone -q -b feat/studio-sheet-republish-206 https://github.com/f9-fish/Yoshi.Lab.git "$studio206/repo" &&
cd "$studio206/repo" &&
python3 scripts/studio-publication-runtime-preflight.py --issue-206 --before-merge
```

稼働ソースはIssue #163の既知の版と照合します。更新対象は `index.js`、`question-master.cjs`、新規 `sheet-republish.cjs` です。設定・公開教材JSONのSHAを前後で照合します。実際のデプロイ前に、PRをレビューし、レビュー済みコミットの履歴を保持したマージを行います。マージ後は最新mainで `--before-merge` を外し、チェックを再実行してください。

デプロイ承認後にのみ、最新の事前チェックで得た値を入力します。

```sh
read -r -p '承認した事前確認SHA-256: ' studio206_approval &&
python3 scripts/studio-publication-runtime-preflight.py --issue-206 \
  --apply-approved "$studio206_approval" --receipt "$HOME/studio-issue206-before.json"
```

既存の教員認証、書き込み用サービスアカウント、GitHub Secret、CORS、Gemini設定、Editor add-onを再利用します。Apps Script、IAM、Secretsの更新は不要です。Studioを開き、英C Lesson 8 Part 2で修正済みQ&Aの差分まで確認してください。実教材の公開は別途承認を受けてから確定します。

切り戻しは `rollback --issue-206 --receipt "$HOME/studio-issue206-before.json"` で読み取り専用の照合を行い、別途承認後、得られた照合値を `--apply-approved` で指定します。これはAPIソースの復旧です。公開済みの内容を戻す場合は、後続の編集を確認し、対象IDの修正コミットの差分だけを個別に戻してください。

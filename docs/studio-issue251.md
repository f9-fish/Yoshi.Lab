# 問題マスターの再公開と欠落行の監査

「シートの編集内容を反映」で科目・Lesson・Part・バッチを指定します。既存の公開IDと一致する問題のH:Jのみ、差分確認後に公開できます。関係のない欠落行は警告し、その問題の公開内容を保持します。公開中の問題を別のIDに置き換えた疑い、IDの重複、形式・状態・公開先の不一致があれば停止します。日本語・旧英語の分類表記と、オープンQ&Aの簡単・難しい解答に対応します。

英C Lesson 8 Part 4では、Issue記載の読み取り照合で、公開済みの `visit` と `visit at` の管理行が見つかりませんでした。欠落が起きた操作と削除の意図は未確認です。従来の公開処理は予約・公開完了時に既存行のH:Jを含む範囲を書き戻していました。今回の修正でこれらの更新は管理列に限定し、手動直接公開の取り込みでも、既存問題は版番号だけを更新します。確認済みの公開データ、問題ID、XP、学習履歴はそのまま使います。

## Cloud Shellで全タブを読み取り専用監査

問題マスターを閲覧できる既存のCloud Shellアカウントで実行します。ホームディレクトリから実行できます。PRマージ後はブランチ名を `main` に変更できます。監査はSheetsとGitHubにGETでアクセスし、詳細は権限0600のローカルファイルに保存します。

```bash
studio_251_repo=$(mktemp -d) &&
git -c http.version=HTTP/1.1 clone -q --depth 1 --single-branch -b fix/sheet-republish-251 https://github.com/f9-fish/Yoshi.Lab.git "$studio_251_repo/repo" &&
studio_251_audit=$(mktemp -d) &&
node "$studio_251_repo/repo/scripts/audit-sheet-republish-251.cjs" --audit --receipt "$studio_251_audit/audit.json" &&
printf '監査詳細: %s\n' "$studio_251_audit/audit.json"
```

結果の `missing` は対応行なし、`duplicate` はID重複、`type`・`status`・`destination` はそれぞれ形式・状態・公開先の不一致です。`unmapped` は別の公開IDを置き換えた可能性、`table-format` は管理行の構造異常、`missing-tab` はタブの欠落、`slot` は科目・Lesson・Partの不一致です。異常を検出しても監査は変更を加えません。

## 本番導入

1. PRマージ後、Cloud Shellで履歴を含む最新mainを取得し、事前確認を実行します。

   ```bash
   studio_251_release=$(mktemp -d) &&
   git -c http.version=HTTP/1.1 clone -q --filter=blob:none --single-branch -b main https://github.com/f9-fish/Yoshi.Lab.git "$studio_251_release/repo" &&
   cd "$studio_251_release/repo" &&
   python3 scripts/studio-publication-runtime-preflight.py --issue-251
   ```

2. 稼働ソースがレビュー済みの #244 と一致し、`environmentChanges` が空、変更予定のソースが `question-master.cjs` と `sheet-republish.cjs` の2ファイルであることを確認します。承認後、同じディレクトリから事前確認結果のSHAを使います。

   ```bash
   read -r -p '承認した preflightSha256: ' studio_251_sha &&
   python3 scripts/studio-publication-runtime-preflight.py --issue-251 --apply-approved "$studio_251_sha" --receipt "$HOME/studio-issue251-before.json"
   ```

3. `sourceMatches: true`、`unexpectedSettingsDiff: []`、`publishedFileUnchanged: true` を確認します。Pages反映後、Studioで再プレビューし、Part 4で意図したH:Jの差分のみが表示されることを確認します。Apps Scriptの更新は不要です。

## 欠落行を戻す必要がある場合

所有者が削除を意図していないと確認でき、削除前のシート版などから元の管理行を取得できた場合に限ります。控え用ディレクトリに `evidence.json` を作り、`sheetId` に対象タブの数値ID、`ids` に対象の完全な問題ID、`values` に履歴版のA:Tをヘッダー込みの行配列で保存します。行を手作業で再構成せず、履歴の値をそのまま使用してください。

同じCloud Shellから次を実行すると、対象IDと照合SHAを表示し、現行A:Tのバックアップを新規ファイルに保存します。

```bash
node "$studio_251_repo/repo/scripts/audit-sheet-republish-251.cjs" --evidence "$studio_251_audit/evidence.json" --receipt "$studio_251_audit/repair-before.json"
```

復元が承認されたら、作業中は対象タブの直接編集とStudio・アドオンの公開操作を一時停止します。Sheetsの画面からの操作は版トークンによる排他制御の対象外です。次の一回の実行で公開JSONとタブを読み直し、差分が一致する場合だけ管理行を追加します。既存の管理行では版番号だけ更新し、右側のU:Xは対象外です。管理領域の下にあるG:Jの入力行は内容を保ったまま下へ移動します。

```bash
read -r -p '復元を承認したSHA: ' studio_251_repair_sha &&
node "$studio_251_repo/repo/scripts/audit-sheet-republish-251.cjs" --evidence "$studio_251_audit/evidence.json" --receipt "$studio_251_audit/repair-before.json" --approve "$studio_251_repair_sha"
```

再度監査して対象の欠落解消を確認してください。更新後検証で停止した場合は、控えと現行値を照合してから次の操作を決めます。控え全体の上書きは復元後の編集を失うため避けてください。

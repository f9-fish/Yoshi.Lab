# シーズン実績バッジの公開と保全

ランキングは各終了済みシーズンの確定済みバッジを参照します。既定は最新獲得バッジです。MY PAGEで過去のバッジを選択、または非表示にできます。非表示にしても確定実績はMY PAGEに残ります。

| パス | 内容と権限 |
| --- | --- |
| `seasonAchievements/{season}/students/{uid}` | 既存の確定記録。本人限定で参照。 |
| `seasonAchievements/{season}/ranking` | 既存の表示用バッジと最終TOP10。登録済みの確認済みGoogleユーザーが参照。 |
| `seasonBadgeDetails/{season}/{uid}` | バッジ詳細の最終順位と最終XPのみ。前行と同じ利用者が、選択した1人分だけ参照。 |
| `seasonBadgePreferences/{uid}` | 表示するシーズンID、非表示、または既定。登録済みの確認済みGoogleユーザーが参照し、本人のみ変更。シーズンを指定する際は本人の確定記録と表示用バッジの両方が必要。 |

最終XPの公開対象は既存ランキングを閲覧できる登録者です。承認時に学校の方針と照合してください。学習日数、個人の学習履歴、メールアドレスは追加公開しません。スナップショットも公開用詳細も管理者による初回作成のみで、クライアントからの付与・編集は拒否します。現在のXPやランキングから過去の実績を復元する処理はありません。

## 管理者確認と段階導入

本番DBの保存状況はリポジトリからは判定できません。承認済みADCで接続したCloud Shellから、以下のドライランを実行すると、確定記録の有無・件数を、UIDや個人の値を出力せずに確認できます。確定済みスナップショットが確認できない場合は、[S1の確定手順](season-achievements-86.md)で根拠を確認してください。

```sh
npm ci --prefix studio-functions
node scripts/publish-season-badge-details.cjs --season 2026-S3 \
  --project-id yoshi-lab-db3eb \
  --database-url https://yoshi-lab-db3eb-default-rtdb.firebaseio.com
```

承認後の順序は以下のとおりです。

1. Firebase Consoleから最新Rulesを取得し、承認済みの保管先に保存します。次のコマンドで提案を作り、差分を確認します。既存の実績Rulesが提案済みの形と異なる場合は停止するため、管理者が個別に照合します。
   ```sh
   node scripts/merge-season-badge-display-rules.cjs current.rules.json proposed.rules.json
   git diff --no-index current.rules.json proposed.rules.json
   ```
2. 確定記録のドライラン結果と最終XPの公開範囲を学校が承認した場合、同じコマンドに `--publish-sha256 <ドライランのsha256>` を追加します。公開用の新規パスだけに書き込みます。再実行は内容一致時だけ成功し、別内容での上書きを拒否します。
3. 管理者承認後にFirebase ConsoleでRules差分を公開し、レビューが済んだPRをマージします。本人・他の登録済み生徒・未登録ユーザーで公開範囲を確認します。
4. 表示を戻す場合は画面変更をリバートし、必要に応じて公開前のRulesへ戻します。確定記録を削除・再計算する操作は不要です。

## SEASON 2以降

SEASON 2（`2026-S4`）の締切は2027年2月26日00:00 JSTです。締切を証明できる検証済み復元点と証跡を用意し、既存手順の `seal` と `finalize-season-achievements.cjs` に `--season 2026-S4` を指定してください。ドライラン、SHA照合、管理者による確定の順序はS1と同じです。確定後は上記の詳細公開コマンドを同じシーズンIDで実行します。終了前の確定は拒否され、同じ入力で再実行しても既存記録は保持されます。将来のシーズンは現在シーズンの定義と確定ツールの対象期間の両方へ登録します。

Cloud Shellからの本番作業は、このPRの実装・テストとは別の承認対象です。

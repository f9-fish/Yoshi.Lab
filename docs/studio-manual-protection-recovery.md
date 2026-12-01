# 自作入力欄の保護照合と再準備

従来の保護照合は、タブ全体の範囲を `{sheetId}` だけと判断していました。Google SheetsのGridRangeでは、行・列の開始を0で明示しても、末尾に上限のない同じ全体範囲を表現できます。書き込み後の読み戻しに失敗した場合、保存自体は完了している可能性があります。対象本番タブのAPI応答は未取得であり、今回どの項目が不一致だったかは未確定です。

修正版は、明示された0と省略された開始位置を同等に扱い、終端のある範囲やA:Tにかかる例外を引き続き拒否します。Sheet APIの `requestingUserCanEdit` がfalse、編集者情報が取得できない、別の編集者・グループ・ドメインの許可がある場合も停止します。[ProtectedRange](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/sheets#ProtectedRange) · [GridRange](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/other#GridRange)

再準備では、保護・見出し・準備記録がそろっていれば書き込みを行いません。一部が準備済みの場合、安全に補えるものだけを追加します。既存入力値は消去せず、不明な保護や別用途の見出しを検出した場合は停止します。復旧のために保護を手作業で削除する必要はありません。

## 承認前の読み取り専用照合

レビュー用ブランチから実行します。

```sh
python3 scripts/studio-publication-runtime-preflight.py --sheet-protection --before-merge
```

マージ後は最新mainを取得して `--before-merge` を外します。マージは実装コミットを保持してください。適用対象は `question-master.cjs` だけです。承認後に新しい照合値と `--receipt "$HOME/studio-sheet-protection-before.json"` を使います。既存の本人限定設定や書き込みフラグは更新対象外です。

適用後にソース、設定、公開JSONの事後照合が成功したら、対象タブで一度だけ「このタブに入力欄を準備」を実行します。再度失敗した場合はAPIの保護応答を、書き込み用サービスアカウントと同じ主体で読み取れる承認済み経路で確認します。確認項目は警告のみか、範囲の開始・終了、例外範囲、実行主体の編集可否、編集者欄の有無です。メール一覧やAuthトークンは共有しません。

ソースを戻す場合は `rollback --sheet-protection --receipt "$HOME/studio-sheet-protection-before.json"` でまず読み取り専用照合を行います。

## 所有者と書き込み専用サービスアカウントが両方表示される場合

以前の判定は編集者欄がサービスアカウント1件であることを要求したため、両アカウントがAPIの編集者リストに含まれる場合は拒否します。GUIで見える編集者と実APIの返却値の違いを確認するには、対象スプレッドシートIDと対象タブURLの `gid`、既存の承認済みOAuth経路で得た短命トークンを使います。Sheetsの読取りとDriveメタデータの読取りが必要です。できれば書き込み用サービスアカウントと同じ主体を使います。別主体の結果で `editors` が省略された場合は本番APIの結果を代用できません。

```bash
(
  set +x
  read -rp '問題マスターのシートID: ' studio_sheet &&
  read -rp '対象タブのgid: ' studio_gid &&
  read -rsp '読取り用の短命OAuthトークン: ' studio_token &&
  printf '\n' >&2 &&
  printf '%s' "$studio_token" |
    node scripts/studio-sheet-protection-audit.cjs "$studio_sheet" "$studio_gid" \
      yoshilab-question-writer@yoshi-lab-db3eb.iam.gserviceaccount.com
)
```

2件ともGETです。トークンとメールアドレスは出力しません。 `ownerListed: true`、`writerListed: true`、`userCount: 2`、`otherUserCount: 0` なら、所有者が編集者リストに含まれています。以前に確認したように代理権限がない場合は、権限を変更せず、既存の承認済み経路が使える管理者に任せてください。

修正版では、書き込みSA以外に1人だけ含まれる場合、既存の短命トークン発行経路を使ってDriveメタデータ読み取り専用トークンを取得し、対象ファイルの単独所有者と照合します。Drive APIが利用できない、所有者が不明、共有ドライブ、別ユーザー・グループ・ドメイン許可の場合は停止します。書き込みSAだけの保護ではDrive APIを呼びません。Drive APIの状態は次の読み取り専用コマンドで確認できます。無効な場合は自動で有効化しません。

```sh
gcloud services list --enabled --project=yoshi-lab-db3eb \
  --filter='config.name=drive.googleapis.com' --format='value(config.name)'
```

今回の反映前の読み取り専用照合は、レビュー用ブランチで `python3 scripts/studio-publication-runtime-preflight.py --sheet-drive-owner --before-merge` です。マージ後は最新mainで `--before-merge` を外します。承認後、今回の照合値と `--receipt "$HOME/studio-sheet-drive-owner-before.json"` を指定します。更新対象は `question-master.cjs` のみです。切り戻しは `rollback --sheet-drive-owner` と同じレシートでまず照合します。

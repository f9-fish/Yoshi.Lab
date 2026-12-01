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

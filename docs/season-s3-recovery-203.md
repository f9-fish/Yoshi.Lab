# SEASON 1 ゲーム内報酬の復元

対象は `2026-S3` のみです。11月28日 11:13:15 JST とされる原本の、保存された時刻を使って、11月28日 00:00 JST以降の記録を除外します。日付とファイルの対応は管理者がダウンロード記録と照合します。締切を証明した確定処理とは別経路です。

## 1. Cloud Shellでドライラン

以下をまとめて貼り付けます。ダウンロード記録を見て、11月27日の原本を選んでください。出力に氏名、UID、生の学習記録は含まれません。

```bash
s3_repo=$(mktemp -d) &&
git clone -q -b fix/season-s3-audit-match-205 --single-branch \
  https://github.com/f9-fish/Yoshi.Lab.git "$s3_repo/repo" &&
read -r -p '11/27の原本は 1: data.json / 2: data_(1).json: ' s3_order &&
{
  s3_a="$HOME/yoshi-lab-db3eb-default-rtdb_data.json"
  s3_b="$HOME/yoshi-lab-db3eb-default-rtdb_data_(1).json"
  case "$s3_order" in
    1) s3_before=$s3_a; s3_after=$s3_b ;;
    2) s3_before=$s3_b; s3_after=$s3_a ;;
    *) unset s3_before s3_after ;;
  esac
  test -n "${s3_before:-}" &&
  LC_ALL=ja_JP.UTF-8 LANG=ja_JP.UTF-8 node "$s3_repo/repo/scripts/recover-season-s3-badges.cjs" \
    --before "$s3_before" --after "$s3_after"
}
```

確認する値は `matchesReportedAudit`、`auditMismatches`（不一致項目名のみ）、`maxDeltaBreakdowns`、`approvalSha256` です。報告済みの186人、合計1,371,986 XP、最大差13,915 XP、記録件数、ランク内訳、変更・削除の有無を再照合します。一致しない場合は保存を拒否します。証明できていない取得日時は `backupTimeVerified: false`、締切の正確性は `cutoffProven: false` と表示します。

`maxDeltaBreakdowns` は、最大差に該当する候補について、11/28候補から11/27候補を引いた通常XP・Daily XP・週間ボーナス・上限調整を表示します。この4項目の合計が `seasonXp` です。同じ内容の記録が複数ある場合は、その余分な件数の差も示します。既存XPルールに合わせ、同一内容という理由だけで記録を除外しません。実原本は開発環境で参照していません。

## 2. 承認後にのみ保存

学校の公開承認と、管理者によるドライラン結果の最終承認が必要です。最終順位・最終XPの閲覧範囲は、既存のバッジ表示と同じく学校の登録済み・確認済みGoogleアカウントです。PR #197のRulesが適用済みでなければ、[実績バッジのRules手順](season-badge-display-196.md) に従って差分をレビューし、別途承認後に公開してください。

同じCloud Shellセッションで、学校承認済みの管理者ADCを使い、以下を実行します。ドライランの `approvalSha256` を入力します。

```bash
read -r -p '承認したドライランのapprovalSha256: ' s3_approved &&
npm ci --prefix "$s3_repo/repo/studio-functions" &&
LC_ALL=ja_JP.UTF-8 LANG=ja_JP.UTF-8 node "$s3_repo/repo/scripts/recover-season-s3-badges.cjs" \
  --before "$s3_before" --after "$s3_after" --apply-approved "$s3_approved"
```

書き込み先は `seasonAchievements/2026-S3` と `seasonBadgeDetails/2026-S3` だけです。確定元、履歴、XP、ランキングのキャッシュには書き込みません。原本と候補のハッシュ・復元方針は管理者限定のメタデータに保存します。各保存は初回作成のトランザクションを使い、既存の異なる結果を検出すると停止します。実績の保存後に公開詳細で失敗した場合は、同じ原本と承認値で再実行すると、元の実績を保ったまま公開詳細の保存を再開します。

ランキングとMY PAGEでは復元した結果に「復元」と表示します。表示を停止する際は、既存Rulesの該当する `$season` の読み取り条件に `$season !== '2026-S3'` を追加して、S1の実績と公開詳細だけを非公開にする差分を管理者が個別にレビューしてください。従来の画面に戻すだけでは既存のS1表示が残り得ます。付与済みのデータを削除・再計算する操作は行いません。将来シーズンは従来の締切証跡つき確定経路を使用します。

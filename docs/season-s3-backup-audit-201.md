# SEASON 1 のバックアップ検証

`2026-S3` の締切は **2026年11月28日 00:00 JST** です。このツールはCloud Shellにある2件のJSONを読み取り、候補を比較します。Firebase、ネットワーク、認証、既存の確定ファイルは使いません。GitHubからツールを取得する操作だけがネットワークを使い、原本のJSONは送信しません。

## Cloud Shellで実行

元のダウンロード記録で、**11月27日 11:58:13 JST** のファイルがどちらか確認してください。ファイル名の連番やローカルの更新時刻から順序を推定しません。以下をまとめて貼り付け、対応する番号を入力します。

```bash
(
  set -eu
  read -r -p '11月27日の原本は 1: data.json / 2: data_(1).json: ' s3_order
  s3_first="$HOME/yoshi-lab-db3eb-default-rtdb_data.json"
  s3_second="$HOME/yoshi-lab-db3eb-default-rtdb_data_(1).json"
  case "$s3_order" in
    1) s3_before=$s3_first; s3_after=$s3_second ;;
    2) s3_before=$s3_second; s3_after=$s3_first ;;
    *) exit 1 ;;
  esac
  s3_work=$(mktemp -d)
  git clone -q --single-branch -b ops/season-s3-backup-audit-201 https://github.com/f9-fish/Yoshi.Lab.git "$s3_work/repo"
  LC_ALL=ja_JP.UTF-8 LANG=ja_JP.UTF-8 node "$s3_work/repo/scripts/audit-season-s3-backups.cjs" \
    --before "$s3_before" --after "$s3_after" \
    --before-time '2026-11-27T11:58:13+09:00' --after-time '2026-11-28T11:13:15+09:00'
)
```

Node.js 24を使用します。依存パッケージのインストールは不要です。画面に出るのは件数、集計値、検証上の制約のみです。個別の候補が必要な場合は、同じコマンドに `--output-dir "$(mktemp -d "$HOME/s3-candidates.XXXXXX")"` を追加します。管理者は出力先を変数で控えても構いません。所有者限定かつGit管理外の場所に、UID付きの候補ファイルを権限600で新規作成します。氏名、学習記録の原文は含みません。候補ファイルは外部共有やコミットの対象にしないでください。

## 結果の読み方

- `earlierBackup` は11月27日時点の記録から算出した先行候補です。
- `laterBackupWithTimestampCutoff` は11月28日の原本に残っていた記録のうち、保存されている日時を既存の確定集計の条件に当てた候補です。2件のプロフィールや学習記録は合成しません。早い候補と遅い候補は、実際の締切値の下限・上限としても扱えません。
- `differences` では、プロフィールと学習記録の追加・編集・削除、順位・XP・ランク・バッジ・週間ボーナスの変動件数を確認できます。記録時刻を書き換えた行は、変更前後に属する両方の期間に計上します。
- 締切はミリ秒単位の排他的な境界です。締切前に開始し、締切以降に完了したDailyは締切候補から除外します。完了時刻が無い旧形式は既存の互換集計を維持し、その件数を出します。取得日時より未来の記録、時刻の欠損、Dailyの日付不一致などは時計や記録状態の調査材料です。
- ランキング用キャッシュのXPは採用しません。既存の学習記録、週間ボーナス、同点比較、レディアント判定から各候補を計算します。

`candidate-only` と `cutoffProven: false` は常に出ます。差分がゼロでも、締切以降の編集・削除、両取得間に消えた記録、端末時計や通信遅延を除外できません。確定に進むには、締切直前の検証済み復元点、または全書き込み経路の変更を追跡できて同時点を再現できる監査証跡が必要です。[既存の証跡検証と確定手順](season-achievements-86.md) を参照してください。このツールは証跡や確定用入力を生成しません。

本番バックアップ2件の中身は実装時に確認していません。ここで示す候補件数や差分は実ファイルをCloud Shellで検証したときに初めて判明します。

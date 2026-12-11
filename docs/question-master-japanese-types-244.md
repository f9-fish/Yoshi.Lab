# 問題マスター G列の日本語表記

| 内部形式 | シート表示 |
| --- | --- |
| vocabulary | 単語 |
| idiom | 熟語 |
| cloze | 穴あき問題 |
| qa | クローズドQ&A |
| discussion | オープンQ&A |
| trueFalse | T/F問題 |
| wordForm | 語形変化 |
| reorder | 並べ替え |
| composition | 英作文 |
| source | 教材本文 |

新規のAI生成、自作入力（G〜J・旧U〜X）、Studioの編集・承認・公開で保存した管理行のG列は日本語になります。手動入力と編集タブでは日本語・旧英語の両方を利用できます。新しい編集タブの選択肢では日本語を先に表示します。管理タブの既存保護、入力欄、書式は維持します。問題IDと公開用の形式キーは従来どおりです。Lesson 8 Part 1の質問内容や分類の再判定は実施しません。

## 導入順

1. PRは履歴を保つ方式でマージします。Cloud Shellで最新mainを取得し、`python3 scripts/studio-publication-runtime-preflight.py --issue-244` を実行します。#235の適用前ソースで停止する場合は、#235の互換済みリビジョンを別途承認のうえ適用します。
2. 承認を受けた後、前のコマンドに `--apply-approved <事前確認SHA>` と `--receipt "$HOME/studio-issue244-before.json"` を付けて適用します。対象は `question-master.cjs`、`sheet-republish.cjs`、`studio-core.cjs` です。稼働ソース一致、予期しない設定差分なし、公開教材のSHAが同一であることを確認します。
3. Apps Scriptを更新する場合は既存の **Yoshi.Lab Editor** の `Code.gs` を差し替えます。変更は案内文のみで、旧版も両表記で操作できます。マニフェストやOAuthの変更は不要です。Pages側に追加の反映作業はありません。
4. 互換コードが稼働してから、下記の一括変換を実行します。

## 既存タブの一括変換

Cloud ShellのSheetsアクセスがあるアカウントで実行します。事前確認はSheetsを読み取るだけです。控えはG列の変更前後と位置、管理タブの比較用ハッシュを記録します。

```sh
studio_types_receipt="$(mktemp -d)/issue244.json"
node scripts/translate-question-master-types-244.cjs --receipt "$studio_types_receipt"
jq '.changes[]' "$studio_types_receipt"
```

全タブを調べ、正式な管理ヘッダーがあるタブだけを変換します。別用途のタブは件数のみ表示します。公開保留や不明な分類があれば停止します。

実行時はStudioの保存・公開とシート編集を止め、事前確認を同じ時間帯に行ってください。Sheets APIはバッチ全体に対する条件付き書き込みを提供しないため、編集停止と直前の再照合を組み合わせます。書き込みは控えのSHAが一致した場合のみ実行し、対象セルの旧値との完全一致で置換します。ほかの列は書き込まず、書き込み後も管理データを再照合します。

```sh
node scripts/translate-question-master-types-244.cjs \
  --receipt "$studio_types_receipt" --approve '<事前確認のapprove値>'
```

再確認で対象0件なら完了です。通信エラー後は同じ書き込みを繰り返す前に、新しい控えで読み取り専用確認を行ってください。移行直後で管理データに後続の変更がなければ、元の控えと同じSHAに `--rollback` を追加して対象セルを復元できます。日本語の管理行が残っている間は、本番APIを英語専用の旧版に戻す操作は避けてください。

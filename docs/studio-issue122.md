# Issue #122 の導入と確認

生成では各分類を0〜10問、合計1〜20問で指定できます。初期値とリセットは5分類各2問です。数量が合わない応答は保存せず、成功枠も消費しません。不足分の補完は残り時間に余裕がある場合に一度だけ実行します。Gemini設定と55秒の全体期限は従来どおりです。

自作問題はSTEP 2で分類を選んで追加し、共有下書きに保存します。生成済み問題と保存済みの自作問題は、共有下書きの詳細を開いて追加・編集・削除できます。編集した問題は再承認が必要です。最後の1問と公開済み問題の削除はこの段階では受け付けません。

例として英C Lesson 8 Part 2のクローズドQ&Aに、問題文「What did Mina borrow?」、解答「She borrowed a book.」、訳「ミナは何を借りましたか。」を登録できます。公開までは生徒画面に反映されません。

## 既存Google Sheetsとの関係

既存のバッチタブと列構成を使用します。A:Gはスキーマ・バッチID・問題ID・科目・Lesson・Part・分類、H:Jは問題・答え・訳、K:Tには承認や公開の状態、版、ハッシュなどが入ります。本文行のH列には入力英文を保持します。編集はStudioで行ってください。

Sheetsにはセル値を条件にした更新がないため、同じ正本行をブラウザーとSheetsから編集すると、既存の版番号だけでは競合による上書きを防げません。今後の直接編集には管理列を保護した編集用領域と、元の問題ID・版を検査して取り込む操作が必要です。公開済み問題の取り下げには、公開データと元の問題IDを結び付ける仕組みと、取り下げ専用の承認操作が必要です。

## Cloud Shellでの事前確認と適用

レビュー済みのPRをチェックアウトし、以下を実行します。このコマンドは稼働ソース・設定・公開JSONの照合のみを行います。

```sh
python3 scripts/studio-publication-runtime-preflight.py --issue-122
```

更新対象が `index.js`、`question-master.cjs`、`studio-core.cjs` の3ファイルであることを確認します。モデルが `gemini-3.6-flash`、トラフィックが100%、本文・問題マスターが構成済みであることと、公開JSONのSHAを確認します。ガードが停止した場合は、差分を調べてから再実行してください。

承認済みの作業時間帯に、マージされたソースを基準に再確認します。公開済みページがAPI更新より先に配信されないよう公開順を調整してください。旧APIは新しい件数指定に対応していません。旧ページは新APIで引き続き使用できます。適用直前の `preflightSha256` を入力します。ガードは構成を再取得し、照合後に復旧用の署名情報を保存してソースのみを更新します。

```sh
read -r -p '承認済み preflightSha256: ' studio_fingerprint
python3 scripts/studio-publication-runtime-preflight.py --issue-122 \
  --apply-approved "$studio_fingerprint" --receipt "$HOME/studio-issue122-before.json"
```

適用後は `sourceMatches: true`、`unexpectedSettingsDiff: []`、`publishedFileUnchanged: true` を確認します。生成枠のGETとStudio表示までを実データを変えずに確認できます。20問の速度や成功率は、別途承認を得た生成テストで確認してください。

## 復旧

新しい共有下書きがまだ保存されていない場合は、先に旧ページへの切り戻しを調整し、次の読み取り専用コマンドで復旧計画を確認します。

```sh
python3 scripts/studio-publication-runtime-preflight.py rollback --issue-122 \
  --receipt "$HOME/studio-issue122-before.json"
```

復旧の承認後に同じコマンドへ `--apply-approved` と復旧側の照合値を渡します。保存済みの少数分類バッチは、旧APIでの再編集に互換性の制約があります。新形式の保存後は、生成・共有編集を止めて影響を確認し、新実装を修正する方法も検討してください。切り戻しにSheetsや公開JSONの巻き戻しは含まれません。

# 論表の教材作成と練習

教員画面では科目を「論理表現」にし、Lesson・Partと文法項目を入力します。「参考問題から類題を生成」では4形式をそれぞれ0〜20問に設定できます。「既存問題の解答・解説を補完」では問題形式を一つ選び、1行に1問ずつ貼り付けます。AI応答で原文、順番、件数を照合し、一致しない場合や解答を特定できない場合は保存前に停止します。各問の番号、指示、語群を同じ行に含めてください。元の貼り付け内容は従来どおり本文行に保存します。

生成APIが新形式に対応している場合だけ、新しい論表用の設定が表示されます。承認と公開には従来のStudioまたは本人限定アドオンを使います。生徒は「AI教材トレーニング」で論理表現、Lesson・Part、形式を選びます。新形式の練習はXP対象外です。

## 問題マスターへの直接入力

既存のG〜J列、または従来の入力欄を準備したバッチでU〜X列を使用します。科目・Lesson・Partはバッチから引き継ぎます。管理列、ID、承認状態、公開状態は既存の操作に任せます。J列に日本語訳と解説を記入します。

| G 分類 | H 問題文 | I 正解・解答例 |
| --- | --- | --- |
| wordForm | Kaito is the boy ( ) in the front row. [sit] | sitting |
| cloze | The movie was ( ), but I was ( ) with the ending. | exciting / disappointed |
| reorder | This notebook (paper, is, recycled, made of). | This notebook is made of recycled paper. |
| composition | イタリア製のバッグは一般に高価です。 Bags ( ) are generally expensive. | made in Italy |
| composition | アオイは雨の中走り続けた。 | Aoi kept running in the rain. |

複数空欄はI列の各解答を半角空白つきの ` / ` で区切ります。許容する別解の組み合わせはI列内の改行で追加できます。並べ替えでは括弧内をカンマで区切り、`made of` のようにまとめて動かす語句は一つのまとまりにします。英作文で例と一致しない解答は、解答例と比較できるよう表示します。

## Cloud Shellでの反映前確認

レビュー後はPRを通常のマージコミットで取り込みます。ガードはレビュー対象コミットがmainの履歴に含まれること、稼働ソースが既知の版であること、最新mainの実行ファイルがレビュー対象と一致することを照合します。

```bash
git clone https://github.com/f9-fish/Yoshi.Lab.git
cd Yoshi.Lab
python3 scripts/studio-publication-runtime-preflight.py --issue-163
```

承認後のみ、同じコマンドに `--apply-approved <preflightSha256>` と `--receipt "$HOME/studio-issue163-before.json"` を追加します。出力で `sourceMatches: true`、空の `unexpectedSettingsDiff`、`publishedFileUnchanged: true` を確認します。

新形式のデータを保存・公開する前なら、同じツールに `rollback --issue-163 --receipt "$HOME/studio-issue163-before.json"` を指定して復旧の照合値を取得できます。復旧にも別途承認と照合値が必要です。新形式のデータを作成した後は、旧版で管理できるデータ形式か確認してから復旧を判断してください。

## Issue #152が未適用の場合

Issue #165対応版では、mainがレビュー済みの#163まで進んでいても、#152の固定コミットから対象ファイル2件だけを組み立てます。未確認の実行ファイルやEditor add-onの差分がある場合は停止します。

```bash
studio_work=$(mktemp -d)
git clone --quiet https://github.com/f9-fish/Yoshi.Lab.git "$studio_work/Yoshi.Lab"
cd "$studio_work/Yoshi.Lab"
python3 scripts/studio-publication-runtime-preflight.py --sheet-publish-options
```

- `runtimeSource: pre-sheet-publish-options` なら、承認後に次の#152適用を実行します。差分は `index.js` と `question-master.cjs` です。
- `runtimeSource: sheet-publish-options` なら、#163の読み取り専用確認へ進みます。
- 後続モジュールが見つかって停止した場合は、#163用コマンドで照合します。`runtimeSource: issue163` なら適用済みです。その他のソース不一致は調査するまで停止します。

```bash
read -r -p '#152の承認済みpreflightSha256: ' studio_approval_152
python3 scripts/studio-publication-runtime-preflight.py --sheet-publish-options \
  --apply-approved "$studio_approval_152" --receipt "$HOME/studio-issue152-before.json"
```

#152の適用結果が `sourceMatches: true`、`unexpectedSettingsDiff: []`、`publishedFileUnchanged: true` であることを確認してから、#163を確認します。

```bash
python3 scripts/studio-publication-runtime-preflight.py --issue-163
```

`runtimeSource: pre-issue163` の場合、#163について別途承認を得て適用します。

```bash
read -r -p '#163の承認済みpreflightSha256: ' studio_approval_163
python3 scripts/studio-publication-runtime-preflight.py --issue-163 \
  --apply-approved "$studio_approval_163" --receipt "$HOME/studio-issue163-before.json"
```

両段階を復旧する場合は#163、#152の逆順です。#152の復旧は `rollback --sheet-publish-options --receipt "$HOME/studio-issue152-before.json"` で事前確認し、新しい照合値で個別に承認します。

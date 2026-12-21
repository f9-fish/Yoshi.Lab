# 和訳3択と英作文の解答条件

論表の原文登録で和訳を貼り付けると、原文と正しい和訳に加えて誤訳2つを確認できます。公開済みのLesson 19の5問は登録済みの正答に対応する誤訳を用意したため、再公開は不要です。その他の旧下書きでは既存教材から異なる訳を補うため、意味が重複しないか公開前に確認してください。

英Cは問題数の「英作文」を1以上にします。既定値は0です。論表は通常生成・原文登録の英作文に対応しています。模範解答を変更すると、生徒が入力する部分だけを数え直します。短縮形とハイフン語は各1語、複数の空欄は「 / 」区切りです。許容解答と指定語句は1行1件です。活用形の判定は指定語句の確認に使い、採点は登録英文と照合します。文法事項の機械的な検査は代表的な構文に限られます。語義や別解の自然さは先生が確認してください。

問題マスターは既存の解答欄（I列）の改行後に「【解答条件】」とJSONを保存します。先生はスタジオの編集欄を使ってください。旧形式の行はそのまま使えます。XPの対象・付与条件、データベース、認証、モデル、Apps Scriptの変更はありません。

## 承認・マージ後に実行

デプロイガードがレビュー対象の履歴を照合するため、マージコミットを使用し、履歴を省略せず取得してください。Cloud Shellで以下を実行します。

```bash
studio_dir=$(mktemp -d) &&
git -c http.version=HTTP/1.1 clone -q --single-branch -b main https://github.com/f9-fish/Yoshi.Lab.git "$studio_dir/repo" &&
cd "$studio_dir/repo" &&
python3 scripts/studio-publication-runtime-preflight.py --material-seasons
```

稼働版が worksheet-sections の場合は [教材シーズン導入手順](material-seasons/README.md) を先に完了します。すでに material-seasons なら次へ進みます。未知の版や設定差分で停止した場合は適用を中止します。

```bash
python3 scripts/studio-publication-runtime-preflight.py --writing-conditions
```

対象5ファイル、環境変更なし、公開ファイルとシーズン設定、リビジョンを確認して承認後に実行します。適用中は教材編集と公開を停止してください。

```bash
read -r -p '承認済みの preflightSha256: ' approved &&
python3 scripts/studio-publication-runtime-preflight.py --writing-conditions --apply-approved "$approved" --receipt "$HOME/studio-writing-conditions-before.json" &&
python3 scripts/studio-publication-runtime-preflight.py --writing-conditions
```

sourceMatches、publishedFileUnchanged、writing-conditionsDeployed が true で環境差分がないことを確認します。先生画面を再読み込みして入力欄を確認します。

## 復旧

公開と編集を停止して次の確認を実行します。新形式のデータがすでに保存されている場合、旧APIは条件を解釈できません。データを巻き戻さず、互換版が復旧するまで編集と公開を再開しないでください。

```bash
python3 scripts/studio-publication-runtime-preflight.py rollback --writing-conditions --receipt "$HOME/studio-writing-conditions-before.json"
```

復旧の承認後、同じコマンドの末尾に `--apply-approved 復旧確認時のハッシュ` を加えます。Pagesを戻す必要がある場合は教材データを含めず、該当画面だけの差し戻しPRを作成します。

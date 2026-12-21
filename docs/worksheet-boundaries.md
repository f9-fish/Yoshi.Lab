# 論表の原文登録で大問と小問を分ける

「貼り付けた問題をそのまま登録」に、指示文・語群・小問を一緒に貼り付けてください。Lesson 18の例では①の4問と②の1問、合計5問です。②の語群が紙面の別の場所にある場合は、指示文の直後に「語群：watch / play / see」のように一緒に貼ると各小問で参照されます。抜けていた場合は警告を表示します。先生が元の語群と候補を照合してから承認してください。

## 認識と安全性

- 原文の行番号と空行を除いた行IDを分けて扱います。全角・半角の番号やタブは判定用に読み取り、問題の文字列をモデルから受け取りません。前後の空白、空行、同一行に並ぶ設問の境界は表示用に整理し、保存する教材本文には元の貼り付け内容を残します。
- 指示と小問番号が識別できる大問では、モデル呼び出し前に小問へ通しIDを付けます。共通指示と語群は大問ごとに1度だけ送り、後続の小問も同じ大問IDで参照します。保存する問題文では大問の最初の小問に付けます。
- 解答・訳・解説の記載を優先します。貼り付けた設問と別に和訳の誤答2つ、英作文の条件や別解を扱います。誤答の妥当性、文法、意味上の別解は公開前に確認してください。
- 未知の指示形式や番号なしの原文には従来の行ID方式も使用します。番号の欠落などで複数設問の誤結合が疑われる場合は保存を止めます。該当行と原因を画面で確認し、入力欄に残った原文から再試行できます。エラー時も従来のリクエスト回数制限が適用されます。

## 承認後の反映

[PR #267](https://github.com/f9-fish/Yoshi.Lab/pull/267) の実装を含んでいます。個別に取り込む場合は #267 を先にします。ガードが履歴を照合するので、レビューしたコミットを保持する通常のマージを使います。承認までマージやデプロイを実行しないでください。教材スタジオの編集と公開は作業中停止します。

### Cloud Shell での確認

mainへのマージ後にホームディレクトリから実行できます。

```bash
studio_dir=$(mktemp -d) &&
git -c http.version=HTTP/1.1 clone -q --single-branch -b main https://github.com/f9-fish/Yoshi.Lab.git "$studio_dir/repo" &&
cd "$studio_dir/repo" &&
node scripts/audit-material-seasons.cjs --dry-run &&
guard=scripts/studio-publication-runtime-preflight.py
```

最後に報告された稼働版 studioapi-00038-qup は worksheet-sections です。その場合、次の表の上から1段ずつ更新します。先行版をすでに適用している場合は、その次の段から始めます。未知の稼働版、想定外の差分、確認できない設定があれば止めてください。

| 直前の版 | stage に指定する値 | APIの変更対象 |
| --- | --- | --- |
| worksheet-sections | material-seasons | index.js、material-lessons.js |
| material-seasons | writing-conditions | index.js、ronpyo-format.js、studio-core.cjs、original-import.cjs、sheet-republish.cjs |
| writing-conditions | worksheet-boundaries | index.js、original-import.cjs、ronpyo-format.js |

各段で次の確認を実行します。確認だけでは反映されません。

```bash
read -r -p '今回の stage を入力 ' stage &&
case "$stage" in
  material-seasons|writing-conditions|worksheet-boundaries) python3 "$guard" "--$stage" ;;
  *) echo '表の stage を指定してください' ;;
esac
```

merged が true、runtimeSource が pre- に今回の stage を付けた値であり、対象ファイルは上表どおり、environmentChanges は空であることを確認します。適用済みなら再実行は不要です。**その段の確認結果を承認後に限り**以下を実行します。以前の照合値や退避ファイルは再利用しません。

```bash
receipt="$HOME/studio-$stage-before-$(date +%Y%m%d%H%M%S).json" &&
printf '退避先 %s\n' "$receipt" &&
read -r -p 'この段で承認した preflightSha256 を入力 ' approved &&
python3 "$guard" "--$stage" --apply-approved "$approved" --receipt "$receipt" &&
python3 "$guard" "--$stage"
```

sourceMatches と publishedFileUnchanged が true、unexpectedSettingsDiff と再確認時の sourceChanges が空、runtimeSource が今回の stage と一致することを確認します。次の段にも同じ確認手順を使います。最後に worksheet-boundariesDeployed が true になったら、先生画面を再読込します。実際の生成テストはリクエスト枠を使い、共有下書きが自動保存されるため、承認されたテスト先で行ってください。Apps Script、Firebase Rules、IAM、既存教材のデータ移行は不要です。

### 復旧

教材編集・公開を停止したまま、最後に適用した段の stage と退避先 receipt を使って逆順に1段ずつ復旧します。確認と復旧承認を分けます。

```bash
python3 "$guard" rollback "--$stage" --receipt "$receipt"
```

復旧差分を承認後に次を実行します。

```bash
read -r -p '復旧用 preflightSha256 を入力 ' approved &&
python3 "$guard" rollback "--$stage" --receipt "$receipt" --apply-approved "$approved"
```

稼働ソース、環境設定、公開ファイルの照合を確認します。Pages側の差し戻しが必要な場合は対象画面のみを別PRで扱います。条件付き教材や教材シーズン情報を理解できない旧APIで編集・公開しないでください。教材、XP、履歴を巻き戻す作業はありません。

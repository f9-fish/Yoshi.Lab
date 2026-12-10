# ペアワークのオープンクエスチョン短文化（Issue #235）

## 既存問題の差分確認

```sh
node scripts/review-pair-simple-235.cjs > /tmp/pair-qa-simple-235-review.json
```

既存ペア教材25問と、公開済み英C StudioオープンQ&A18問の比較が得られます。両教材JSON、Sheets、問題ID、既存の完全な模範解答、翻訳・解説はそのままです。語数は参考値です。年を答える問題では「In 1987.」のような短い句を残し、両方の事実を答える問題では必要な内容を優先しました。

承認後の別PRで、最新のmainからもう一度照合し、以下を実行して作成された `pair-qa-simple.json` を追加します。既存の同名ファイルは上書きしません。元の質問・解答が更新された場合、その行の古い案は照合で弾かれます。公開後も、案の欠損・不正・不一致時は従来の質問へ戻ります。

```sh
node scripts/review-pair-simple-235.cjs --write-reviewed > /tmp/pair-qa-simple-235-reviewed.json
git diff --no-index /dev/null pair-qa-simple.json
```

GitHub Pagesの反映後にペアワークを再読み込みし、新しい参加コードで部屋を作ります。開始済みの部屋は保存済みスナップショットを使います。出題者には「簡単 ver.」を先に表示します。従来の完全な英文は「難しい ver.」を開いて確認できます。回答者は従来どおりヒントで質問のみ、採点後に解答も表示されます。現在のSpark構成では、ペア用Cloud FunctionsやRTDB Rulesの更新は不要です。簡略版を取り下げる場合は、追加した `pair-qa-simple.json` のコミットを取り消します。

## 今後の英C生成への反映

Studioの英CオープンQ&A用プロンプトでは、質問5〜10語、短い解答3〜7語を目安とします。完全な模範英文も従来のフィールドに生成します。新たに生成・公開した質問の文面は同じ教材を参照する個人学習にも使われます。クローズドQ&A、論表、生成回数、モデル、採点、XP、Sheetsの形式には変更を加えていません。既存案に対するGemini呼び出しは0件です。新規生成での追加API呼び出しもありません。

デプロイガードはレビュー済みコミットの履歴を照合します。PRはコミットを保持する方式でマージします。マージ後のCloud Shellで最新mainを取得し、まず読み取り専用で確認します。

```sh
pair235_repo=$(mktemp -d) &&
git clone --quiet --branch main --single-branch https://github.com/f9-fish/Yoshi.Lab.git "$pair235_repo/Yoshi.Lab" &&
cd "$pair235_repo/Yoshi.Lab" &&
python3 scripts/studio-publication-runtime-preflight.py --issue-235
```

更新対象が `studio-core.cjs` だけであることを確認します。承認後に、事前確認のSHAを指定して適用します。

```sh
python3 scripts/studio-publication-runtime-preflight.py --issue-235 \
  --apply-approved '<事前確認のpreflightSha256>' \
  --receipt "$HOME/studio-issue235-before.json"
```

出力の `sourceMatches`、`unexpectedSettingsDiff`、`publishedFileUnchanged` を照合します。復旧時は同じレシートを指定して `rollback` の事前確認を行い、復旧用に発行されたSHAを `--apply-approved` に指定します。

# 既存の英CオープンQ&Aに簡単版を追加する

2026年12月8日に確認した公開リポジトリの対象は37問です。Studioの `studio-content.json` に12問（Lesson 8 Part 2・3）、旧本文Q&Aの `pair_text_qa.json` に25問（Lesson 7・8）あります。旧英作文の `writing_questions.json` にオープンQ&Aとして登録された問題は0問です。旧Functions内のQ&Aデータは旧本文Q&Aの一部を参照するスナップショットなので、新たに数えません。現在のペアワークはSparkを利用しています。

元の問題文、模範解答、解説、問題IDを維持し、短い解答だけを足します。元の解答が文の一部に見える問題IDは監査結果に出ます。難しい版として元の文面を使います。既存の学習記録とXPにはアクセスしません。

## 反映前の準備

- このPRを通常マージします。Studio APIには先に #214（PR #215）を適用してください。読み取り専用確認は `python3 scripts/studio-publication-runtime-preflight.py --issue-214` です。未適用の場合は [#214の導入手順](studio-issue214.md) を参照してください。この一括移行自体のためのCloud Runデプロイは不要です。
- 旧 `英C本文QA` の同期を運用中の場合は、承認後、既存のApps Scriptプロジェクト内の `pair-text-qa-sync.gs` をこの版に更新します。既存のScript Propertiesを使います。移行・公開が済むまで同期を実行しないでください。旧教材の編集は引き続き旧シートで行います。Studio由来の教材はStudioと問題マスターで確認し、公開済みの直接編集には既存の「シートの編集内容を反映」を使います。
- 2つのスプレッドシートに既にアクセスできる所有者のGoogleアカウントを使います。Cloud Shellの既存認証でSheets APIが403なら、管理ポリシーに従い `gcloud auth login --enable-gdrive-access` で同じアカウントへのアクセスを確認します。学校側が許可しない場合は停止します。IAMやシート共有の変更はこの手順に含めません。

## 1. 読み取り専用の照合とバックアップ

Cloud Shellで最新mainをチェックアウトしたリポジトリ内で実行します。

```bash
qa_work=$(mktemp -d)
node scripts/backfill-open-qa-214.cjs inspect --work "$qa_work"
```

GitHubとSheetsを読み、公開元の問題ID・原文・解答・解説・公開状態を照合します。対象シートのスナップショットと公開JSONを権限0700の作業フォルダに保存します。出力は件数と要確認のIDです。GeminiもSheets書き込みも行いません。今の本番シートへの照合はこのコマンドで初めて確かめられます。古い教材にシート側の原本が見つからない場合は、表示されたIDの正規の保存先を確認するまで停止してください。

## 2. 承認後に簡単版だけを生成して確認

```bash
read -rs -p 'Gemini APIキー: ' qa_key
printf '%s\n' "$qa_key" | node scripts/backfill-open-qa-214.cjs prepare --work "$qa_work" --gemini-key-stdin
unset qa_key
```

Gemini 3.6 Flashを使用し、1回8問で分割します。現時点の37問なら通常5リクエストです。タイムアウトは1回55秒、全体では作業フォルダあたり最大12リクエストです。Studioの生成枠や下書き保存は使いません。途中で失敗した場合は同じフォルダで再開します。シートまたは公開データに既存の簡単版があれば優先し、上書きしません。

```bash
less "$qa_work/review.json"
```

問題ごとに、簡単版が元の答えと同じ意味か、必要な情報が抜けていないかを確認します。機械検証は形式と件数を確認します。意味上の違いがあれば承認せず、作業フォルダ内の `progress.json` の該当短答だけを修正して `prepare` を再実行し、新しい照合値を取得します。バックアップや候補JSONを直接書き換えないでください。

## 3. 承認後にシートを更新し、教材PRで公開

対象の2シートとStudioの編集・公開を一時停止してから実行します。Sheetsにはセルの条件付き更新がないため、照合と書き込みの間の同時編集を完全には検出できません。

```bash
read -r -p '承認済み approvalSha256: ' qa_approval
node scripts/backfill-open-qa-214.cjs apply --work "$qa_work" --approve "$qa_approval" --editors-paused
```

`sheetsVerified: true` を確認します。この操作はシートの解答セルを更新して読み戻します。GitHubへの書き込みは行いません。片方だけ反映された場合は、編集・同期を停止したまま、同じコマンドで再開すると一致済みのセルを飛ばします。

次に最新mainを起点とする専用ブランチを作り、候補ファイルを追加します。公開用PRでは変更ファイルと内容を再確認してからマージしてください。

```bash
git fetch origin main &&
git switch -c content/open-qa-214-backfill origin/main &&
cp -R "$qa_work/candidate/." . &&
git diff --stat
```

同じ教材ファイルが監査後に変更された場合は、候補をマージせず競合を解消してください。公開候補に含まれる旧Functionsのスナップショットは任意バックエンド用です。現行Sparkを利用する場合、そのFunctionsを再デプロイする必要はありません。PR反映と生徒画面の確認後に編集・同期を再開します。

途中で公開を中止する場合は、バックアップにある対象セルの原文と、承認済みプランの更新後の値を照合し、一致するセルだけを元に戻します。既に公開済みならGitの公開コミットをレビューのうえ戻します。後続の編集を一括上書きしないでください。

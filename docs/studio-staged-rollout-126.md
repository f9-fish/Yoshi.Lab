# Studioの段階デプロイ

Issue #122（Phase 1、PR #123）を先に適用し、確認後にIssue #124（Phase 2、PR #125）を適用します。Cloud Functionsのソースだけを更新します。最新mainの実行ソースはレビュー済みPhase 2と一致する必要があります。適用するソースは各PRの固定マージコミットから取得します。

## Cloud Shell

PRのレビュー済みブランチを取得します。マージ後は `main` から同じツールを利用できます。履歴の検証に必要なため浅いクローンは使いません。

```sh
studio_work=$(mktemp -d)
git clone --quiet --branch fix/studio-staged-rollout-126 https://github.com/f9-fish/Yoshi.Lab.git "$studio_work/Yoshi.Lab"
cd "$studio_work/Yoshi.Lab"
```

まず読み取り専用で確認します。現在の想定は `studioapi-00012-vav`、`runtimeSource: pre-issue122`、`issue122Deployed: false`、更新対象が `index.js`、`question-master.cjs`、`studio-core.cjs` の3ファイルです。モデル、期限、トラフィック、本文・問題マスター、公開JSONのSHAを確認します。

```sh
python3 scripts/studio-publication-runtime-preflight.py --issue-122
```

Phase 1の適用承認後、直前の読み取り専用チェックで得た `preflightSha256` を貼り付けます。

```sh
read -r -p 'Phase 1の承認済み preflightSha256: ' studio_fp
python3 scripts/studio-publication-runtime-preflight.py --issue-122 \
  --apply-approved "$studio_fp" --receipt "$HOME/studio-issue122-before.json"
```

`sourceMatches: true`、`unexpectedSettingsDiff: []`、`publishedFileUnchanged: true` を確認します。次にPhase 2を読み取り専用で確認します。Phase 1の実行ソースが稼働していると `runtimeSource: pre-issue124` になり、対象は `index.js` と `question-master.cjs` だけです。

```sh
python3 scripts/studio-publication-runtime-preflight.py --issue-124
```

Phase 2の適用承認後、Phase 2の照合値を貼り付けます。

```sh
read -r -p 'Phase 2の承認済み preflightSha256: ' studio_fp
python3 scripts/studio-publication-runtime-preflight.py --issue-124 \
  --apply-approved "$studio_fp" --receipt "$HOME/studio-issue124-before.json"
python3 scripts/studio-publication-runtime-preflight.py --issue-124
```

適用時の3つの事後照合と、最終チェックの `issue124Deployed: true`、`sourceChanges: []` を確認します。エラーが出た場合は後続段階に進む前に稼働リビジョンと結果を確認してください。既存レシートは上書きしません。

## Pagesと利用開始

Pagesには先にPhase 2の画面が配信されている可能性があります。Phase 1適用前は教員に新しい件数指定・共有下書き操作を案内しないでください。Phase 1の適用からPhase 2の確認までは、Sheets編集・取込・取り下げボタンを使わないよう案内してください。配信済みのPagesはこのツールで変更されません。

Phase 2を使い始める前に、別のテスト用シートで通常の教員編集者が編集タブのA:Eを変更でき、原本と管理列を変更できないこと、API書込み用サービスアカウントが保護後も原本を更新できることを確認します。稼働APIが本番シートを参照している場合は、テスト目的で「シート編集タブを準備」を押さないでください。この操作は保護とタブを作成します。[教員向け手順](studio-issue124.md)

## 切り戻し

Phase 2からPhase 1へ戻すときは、Phase 2のレシートを使います。さらに戻す必要がある場合は、Phase 1が稼働していることを確認してからPhase 1のレシートを使います。

```sh
python3 scripts/studio-publication-runtime-preflight.py rollback --issue-124 --receipt "$HOME/studio-issue124-before.json"
python3 scripts/studio-publication-runtime-preflight.py rollback --issue-122 --receipt "$HOME/studio-issue122-before.json"
```

各行は対応する段階の読み取り専用確認です。実際に戻す場合は、個別承認後に該当の行へ `--apply-approved` とその切り戻しの照合値を追加します。保留中の取り下げは切り戻し前に解決してください。シートや公開JSONは戻りません。Phase 1で保存した少数分類バッチは旧APIで編集できない場合があります。

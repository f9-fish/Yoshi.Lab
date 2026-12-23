# Yoshi.Lab 作業別ガイド

全体を毎回読む必要はない。作業に該当する見出しとリンク先だけ参照する。2026-12-23 mainで確認した構成を基準に記載（#274/#275 マージ済み）。実行時・本番の版は別途確認し、過去のPRは設計経緯として扱う。

## 1. デザインとUI（画面改修時）

目的は「高校生が開きたくなる学習アプリ」。教材の操作性を最優先し、山岳の世界観・落ち着いた高級感・適度なゲーム性で統一する。新しいデザイン案は画像や画面差分を示し、承認された範囲だけを実装する。

- HOME：山の背景、Daily Challengeと科目カードへの導線、統一されたタイトル位置と余白、写真と文字のコントラスト。PR #269のスモーキー・ジュエルは過去の承認済み配色（英Cブルーティール、論表ダークアメジスト、英作文ダスティローズ、英検アンティークゴールド、単語帳エメラルド）。一言英会話も既存導線を維持。最新のHOME B案（#275）の配置・素材・色を基準にする。
- Practice：PR #258のBATTLE HUDではブランド、範囲、問題番号、進捗、COMBO、戦績を整理。最新のPractice A案（#275）では山の背景、控えめな金色の進捗、読みやすい入力・選択肢、正誤の表示を共通化。COMBO・予定XPは表示専用で確定XPとは区別する。問題種類や役割に応じた画面を維持。不要なラベル・装飾・発光を増やさない。
- 単語帳：夜の山岳クエストマップ・Stage→範囲→形式の導線。画像の上に生の操作要素を重ね、ID・出題・保存は既存データを利用。詳しくは [WORD QUEST](wordbook-quest-map.md)。
- スタジオは教員の作業時間削減を最優先。投入→確認・編集→公開の導線、情報密度、入力欄と文字の視認性、結果・失敗の明確な表示。承認・公開の安全ガードをデザインだけで省かない。
- UIを変える前に現在の画面を撮影し、関連CSS・HTML・JSの読み込み順と適用範囲を確認する。対象画面の実際の前後比較を390px・1366pxで行い、必要に応じ320px・768px・1024px・横向きも検証する。長い日本語/英文、折返し、重なり、固定要素、タップ、キーボード、フォーカス、動きを減らす設定、正誤・結果・途中終了まで確認。ペアは両役割・再接続も確認する。実機や本番を検証していない場合は明示する。
- デザインのみの依頼では既存の判定・記録・XP・タイマーを変更しない（個人/新規ペアの制限時間撤廃済み、学習時間記録は維持）。素材やCSSの全体変更・削除・未承認の画面変更は禁止。
- 参考履歴：[BATTLE HUD #258](https://github.com/f9-fish/Yoshi.Lab/pull/258)、[HOME配色 #269](https://github.com/f9-fish/Yoshi.Lab/pull/269)。最新の承認済み [#275](https://github.com/f9-fish/Yoshi.Lab/pull/275) はHOME〜リザルト全面刷新（mainへマージ済み）。`summit.css`、`library.css`、`study-selection.css`、`immersive.css`、`campus.css`、`summit-laurel.svg` と従来のCSSの作用範囲・読み込み順を確認する。着手時に最新のmainと関連PRを確認し、未マージ案を本番仕様とみなさない。

## 2. ファイル入口（必要な範囲だけ検索）

フロントはビルド不要の静的HTML/CSS/JS、教材JSONをGitHub Pagesから配信する。ルートのpackage.jsonはないが、サーバーとRulesテストには個別のpackage.jsonがある。HTML内にも処理が多い。

| 対象 | 主な入口 | 関連文書・補足 |
|---|---|---|
| HOME・通常学習 | `index.html`, `home-neon.css`, `home-card-consistency.css`, `home-daily.js`, `home-updates.*`, `learning-selection.css`, `library.css`, `study-selection.css`, `campus.css`, `practice-parts.js` | `tests/home-*-browser.py`、`tests/practice-parts-255*` |
| 学習中・結果・退出 | `battle-hud.css/js`, `immersive.css`, `summit.css`, `practice-exit.css/js`, `practice-next.css`, `training-theme.css`, `answer-variants.js` | [別解](answer-variants.md)・PR #258 |
| 英C・論表の教材 | `lessons.json`, `vocabulary.json`, `ronpyo_text.json`, `ronpyo_vocab.json`, `readings.json`（カタカナ辞書） | 大きなJSONは必要な項目だけ取得 |
| 本文並べ替え・論表・英作文 | `text-reorder.js`, `ronpyo-practice.js`, `writing.html/js`, `writing-training.js`, `writing_questions.json` | [英作文](writing-training.md)、[解答条件](writing-conditions.md)、[大問/小問](worksheet-boundaries.md) |
| シーズン・Lesson/Part選択 | `material-seasons.json`, `lesson-seasons.js/css`, `studio-functions/material-lessons.js`, `studio-content.json` | [教材シーズン](material-seasons/README.md)。ランキングのシーズンとは独立 |
| Daily・XP・認証・ランキング | `account.js`, `daily.html`, `weekly-daily.js`, `learning-xp.js`, `practice-xp.js`, `mypage.html`, `ranking.html`, `teacher.html`, `yoshi-ranks-v14.js`, `yoshi-rank-icons-v19.js`, `season-achievements-ui.js` | **[XP互換性ルール](xp-invariants.md)** 必読。Firebase Auth/RTDB、プロフィール、教員判定、集計、履歴、ランク・最終実績を保持 |
| ペア | `pair.html`, `pair-arena.css`, `pair-menu.css`, `pair-qa-config.js`, `pair-qa-spark.js`, `pair-qa-functions/`, `pair_text_qa*.json`, `pair-studio-qa.js`, `pair-qa-reading.js`, `pair-reading-tf.js` | [Spark Q&A](pair-text-qa-spark.md)、[有効化](pair-qa-activation.md)。mainの設定はSpark（RTDB、匿名認証）；進行中ルームの版・同期・役割を維持 |
| 英検・単語帳 | `eiken.html/js/css`, `eiken-training.js`, `eiken_pre2.json`, `eiken_2.json`, `wordbook.html/js/css`, `wordbook-data.js`, `wordbook-map.js`, `wordbook.json` | [英検](eiken-training.md)、[単語帳](wordbook-training.md)、[V3・現行XP](practice-xp-v3.md) |
| 一言英会話 | `quick-english.html`, `quick-english/engine.js`, `player.js`, `style.css`, `phrases.json`（後4つはquick-english/内）、`quick-home.css` | [一言英会話](quick-english.md)。IDを保持、読み上げ・設定・お気に入りの現行保存を維持 |
| お気に入り | `favorites.html`, `favorites-core.js`, `favorites-catalog.js`, `favorites-ui.js`, `favorites-page.js` | [お気に入り](question-favorites.md) |
| AI教材スタジオ | `teacher-studio.html/css`, `studio-config.js`, `studio-functions/index.js`, `studio-core.cjs`, `question-master.cjs`, `sheet-republish.cjs`, `original-import.cjs`, `ronpyo-format.js`（後5つはstudio-functions/内） | 下記「教材・スタジオ・公開」 |
| PWA/メンテ | `manifest.webmanifest`, `sw.js`（オフラインキャッシュなし）、`maintenance-gate.js`（表示制御でありアクセス権限ではない） | 読み込み順・版クエリを確認 |

## 3. 教材・スタジオ・公開（該当時のみ）

- GitHub Pagesは公開画面・JSON。Firebase Authentication/RTDBはGoogleログイン、プロフィール、学習記録、教員権限、ペア同期等。Sheets/Apps Scriptは教材の管理・同期。Cloud Functions第2世代の `studioApi`（Cloud Run URLを `studio-config.js` が参照）で教員認証、Gemini生成、共有下書き、問題/教科書マスター、公開を扱う。GitHubのmainだけから稼働ソースや設定を断定しない。
- `apps-script/` に同期・アドオンの実装があり、Rules案・統合例も存在する。ただし実際のSheets構成、Apps Script稼働版、本番Rulesは未確認。生成・公開の認証/枠・保護列・版トークン・公開SHA・問題IDを維持する。既存教材の手動更新と競合しないように最新mainとの差分を確認。
- 関連資料（目的別）：[Studio統合](ai-studio-main-integration.md)、[教材公開](material-seasons/README.md)、[公開再編集・欠落監査](studio-issue251.md)、[手動公開](studio-sheet-manual-publication.md)、[公開前照合](studio-publication-runtime-preflight.md)、[生成枠](studio-generation-quota.md)、[Gemini 3.6復旧](studio-gemini36-rollout.md)、[論表原文](worksheet-boundaries.md)。古いロールアウト手順やモデル値は当時の記録であり、現行の稼働版と照合してから利用する。
- 一言英会話の問題マスター直接公開は [PR #274](https://github.com/f9-fish/Yoshi.Lab/pull/274) がmainへマージ済み。`studio-functions/quick-english-publish.cjs` と [一言英会話の直接公開](quick-english.md) を参照。既存ID、専用JSON、認証・公開枠を維持し、本番Cloud Run更新の実施状況は別途確認する。意訳に機械的な直訳の補足を付ける等、求められていない表示変更をしない。

## 4. テストと作業の完了

- ルート Node.js 24：`node --test --test-isolation=none tests/*.test.cjs`。関連するNodeファイルを最初に指定して切り分ける。件数は変動するため固定しない。詳細は [tests/README.md](../tests/README.md)。
- Studio：`node --test studio-functions/tests/*.test.cjs`。CIのNode 22とPython検証、個別の `.github/workflows/studio-check.yml` を確認。生成APIを呼ぶ実試験・デプロイではなくモックと読み取り専用照合を先行する。
- ブラウザー：対象の `tests/*-browser.py`（例：HOME `home-training-cards-browser.py`、学習中 `battle-hud-browser.py`、ペア `pair-qa-spark-browser.py`）をPython Playwright/Chromium環境で実行。外部通信遮断・ローカル代替。開発中はローカルHTTPで確認できるが、本番への通信を必ず遮断する。
- Rulesは対象文書・CI（`.github/workflows/favorites-check.yml`、`season-achievements-check.yml`）を参照し、隔離したEmulatorを利用。パッケージインストールは必要な箇所だけ。
- PR #275 の報告では変更前後とも574件中7件の既存Q&A関連失敗が記録されていた（実行当時の結果）。今のmainで同じ結果とは限らない。失敗があれば同一条件の基準版と比較し、今回の範囲外のデータや実装で無理に修正しない。
- 本番反映が必要なら、承認済みバージョンの照合・変更対象・ロールバック手順だけを案内する。古いPRの手順をそのまま実行しない。マージ、本番デプロイ、データ書き込みは明示承認を待つ。

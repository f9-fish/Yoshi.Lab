# 教材公開と導入シーズン

## 授業での使い方

1. StudioではLesson番号とPartを従来通り入力し、教材を準備する。
2. 公開確認画面の「単元名（Lesson共通・任意）」に正式名がある場合だけ入力する。既存の単元名は自動表示される。変更する場合もLessonやPartは書き換えない。空欄は既存名を維持する。
3. 公開する。初回の所属シーズンは自動保存される。手動直接公開も同じ所属判定を使う。名称変更は通常の公開に合わせて行う。

公開済みデータはGitHubの `studio-content.json`。各グループの `subject` と `id` は科目とLesson、`name` は既存のPartのキー。表示名は `unitTitle`、初回公開シーズンは `materialSeason` に保存する。既存のLessonに別のPartを追加しても、当初のシーズンを引き継ぐ。全問取り下げ時は、再公開用に設問なし・公開日時なしの `materialOnly` を残す。設問としては取得しない。

シーズンとタイトルの照合に限り、同じ科目の「17」「Lesson 17」「17 分詞(1)」を対応付ける。Extraは通常Lessonと分ける。単元名のない旧教材では従来のID内の表記を使う。数字のPartや本文からタイトルを推定しない。履歴、XP、問題IDのキーを新しい表示名に変更しない。

## 調査と移行

従来の固定リストが論表17で終わり、表示名の取得元もLessonの文字列に限られていた。公開ファイルの確認時のGit blobは `b61704e128c29fd3d2118dab1ac76e61f8c2a9a0`。Studioの7グループ・168問は問題、順序、公開日時、Lesson・Part・問題IDを含む既存フィールドがすべて同一。PRには所属7件、正式名2件の追加だけを含めた。

| 公開データ | 確認結果 |
| --- | --- |
| 論表17・18問 | Partは「1」。公開データと公開履歴に単元名がなく、教員確認済みの「分詞(1)」を採用 |
| 論表19・17問 | Partのキーに「分詞(3)」が保存済み。同じ値を表示専用に転記 |
| 英C 8・5グループ | 独立した正式名は未登録。表示を補作しない。Dailyは数値Part 2以降。1とPUSを除外 |
| 旧教材7ファイル | 英C 7・8、論表12〜16・Extra 1の所属を照合。分類不明なし。既存の科目別表記を維持 |

リポジトリ直下でのオフライン確認。出力先を指定した場合のみ新規ファイルを作り、既存ファイルは上書きしない。

```bash
node scripts/audit-material-seasons.cjs --dry-run
candidate_dir=$(mktemp -d) &&
node scripts/audit-material-seasons.cjs --output "$candidate_dir/studio-content.json" &&
diff -u studio-content.json "$candidate_dir/studio-content.json"
```

PR適用後の想定は changes、unclassified、conflicts がいずれも空。missingTitles は正式名のない公開グループ。すでに公開済みで時期不明のLessonは未分類のまま、Daily対象外とする。移行を再作成する場合は、最新mainの公開ファイルを入力にして変更候補を作り、メタデータだけの差分を確認する。古い公開ファイルで新しい公開分を上書きしない。

## 生徒画面

| 幅 | 個人学習の変更前 | 個人学習の変更後 | ペアワークの変更後 |
| --- | --- | --- | --- |
| 390px | ![スマホの変更前](before-390.png) | ![スマホの変更後](after-390.png) | ![ペアのスマホ](pair-390.png) |
| 1366px | ![PCの変更前](before-1366.png) | ![PCの変更後](after-1366.png) | ![ペアのPC](pair-1366.png) |

各モードに対応する公開問題だけが表示される。論表のテキスト問題復習では全形式を利用できる。ペアとDailyには既存の穴埋めとして扱える問題を渡す。英Cの個人本文練習は教科書に該当Partがある場合に既存のセットを優先する。

Dailyは現シーズンの有効な単語6語と本文4問が必要。確認時点の論表は穴埋め候補13問、単語0語のため開始不可。通常の論表生成は単語を生成しない。現シーズンの対応する単語教材がそろうまでは挑戦枠を消費しない。設定取得失敗時もDailyは停止し、通常練習の教材は引き続き選択可能。

## 承認後の導入

通常のマージコミットでレビュー済みソースの履歴を保持する。マージからAPI確認までStudioの新規公開を控える。Pages反映後にキャッシュを更新する。Cloud Functions第2世代の studioApi のソース更新が必要。Firebase DB、Rules、認証、IAM、Secret、Apps Script、モデル、タイムアウトの変更と別途のデータ投入は不要。

Cloud Shellのホームから読み取り専用で確認する。

```bash
studio_dir=$(mktemp -d) &&
git -c http.version=HTTP/1.1 clone -q --single-branch -b main https://github.com/f9-fish/Yoshi.Lab.git "$studio_dir/repo" &&
cd "$studio_dir/repo" &&
node scripts/audit-material-seasons.cjs --dry-run &&
python3 scripts/studio-publication-runtime-preflight.py --material-seasons
```

マージ済み、runtimeSource が pre-material-seasons、対象が index.js と material-lessons.js、環境変更なしを確認する。想定する直前の版は worksheet-sections。稼働版が違う場合は停止する。照合値は公開ファイルと教材シーズン設定にも依存する。

以下は承認後のみ、同じCloud Shellで実行する。

```bash
read -r -p '承認済みの preflightSha256 を入力 ' approved &&
python3 scripts/studio-publication-runtime-preflight.py --material-seasons --apply-approved "$approved" --receipt "$HOME/studio-material-seasons-before.json" &&
python3 scripts/studio-publication-runtime-preflight.py --material-seasons
```

sourceMatches と publishedFileUnchanged が true、unexpectedSettingsDiff と sourceChanges が空であることを確認する。既存教材でLesson選択とDailyの対象を確認してから公開を再開する。

## 教材シーズンの切り替え

公開作業のない時間に `material-seasons.json` の `current` のみを次の番号に変更し、差分をレビューして反映する。例として2から3に変更すると、以後に初公開するLessonは3に所属する。旧教材の `legacy`、各グループの所属、ランキングの設定は変更しない。Pages反映後に再読み込みしてDailyのラベルと出題対象を確認する。シーズン切り替え時にAPI再デプロイは不要。

## ロールバック

公開を止め、マージ済みのガードが残っている間に同じ退避ファイルで復元差分を確認する。

```bash
python3 scripts/studio-publication-runtime-preflight.py rollback --material-seasons --receipt "$HOME/studio-material-seasons-before.json"
```

復元専用の照合値を承認後に入力する。

```bash
read -r -p '承認済みの復元用 preflightSha256 を入力 ' approved &&
python3 scripts/studio-publication-runtime-preflight.py rollback --material-seasons --receipt "$HOME/studio-material-seasons-before.json" --apply-approved "$approved"
```

復元先の稼働ソースと設定、公開ファイル不変を確認する。画面も戻す場合は別のPRで表示部分だけを戻し、公開データ・シーズン設定・履歴は保持する。旧APIでは所属を新規保存できないため、修正版が稼働するまで新規Lessonを公開しない。

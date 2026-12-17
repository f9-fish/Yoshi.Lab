# 論表の原文登録（PR #261）

## 使い方

1. AI教材スタジオで「論表」、Lesson、Partを指定し、作成方法から「貼り付けた問題をそのまま登録」を選びます。
2. 教材を貼り付けて「原文のまま登録候補を作る」を押します。氏名などの個人情報は入れないでください。
3. STEP 2 で件数・並び・解答・訳と確認メッセージを原文と照合します。必要なら編集し、採用する問題を選びます。共有下書きは要確認の状態で保存されます。
4. STEP 3 で承認後に差分を確認し、公開します。既存問題との重複チェック、追加・上書きの選択は従来どおりです。

入力例

```text
大問1　次の問いに答えなさい。
(1) 私は昨日公園へ行った。
解答：I went to the park yesterday.
(2) My friend
is ____ ____ me.
訳：私の友達は私より背が高い。
【2】並べ替えなさい。
① 私は犬が好きだ。
[dogs / I / like].
② He (go) to school.
③ 君はどう思う？
```

- 小問ごとに番号を付けるか、番号なしなら空行で区切ると判別が安定します。設問内の改行はそのままで構いません。大問の指示はその直後の最初の設問に含めます。
- 既存の解答や訳は、各問の直後に「解答：」「訳：」を付けてください。複数空欄の解答は空欄の順に「 / 」で区切ります。並べ替えの解答は固定部分と句読点を含む完成英文です。末尾に全問分まとめた解答表には対応していません。
- Geminiに行の対応・形式・不足分・注意点を問い合わせ、問題文は原文から復元します。行頭・行末の余白、空行や改行コードは入力の解析時に整理します。全行を順に一度ずつ使わない応答、番号や解答の対応が不正な応答、重複、未対応の形式は保存前に停止します。番号のない文の区切りや補完内容の正確性は必ず教員が確認してください。
- 1回2万文字、合計100問、問題・解答・訳は各3,000文字以内です。出力長や時間の上限で完了できない場合は大問単位で分けてください。成功枠・リクエスト枠、再試行と期限は従来どおりです。
- 新規取り込みだけに `sourceOrder` を付け、シートでは新規ID末尾の `:original:番号` から復元します。本文の原本行と既存のID・列はそのままです。形式別の保存後も同一取り込み内の採用問題を元の順に並べます。未採用の問題、既存の重複除外、既存のPart順は維持します。生徒の「ランダム」は復元した一覧のコピーをシャッフルします。

## 管理者向け導入手順

Cloud Run の Studio API と GitHub Pages の両方が対象です。PRはレビュー後、履歴に実装コミットを残す通常のマージを使用してください。論表の作成方法で原文登録を選んでも、教員認証後の `generate/quota` で `ronpyoFormat=3` と `ronpyoOriginal=true` の両方を確認するまで登録候補の作成は停止します。Apps Script、IAM、Secret、DB の更新はありません。

「未対応」の場合は、Pagesだけ更新しても原文を登録できません。下記の手順で稼働版を照合してください。「確認できませんでした」の場合は接続とログインを確認し、「利用状況を再確認」を押します。再確認は本文やLesson・Partを保持し、生成・保存を行いません。入力中の画面を再読み込みすると未保存の内容が消えるため、別タブで作業してください。

Cloud Shell のホームから実行できる読み取り専用の確認です。固定コミットの照合に全履歴が必要です。#227以降のどこまで導入済みかを確認します。実行ソースの版が異なる場合だけ直前の段階を照合し、それ以外のエラーはその場で停止します。

```bash
studio_dir=$(mktemp -d) &&
git -c http.version=HTTP/1.1 clone -q --single-branch --branch main https://github.com/f9-fish/Yoshi.Lab.git "$studio_dir/repo" &&
cd "$studio_dir/repo" &&
for stage in ronpyo-original issue-251 issue-244 issue-235; do
  if result=$(python3 scripts/studio-publication-runtime-preflight.py "--$stage"); then
    echo "$result"; break
  fi
  if [[ "$result" != '稼働ソースが既知の版と一致しません。変更を停止します' || "$stage" == issue-235 ]]; then
    echo "$result"; break
  fi
done
```

`runtimeSource` が `pre-issue235`、`pre-issue244`、`pre-issue251` の場合、該当のリリースから #235 → #244 → #251 → 原文登録の順に承認・導入します。下の原文登録用コマンドは `pre-ronpyo-original` まで進んだ場合だけ使用してください。

原文登録直前の想定は `runtimeSource=pre-ronpyo-original`（Issue #251 適用済み）、`merged=true`、`environmentChanges=[]`、Gemini 3.6 Flash、90秒、トラフィック100％です。差分は index.js、studio-core.cjs、question-master.cjs、sheet-republish.cjs、ronpyo-format.js、original-import.cjs の6ファイルです。既に適用済みで差分なしなら再適用は不要です。稼働版が古い場合や差分不明の場合は停止し、先に不足しているリリースの事前確認を行ってください。承認値を別リリースへ流用しないでください。

**本番反映の承認後のみ**、同じタブで事前確認の preflightSha256 を入力します。既存の復旧記録を上書きしません。

```bash
read -r -p '承認済みのpreflightSha256を入力 ' studio_sha &&
python3 scripts/studio-publication-runtime-preflight.py --ronpyo-original --apply-approved "$studio_sha" --receipt "$HOME/studio-ronpyo-original-before.json" &&
python3 scripts/studio-publication-runtime-preflight.py --ronpyo-original
```

`sourceMatches=true`、`unexpectedSettingsDiff=[]`、`publishedFileUnchanged=true`、再確認で `ronpyo-originalDeployed=true`・`sourceChanges=[]` を確認します。公開前に、承認された検証用Lessonで上の5問を使い、両モードの出題順・採点も確認してください。生成成功時は通常の枠を使い、共有保存有効時は問題マスターに要確認の行が作られます。

### 復旧

原文登録の受付と公開を止めます。下記は復旧の事前確認のみです。

```bash
python3 scripts/studio-publication-runtime-preflight.py rollback --ronpyo-original --receipt "$HOME/studio-ronpyo-original-before.json"
```

復旧の承認後のみ同じコマンド末尾に `--apply-approved 復旧用のpreflightSha256` を加えます。APIの復旧はシートと公開済み教材を巻き戻しません。旧APIは新しい空欄・語群表記を解釈できない可能性があります。取り込み済みの原文問題があるときは旧APIで編集・再公開せず、対応版の再反映まで該当バッチを保留してください。生徒画面の対応コードは残してください。

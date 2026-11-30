# 分類別の生成数を0〜20問に拡張

Studioの初期値・リセットは5分類とも2問です。各分類を0〜20問の整数で入力でき、合計欄は表示だけです。全分類が0問の場合は生成を開始できません。5分類で最大100問です。

20問以下は従来どおり1回のGeminiリクエストを起点にします。21問以上は件数が1問以上の分類をそれぞれ1リクエストとして並行生成します。追加試行は全分類を合わせて最大2回で、HTTP 429・503と残り時間の既存条件に従います。モデル、LOW、55秒の共有期限、Cloud Runの90秒、教員の枠設定を維持します。全分類が指定数と一致してから成功を確定し、まとめて共有下書きに保存します。保存・承認・公開・Sheets編集には既存の手動編集用上限を使用します（バッチ100問、分類25問）。公開は承認・採用済みの対象を既存教材に追加します。

## 導入と確認

1. APIの変更対象は `studio-functions/index.js` と `studio-functions/studio-core.cjs` です。Pagesの変更対象は `teacher-studio.html` と `index.html` です。下記の事前確認ツールが、稼働中のPhase 2とマージ済みPR #129の実行ファイルを照合し、2ファイルだけの更新を準備します。
2. Pages先行の場合はAPI反映を確認するまで新しい件数を運用に使わないよう案内してください。旧ページからの通常の10問指定は新APIでも使えます。
3. 実測には架空の英文と許可済みのテスト環境を使います。10問、各分類20問の単独生成、均等な21問以上、最後に5分類各20問を実行し、ステータス、分類ごとの実数、経過時間、試行回数、入出力トークンを比較します。問題の重複と教材としての質は教員が確認してください。未検証の最大件数を本番で繰り返し試すと、GeminiのAPI利用枠と費用を消費します。
4. 100問で期限切れや出力不足が再現した場合は、55秒・90秒の範囲で件数を減らして再測定します。上限の緩和は成功率と費用の実測に基づく別判断です。並行生成は最大5回分の本文入力を使うため、従来の単一リクエストよりトークンと瞬間リクエスト数が増えます。
5. 切り戻し時は大件数の案内を停止し、同じ事前照合で保存した元ソースを使います。Sheetsに保存したバッチと公開済みの教材は切り戻しの対象外です。


### Cloud Shellでの読み取り専用チェック

```sh
studio_work=$(mktemp -d) &&
git clone -q --branch ops/studio-rollout-128 https://github.com/f9-fish/Yoshi.Lab.git "$studio_work/repo" &&
cd "$studio_work/repo" &&
python3 scripts/studio-publication-runtime-preflight.py --issue-128
```

稼働ソースが `pre-issue128`、対象が `index.js` と `studio-core.cjs` であることを確認します。すでに `issue128Deployed: true` なら再適用は不要です。設定やソースが想定外の場合は、ツールの停止理由を調べます。

### 承認後の適用と復旧

承認後、同じディレクトリで事前確認の照合値を使います。

```sh
read -r -p '承認済みpreflightSha256: ' studio_fp &&
python3 scripts/studio-publication-runtime-preflight.py --issue-128   --apply-approved "$studio_fp" --receipt "$HOME/studio-issue128-before.json"
```

`sourceMatches: true`、`unexpectedSettingsDiff: []`、`publishedFileUnchanged: true` を確認します。教員画面での実生成は別途承認後、まず架空本文で1問、10問、単語15問を含む30問の順に比較します。

切り戻しの事前確認は次の読み取り専用コマンドで行います。承認後、この段階の照合値を `--apply-approved` に渡してPhase 2へ戻します。

```sh
python3 scripts/studio-publication-runtime-preflight.py rollback --issue-128   --receipt "$HOME/studio-issue128-before.json"
```

# 3.6 Flashによる教材生成の復旧

実測では、3.8 FlashはHTTP 503（約3.3秒）、3.6 FlashはLOWでHTTP 200（約23.6秒）でした。3.6の結果は9問でした。今回の変更は3.6も少量生成時のLOW対象にし、各種類2問の設定で各分類ちょうど2問、合計10問を必須にします。他の件数設定は従来どおりです。

構造検証に通った9問で1問だけ不足し、全体の55秒まで20秒以上と試行枠が残る場合だけ、同じモデルに不足分を1回要求します。不足分を含めて再検証します。全Gemini呼び出しは最大3回です。PR #113の429・503再試行は最初の生成に適用し、補完は追加再試行しません。両方の呼び出しは同じ期限とPR #116の1リクエスト・1成功枠を共有します。10問が検証できない場合は下書き用データを返さず、成功枠も消費しません。

現時点では **3.6 Flash / LOW / 55秒** を推奨します。1回の成功だけでは信頼性は評価しきれませんが、今回の改修によって9問を保存してしまうことは防げます。23.6秒の実績からは、期限延長を先に行う根拠はありません。補完が期限切れになる実績が続く場合に限り、例えば総予算を60秒にする案を評価します。その際も90秒の関数期限と、認証・クォータ確定の余裕を確認し、別途承認します。

## 読み取り専用の適用前確認

```bash
work=$(mktemp -d) && git clone -q -b fix/studio-gemini36-exact-ten https://github.com/f9-fish/Yoshi.Lab.git "$work/repo" && cd "$work/repo" && python3 scripts/studio-gemini36-rollout.py
```

稼働ソースが既知版と一致し、設定の3.8 Flashが関数と実行リビジョンで一致することを検証します。単一リビジョンの100%ルーティング、90秒以上の実行期限、両マスターの接続設定、最新mainの実行ソースも確認します。異なるソースや設定なら停止します。Geminiは呼び出しません。

## mainへのマージとデプロイを別途明示承認した後

同じチェックアウトで `merged: true` と最新の照合値を確認し、次を実行します。

```bash
python3 scripts/studio-gemini36-rollout.py --receipt "$HOME/studio-before-gemini36.json" --apply-approved '事前確認の照合値'
```

Gen 2関数のソースZIPの `index.js` と環境変数の `STUDIO_GEMINI_MODEL` だけを、同じ更新で反映します。他の環境変数、Secret参照、CORS、IAM、トラフィック、両マスター、公開JSONを照合します。更新後の `model`、`sourceMatches: true`、`unexpectedSettingsDiff: []`、`publishedFileUnchanged: true` を確認します。モデル切り替え後の実生成は別途承認後、5分類×2問と共有下書きの表示を確認します。教材の公開操作は不要です。

## ロールバック

```bash
python3 scripts/studio-gemini36-rollout.py rollback --receipt "$HOME/studio-before-gemini36.json"
```

このコマンドは読み取り専用です。復旧を承認した後にだけ、表示された照合値を指定して `--apply-approved` を追加します。復旧対象は元ソースの世代と3.8 Flashの設定です。設定・ソースに予定外の差分がある場合、または元ソース世代が失効している場合は停止します。

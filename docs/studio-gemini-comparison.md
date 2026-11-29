# AI教材生成の Gemini モデル比較

11月27日〜29日に確認した9件では成功1件、HTTPエラー5件、期限超過3件でした。成功例は約17.6秒です。新しいリビジョンで観測した `stage: headers`、試行1、ステータスなし、55,005msは、最初のHTTP応答を受ける前にローカル期限で中断したことを示します。503とヘッダー前の期限超過は別に集計します。いずれのログからもGemini内部での待ち時間、処理、ネットワークの内訳は確定しません。

Google公開API定義で `models.get` と `generateContent` を、公式SDKで `thinkingLevel: LOW` と使用量フィールドを確認しました。これらはAPIの一般仕様です。この環境から公式のモデル一覧・価格ページは取得できず、`gemini-3.6-flash` が利用可能なIDであることや LOW の対応、料金は未確認です。既存ログでは稼働中の `gemini-3.8-flash` で少なくとも1件の成功が報告されています。 [モデルAPI定義](https://github.com/googleapis/googleapis/blob/master/google/ai/generativelanguage/v1beta/model_service.proto) · [公式SDK型定義](https://github.com/googleapis/js-genai/blob/main/src/types.ts) · [モデル一覧](https://ai.google.dev/gemini-api/docs/models) · [料金表](https://ai.google.dev/gemini-api/docs/pricing)

## Cloud Shellでモデル情報を確認

診断用として利用を認められた Gemini API キーを使用します。同一の利用枠で比較したい場合は同じ承認済みプロジェクト／利用階層のキーを使います。Secret Managerから本番Secretを取得する操作は不要です。キーをチャットやコマンド行に貼らないでください。

```bash
work=$(mktemp -d) && git clone -q -b ops/studio-gemini-comparison https://github.com/f9-fish/Yoshi.Lab.git "$work/repo" && cd "$work/repo"
```

```bash
( set +x; read -rsp '診断用 Gemini APIキー: ' diagnostic_key && printf '\n' >&2 && printf '%s' "$diagnostic_key" | node scripts/studio-gemini-comparison.cjs models )
```

これは2モデルに対するメタデータGETです。 `generateContent: true` かつ出力上限が8,192トークン以上であることを確認します。404などはこのキーで候補が確認できなかったという結果です。メタデータだけでは LOW 対応を確定できません。別の識別子や推論設定に自動で置き換えることはありません。

## 実際の比較を承認した後

```bash
( set +x; read -rsp '診断用 Gemini APIキー: ' diagnostic_key && printf '\n' >&2 && printf '%s' "$diagnostic_key" | node scripts/studio-gemini-comparison.cjs compare --approved --rounds 1 )
```

最初は1組で、最大で各モデル1回です。追加承認があれば `--rounds 2` で残りの組を実行できます。Cloud Shell の同一ホームで `~/.yoshilab-gemini-comparison-v1` の予約記録を使用し、再実行・中断を含め最大3組（生成API6回）です。記録には回数だけを残します。他のホームとは上限を共有しないため、同じホームから実行してください。両モデルのメタデータを確認できなければ生成せず、実行中に429や設定・認証を拒否するHTTP 4xxがあれば後続試行を停止します。503・タイムアウトも自動再試行せず、1試行の結果として集計します。

固定の架空英文、同じ5分類×2問、LOW、温度0.35、出力上限8,192、55秒で測定します。HTTPステータス、ヘッダー受信時間、本文取得時間、全体時間、タイムアウト、成功率、分類別件数、語彙・熟語が本文に現れた件数だけを出力します。品質はStudioと同じ構造検証に加え、各分類が2問であるかを確認します。意味の正確さや教育上の適切さはこの自動判定だけでは評価できません。APIキー、本文、出力された問題、エラー本文は出力しません。

料金を試算する場合は、確認済みの同一利用階層のUSD/100万トークン単価をローカルJSONに設定し、比較コマンドに `--rates FILE` を追加します。JSONの形式は `{"gemini-3.8-flash":{"input":数値,"output":数値},"gemini-3.6-flash":{"input":数値,"output":数値}}` です。出力単価は推論トークン込みの単価を使います。単価や使用量が不足する場合は費用を不明として出力します。API側の実課金は請求レポートで照合します。この診断はStudioの生成枠を消費しませんが、Geminiプロジェクトの枠・料金は適用されます。

## 結果を受けた判断と本番反映

現時点の推奨は **既存3.8 Flash、LOW、55秒を維持** です。候補が両方利用できる場合、同じ条件における構造検証・応答時間・エラー・単価を比較します。最大3組の結果は候補選びに使い、稼働時の成功率の確定には使いません。

- 候補が一貫して短く、構造を維持した場合は、教員による教材品質確認と承認後にモデル変更を検討します。モデル名を変えるだけでStudioにLOWが引き継がれるとは限りません。現行コードのLOW適用は3.8 Flashに限定されています。
- 503・429だけが支配的な場合は、現行の上限付き再試行と時間予算の妥当性を比較します。ヘッダー前で55秒に達する場合、同じ55秒内で追加試行する余裕はありません。
- 両方のモデルで55秒付近まで時間を使う場合に限り、別途承認された診断で期限だけを変えて調べます。タイムアウト延長とフォールバックを同時には変更しません。
- フォールバックは候補の利用可否・品質・費用を確認した後に検討します。使用する場合は切替条件、総期限、1回の生成要求としての計上、保存APIを一度だけ呼ぶことを検証します。

このブランチは診断のみで、Cloud Runのデプロイは不要です。今後本番変更を行う場合は、対象リビジョンとmainを照合して承認済みの差分だけを反映し、Secret・IAM・CORS・両マスター・公開JSONを前後比較します。モデルや期限を変更した場合は旧値とソース世代を復旧用に保管し、適用後の実生成は別途承認を受けます。

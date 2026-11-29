# Issue #130の切り分け

Issueの報告では稼働リビジョンは `studioapi-00014-bix`。7問の生成で上流503を3回受信して29.882秒で試行上限に達し、別の受付では503を1回受信して43.376秒で残り時間不足により終了しました。1問でも失敗したという報告があります。これらの503はHTTPレスポンスを受け取った記録です。過去のヘッダー未受信の55秒期限とは区別します。

既知の3.6 Flash対応コード `ac8a6c82` とPhase 1/2（`a2b2e311` / `41c9a2dd`）を比較しました。呼び出し先と認証は `generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`、`x-goog-api-key`、`STUDIO_GEMINI_API_KEY` のままです。モデルは `STUDIO_GEMINI_MODEL` から選びます。該当の生成で `thinkingLevel: LOW`、`includeThoughts: false`、温度0.35、JSON MIMEタイプ、8,192出力トークン、55秒期限を使います。構造化出力用のAPIスキーマは送信せず、指示文と受信後の検証で形式を制御しています。Phase 1は指示文に分類ごとの件数を追加し、要求した分類と個数を検査します。Phase 2は主にSheets・公開処理の変更で、Gemini呼び出しの差分はありません。Issue #128の大件数向け変更と切り分けています。

503だけでは一時的なモデル容量不足、広域障害、特定のリクエスト条件を特定できません。秘密の値・API利用プロジェクト・稼働中の通信経路は、履歴上のソース比較では確認できません。

## 11月29日 JSTの追加実測

Issueのコメントでは、同じキーのモデル情報GETは3.6・3.8・2.5で200でした。最小の生成POSTは3.6と3.8が55秒でタイムアウトし、2.5は約0.07秒で404 `NOT_FOUND`。別のテストキーによる3.6の最小POSTは約22.36秒で503 `UNAVAILABLE` でした。所属プロジェクトが異なるかは未確認です。

最小プロンプトでStudioを通さずに失敗しているため、Studioの分類別プロンプトは失敗を再現するための必須条件ではありません。モデル情報の200はメタデータへのアクセスを示します。生成POSTが使えることは、応答の `supportedGenerationMethods` と実POSTで別々に確認します。診断ではモデル名の一致とメソッド対応も別の項目で表示します。

3.8および2.5への切り替えを支持する生成成功は今回ありません。タイムアウト延長は、観測された503や404を解消する根拠がありません。コードや設定の自動切り替えは保留します。公式公開API定義でGETとPOSTが別操作であることを確認しました。この実行環境から公式ステータスとモデル一覧ページの取得はHTTP 403で遮断されたため、障害情報と現時点の利用条件は未確認です。[GETの公式API定義](https://github.com/googleapis/googleapis/blob/master/google/ai/generativelanguage/v1beta/model_service.proto) · [POSTの公式API定義](https://github.com/googleapis/googleapis/blob/master/google/ai/generativelanguage/v1beta/generative_service.proto)

## Cloud Shellでの直接診断

診断を許可されたGemini APIキーを使ってください。同じプロジェクト・利用階層・制限のキーなら比較条件を近づけられます。キーの文字列は入力欄にだけ入力し、チャットには貼らないでください。キーの長さや英数字だけといった形式を前提にせず、改行の埋め込みなどHTTPヘッダーに使えない入力を拒否します。Studio、Sheets、Firebase、公開JSONには接続しません。

```bash
studio_diag=$(mktemp -d) &&
git clone -q -b ops/studio-gemini-incident-130 https://github.com/f9-fish/Yoshi.Lab.git "$studio_diag/repo" &&
cd "$studio_diag/repo" &&
( set +x; read -rsp '診断用Gemini APIキー: ' diag_key &&
  printf '\n' >&2 &&
  printf '%s' "$diag_key" | node scripts/studio-gemini-incident-130.cjs models )
```

メタデータGETで `gemini-3.6-flash` と代替候補 `gemini-3.8-flash`、`gemini-2.5-flash` の `generateContent` 対応を確認します。GET成功だけでは生成が応答するか分かりません。

実生成を承認する場合、同じディレクトリで以下を実行します。生成はGeminiのプロジェクト枠・料金の対象になり得ます。

```bash
( set +x; read -rsp '診断用Gemini APIキー: ' diag_key &&
  printf '\n' >&2 &&
  printf '%s' "$diag_key" | node scripts/studio-gemini-incident-130.cjs probe --approved )
```

最大4回のPOSTです。対象モデルの最短プロンプト（LOW・JSON指定なし）、従来の10問形式、Phase 2の単語1問形式、利用可能な代替1モデルの最短プロンプトを各1回だけ実行します。代替は3.8を優先し、利用できない場合は2.5を試します。401・403・429で後続を停止し、自動再試行は行いません。同じCloud Shellホームでは予約ファイルで再実行を抑止します。出力はモデル、HTTPステータス、時間、許可リスト内のエラー分類、件数のみです。

| 結果 | 切り分け |
| --- | --- |
| 3.6の最短も503、代替の最短は成功 | その時点の3.6固有の経路・容量を疑う材料。モデル切り替えの可否には教材生成の検証が別途必要 |
| 3.6の最短と旧形式は成功、Phase 2形式だけ失敗 | 新しい指示文・件数指定を重点調査。単発の503なら時間変動も残る |
| すべてCloud Shellで成功 | 本番Cloud Runの同時刻ログ、設定・利用枠、接続元による違いを調査 |
| 両モデルの最短が503 | 共通のAPI側・利用条件・時間帯を調査。プロンプト量だけでは説明できない |
| ヘッダー未受信または4xx | 503と分け、期限・認証・利用枠・モデルアクセスを個別に確認 |

[Gemini APIの障害情報](https://status.ai.google.dev/) · [公式トラブルシューティング](https://ai.google.dev/gemini-api/docs/troubleshooting)

## 教員画面での復旧と将来のモデル切り替え

一時的なサービス障害、サーバー側の期限、ブラウザー側の通信失敗を区別して表示します。教員が時間をおいて「AIで再生成」を押すと、その時点の画面の入力で新しい受付を1回開始します。本文・分類ごとの件数は同じタブに保持します。既存の共有下書きの保存再試行は別操作です。サーバーで生成が失敗した場合は、従来どおり成功枠を確定せず、受付枠のみを消費します。通信断で応答を受信できなかった場合は、サーバーがすでに成功を確定した可能性があるため、画面は生成枠を再取得します。

将来の切り替えはStudio API内で、モデルとリクエスト設定をセットで選ぶ設計を候補とします。実測で同じ利用条件・教材・検証を通過したモデルだけを対象にし、運用承認を得た上で許可リストに登録します。既存の受付と成功枠の予約を全試行で共有し、共通の55秒期限、最大試行数、同時実行制限の内側で代替試行を最大1回とします。十分な残り時間がある上流503などを候補とし、認証・設定エラーや回答検証エラーは切り替えで隠さないようにします。全分類を検証した一つの結果だけを返し、既存の共有下書き保存に渡します。今回の実測では切り替えに使える代替モデルが確認できていないため、この処理は実装に含めていません。

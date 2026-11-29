# PR #116 公開呼び出しの一時停止と復元

対象はプロジェクト `yoshi-lab-db3eb`、リージョン `asia-northeast1` の Cloud Run **studioapi** とその既存 Gen 2 関数 **studioApi** です。停止するのはCloud Runサービス上の無条件の `allUsers → roles/run.invoker` 1件です。Cloud FunctionsのIAM、他のサービス、本文や問題マスターの権限は操作しません。

**影響**があります。停止中は教員ブラウザーからのこのAPIの呼び出しが止まるため、生成に加え、本文取得、履歴、保存・公開操作も利用できません。GitHub Pages本体、配信済み教材、通常PracticeにはこのIAM操作を適用しません。別途Cloud Run IAM権限のある主体からの呼び出しは残るため、メンテナンス中は管理者・連携処理も呼び出さないことを確認します。

## 1. 今すぐ実行できる読み取り専用のバックアップ

```bash
work=$(mktemp -d) && git clone -q -b ops/studio-pr116-public-invoker https://github.com/f9-fish/Yoshi.Lab.git "$work/repo" && cd "$work/repo" && python3 scripts/studio-pr116-public-invoker.py backup --receipt "$HOME/studio-pr116-invoker-before.json"
```

Cloud Run / FunctionsのIAM、公開URL、IAMチェック状態、稼働リビジョン、元ソース世代、設定照合値をホームディレクトリの権限0600のファイルに記録します。上書きはしません。IAMの主体などが含まれるため、ファイル全体をチャットに貼らないでください。通常の公開エンドポイントは認証なしのGETに405を返します。既に拒否される補助URLは403を記録します。GETはアプリのメソッド検査で終了し、クォータ・生成・Sheetsを操作しません。

既知の `studioapi-00009-wuc`、最新版に100%のトラフィック、Cloud Run IAMチェック有効を前提とします。条件付きの公開バインディング、複数の公開付与、`allAuthenticatedUsers` など想定外の構成があれば停止します。必要な管理権限はポリシー参照と、承認後のCloud Runサービス単位のIAM更新、既存関数のソース更新です。

## 2. 停止・デプロイ・復元の全てが別途承認された後

同じCloud Shellで、操作を監督できる状態で実行します。

```bash
bash scripts/studio-pr116-maintenance.sh --all-steps-approved "$HOME/studio-pr116-invoker-before.json" "$HOME/studio-pr116-before.json"
```

1. 元のIAMと稼働版を照合し、etagを使って対象の公開メンバーだけを削除します。直接の `run.app` と `cloudfunctions.net` のURLで、認証なしGETに**403**が返ることを確認します。IAM伝播のHTTP確認は最大8分待ち、約30秒ごとに応答を表示します。タイムアウトや401は成功扱いにしません。120秒の処理終了待ちは、全URLの403確認後に始めます。
2. 確認時点から120秒待ち、403を再確認します。旧リビジョンのCloud Runリクエストログから `POST …/generate` の時刻、ステータス、処理時間を表示します。停止後に許可された生成や継続中の処理を疑う場合は中断します。完了ログには遅延があり、ログが空であることやHTTPタイムアウトだけでは処理終了を証明できません。停止経路、特権主体の利用停止、直近の処理状況を合わせて確認してください。
3. 旧版の終了を確認できた場合のみ `DRAINED` と入力します。停止状態の設定でPR #116の照合値を取り直し、生成受付を止めたままソース2件を反映します。設定差分や分割トラフィックは中断条件です。
4. 成功後、またはデプロイ処理を開始する前の中断時に、終了トラップが公開IAMを復元します。新しいetagを用い、現在のポリシーが停止時の想定と一致する場合にだけ元のメンバーを戻します。元のIAMに既に戻っていれば変更せず検証します。Cloud Functions IAM、他の設定、認証なしGETの応答を復元前後で照合します。

復元後に教員画面を開き、生成ボタンを押さずに `generate/quota` が200を返すことを確認できます。

## 3. 自動復元が完了しなかった場合

端末が切断された場合や、デプロイ処理を開始後に結果が不明になった場合は、先に Cloud Functions / Cloud Run Console で操作が終了し、配信が単一リビジョン100%であることを確認します。Pendingの操作がある間は公開を再開しません。その後、**復元を承認済みの場合のみ**実行します。

```bash
python3 scripts/studio-pr116-public-invoker.py restore --receipt "$HOME/studio-pr116-invoker-before.json" --apply-approved
```

想定外のIAM差分で停止した場合は、Cloud Runサービスの **権限** とバックアップの `runIam.bindings` を比較します。別作業で追加された権限を古い全体ポリシーで上書きしないでください。公開再開が承認済みで、失われた付与が元の無条件の公開メンバーだけだと確認した場合、次のコマンドでその1件を戻せます。

```bash
gcloud run services add-iam-policy-binding studioapi --region=asia-northeast1 --project=yoshi-lab-db3eb --member=allUsers --role=roles/run.invoker --condition=None
```

その後に `get-iam-policy` と認証なしGETを再実行します。デプロイしていた場合、公開アクセス復元とソースのロールバックは別操作です。 [PR #116のソース復旧](studio-pr116-rollout.md#ロールバック) を参照してください。

[Cloud Runサービス](https://console.cloud.google.com/run/detail/asia-northeast1/studioapi/metrics?project=yoshi-lab-db3eb) · [ログエクスプローラ](https://console.cloud.google.com/logs/query?project=yoshi-lab-db3eb)

# 問題マスターで自作問題を追加・公開する

AI教材スタジオの生成・採用・公開・共有下書きは従来どおりです。自作問題は、既存教材の管理タブを開き、Sheetsの「Yoshi.Lab 自作問題」メニューだけで操作できます。

1. 対象教材のタブで「このタブに入力欄を準備」を選びます。初回だけ必要です。
2. 同じタブのU〜X列で、空いている1行に分類、問題文、解答、日本語訳・解説を入力します。分類は `vocabulary`、`idiom`、`cloze`、`qa`、`discussion`、`trueFalse` です。
3. 入力行を選び「選択行を下書きに取り込む」を実行します。科目・Lesson・PartとIDはAPIが設定し、「要確認」の原本行を追加します。
4. 確認後に「選択行の保存内容を承認」を実行します。「選択行の公開内容を確認」で選択問題の内容と公開先を確認し、明示的に実行した場合だけ、承認済みの1問を追加公開します。

入力途中の行はAPIが取り込まず、公開候補にもなりません。U2:X101は追記用です。既存の原本行・ステータス・IDはA:Tの保護対象です。入力セルに後から加えた変更は原本へ自動反映しません。公開したい内容が変わった場合は、既存の安全な編集手順を使います。入力欄は再試行を考慮して自動消去しません。1バッチ100問、1分類25問の既存保存上限が適用されます。

既存のIssue #124の保護、版トークン、公開ファイルSHA、重複検査、公開保留からの復旧を利用します。シートでの操作は生成枠を使いません。公開には既存の公開枠が適用されます。

## 設置先と認証の確認

管理者だけがコードを変更できる**独立した Sheets Editor add-on**を、学校Workspaceの承認済みの配布経路から配布します。問題マスターのコンテナにスクリプトを貼るとシート編集者がコードも変更できるため、この構成では採用しません。認証は教員本人のGoogle同意で実行し、オーナー権限で動くトリガーやWebアプリは作成しません。[Apps Scriptの共同編集と権限](https://developers.google.com/apps-script/guides/collaborating)

有効化の承認前に、学校管理者が次の項目を確認します。

- 問題マスターの編集者にコード変更・公開権限がなく、配布対象が承認済みの学校アカウントに限定されること。
- 学校アカウントでアドオンの「接続用クライアントIDを確認」を実行し、表示された値を、配布するApps Scriptに関連付けられたOAuthクライアントIDと照合すること。IDトークンは表示・共有しません。
- 専用のテスト用シートと隔離したAPIで、教員の操作は成功し、教員フラグがない利用者や別のOAuthクライアントIDは拒否されること。実GitHubの公開先を隔離できない場合は、ローカルのGitHub代替経路で公開・取り下げを検証します。配布するコードのAPI URLは承認した環境に合わせます。

APIはGoogleの署名、audience、期限を検証し、Googleの `sub` をFirebaseのGoogleプロバイダUIDに照合して `teacherUids` と無効化状態を確認します。学校のOU、OAuth同意ポリシー、配布先の権限はコードだけでは確認できません。コード上の教員認可は現在のStudioと同じ教員名簿を使用します。

## Cloud Shellで段階導入

PRは固定コミットを履歴に残す方式でマージします。各段階で、まず照合コマンドを単独で実行します。承認後に**その段階の**照合値を `--apply-approved` に加えます。照合は読み取り専用です。更新時はレビュー済みソース、Cloud FunctionsとRunの設定、IAM、Secret参照、公開JSONのSHAを比較し、予期しない差分があれば停止します。

1. **無効のままソースだけ更新**します。稼働ソースはIssue #136適用済みを前提とします。

   ```sh
   python3 scripts/studio-publication-runtime-preflight.py --sheet-manual \
     --receipt "$HOME/studio-sheet-manual-before.json"
   ```

   承認後の更新結果が `sourceMatches: true`、`unexpectedSettingsDiff: []`、`publishedFileUnchanged: true` で、`editorAddonEnabled: false` と確認します。この段階ではアドオンの手動公開は利用できません。

2. **学校での隔離検証と配布審査後**、確認済みOAuthクライアントIDを登録します。追加する環境変数は `STUDIO_SHEETS_SCRIPT_AUDIENCE` だけです。

   ```sh
   read -r -p '承認済みのOAuthクライアントID: ' studio_audience &&
   python3 scripts/studio-publication-runtime-preflight.py --sheet-manual \
     --enable-script-audience "$studio_audience"
   ```

   承認後は同じ照合行にこの段階の `--apply-approved` を追加して適用します。公開する操作はこの手順に含まれません。

3. **復旧時は先にアドオン経由の公開を無効にします**。保留中の公開があれば、履歴・GitHubのコミットを確認して既存の復旧手順で解消します。

   ```sh
   python3 scripts/studio-publication-runtime-preflight.py --sheet-manual --disable-script-audience
   ```

   無効化確認後、必要に応じて元のソースへの切り戻しを照合します。

   ```sh
   python3 scripts/studio-publication-runtime-preflight.py rollback --sheet-manual \
     --receipt "$HOME/studio-sheet-manual-before.json"
   ```

   無効化・切り戻しは個別の照合値で承認します。既存のシートや公開教材は切り戻しで削除されません。

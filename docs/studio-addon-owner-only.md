# Editor add-onの本人限定運用

既存の独立したApps Scriptプロジェクトと、本人のテストインストールを継続利用します。Marketplace配布や別の検証環境は不要です。プロジェクトは本人または信頼できる管理者だけがコードを変更できる状態にします。

APIは署名・期限・OAuthクライアントIDを確認し、Googleアカウントを既存Firebaseユーザーへ照合します。設定したFirebase UIDの1人だけが、既存の教員フラグも満たした場合に通過します。同じOAuthクライアントを使う他の教員も拒否します。

## 承認前の準備

- テスト版で取得済みのOAuthクライアントIDを使います。
- [Firebase Authenticationのユーザー一覧](https://console.firebase.google.com/project/yoshi-lab-db3eb/authentication/users)で、ご自身の学校メールと対応するFirebase UIDを読み取り専用で確認します。
- PRはソース固定用コミット `1e144af1` が履歴に残る方式でマージします。以下はその更新を取り込んだ履歴付きクローンから実行します。各段階はまず照合のみ行い、承認後にその段階の `--apply-approved 照合値` を追加します。

## 段階導入

1. 無効のまま、レビュー済みのAPIソースを反映する準備をします。稼働中のPR #138相当のソースから更新するのは `index.js` だけです。

   ```sh
   python3 scripts/studio-publication-runtime-preflight.py --sheet-owner \
     --receipt "$HOME/studio-sheet-owner-before.json"
   ```

2. 承認後のソース反映が完了したら、OAuthクライアントIDと本人UIDを指定します。この操作で有効になるのは読み取り専用の認証確認だけです。

   ```sh
   read -r -p '取得済みのOAuthクライアントID: ' studio_audience
   read -r -p '本人のFirebase UID: ' studio_uid
   python3 scripts/studio-publication-runtime-preflight.py --sheet-owner \
     --enable-script-audience "$studio_audience" --owner-uid "$studio_uid"
   ```

3. 同じApps Scriptプロジェクトのテスト版にレビュー済み `apps-script/studio-manual/Code.gs` を反映し、テストインストールのメニューから「本人の認証を確認」を1回押します。「本人の認証に成功しました。書き込みは無効です。」を確認します。別のApps Scriptプロジェクトや配布版の作成、IDトークンの表示・コピーは不要です。本人以外を拒否する動作はモックで検証済みです。実際の他アカウントでの確認は、そのアカウント利用の承認がある場合だけ行います。

4. 本人の認証結果を確認し、書き込みの承認を得た後、手順2と同じ照合コマンドに `--allow-script-writes` を追加します。新しい照合値で承認した場合だけ書き込みが有効になります。最初は自作問題を下書きに取り込み、指定の問題だけが承認・公開プレビューに進むことを確認します。公開はメニューで別途明示確認が必要です。

各適用結果で `sourceMatches: true`、`unexpectedSettingsDiff: []`、`publishedFileUnchanged: true` を確認してください。更新対象はソースまたはアドオン用環境変数で、IAMやSecretの変更を伴いません。

## 復旧

書き込みだけを停止するには、手順2を `--allow-script-writes` なしで照合し直します。認証も止めるには `--sheet-owner --disable-script-audience` を使います。どちらも固有の照合値で承認して適用します。ソースを以前の版に戻す場合は、認証設定を無効化した後に次を実行します。

```sh
python3 scripts/studio-publication-runtime-preflight.py rollback --sheet-owner \
  --receipt "$HOME/studio-sheet-owner-before.json"
```

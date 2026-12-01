# Studioの追加公開と上書き公開

共有下書きからの公開確認で、対象の科目・Lesson・Part、選択数、既存問題数、重複数、新規追加数、方法ごとの公開後件数を表示します。重複は同じ分類の正規化した問題文で比較し、単語と熟語は同じ重複グループとして扱います。

- **追加公開**は既定の選択です。重複を飛ばし、新規問題だけを公開します。飛ばした問題は承認済みの下書きに残ります。新規が0問の場合はこの方法で公開できません。
- **上書き公開**は対象の `studio-content.json` の単元スロットを今回の選択で置き換え、別途上書きの確認を求めます。Studioの公開ID・公開操作が既存スロットにある場合、既存のSheets公開履歴の整合性を保証できないため上書きを許可しません。対象スロットがない場合や選択自体に重複がある場合も利用できません。

旧スプレッドシートの公開経路には `extension_questions.json` や `lessons.json`・`vocabulary.json` 等があります。Studio公開は `studio-content.json` のみを対象とします。確認画面の件数はStudioの追加教材の件数です。旧ファイルの元教材、他単元、学習記録は変更しません。Studio JSONに旧来の追跡IDなしの単元が存在する場合は、公開操作の履歴も付いていない場合に限り置換できます。

公開確定時は、プレビューで確認した対象ID・版・内容・SHA・方法を照合します。保留状態には方法を記録し、再試行時にはGitHub履歴を確認して二重公開を防ぎます。置換保留の復旧でも上書きを確認します。

## 反映前の確認

レビュー用ブランチでは以下を読み取り専用で実行できます。レビュー済み実装コミットを履歴に残してマージし、最新mainから実行する場合は `--before-merge` を外します。

```sh
python3 scripts/studio-publication-runtime-preflight.py --sheet-publish-options --before-merge
```

Issue #149の一括承認版が稼働していれば、対象は `index.js` と `question-master.cjs` だけです。Pages側は `teacher-studio.html` です。承認後、最新の照合値と `--receipt "$HOME/studio-sheet-publish-options-before.json"` を指定します。公開済み教材のSHAと設定は前後で照合されます。切り戻し前には置換保留を解消し、同じレシートで `rollback --sheet-publish-options` を照合します。

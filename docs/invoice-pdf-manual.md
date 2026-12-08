# 月次コンテンツ掲載レポート作成 自動化 運用マニュアル

SmartNews+ 掲載本数ベース支払い媒体の「コンテンツ掲載レポート作成」フロー（全7ステップ、詳細は[Notion手順書](https://app.notion.com/p/42f3c6b5fdc180829d7dc983e36ca469)）のうち、このリポジトリで自動化している部分（Step 1-1 / 2-1 / 3-2 のデータ取り込みと、Step 4-2 の支払通知書PDF生成・送付）を、毎月どう実行すればよいかをまとめたものです。

このマニュアルは**人が実行する手順**であり、丸ごとClaudeに渡して「手順通りにやって」と頼んでも最後まで完走できません。各ステップには、ログインのMFA・業務判断・本番データへの操作といった、人でなければできない／人が必ず確認すべき部分が含まれています。下記の「担当」欄を見て、Claudeに頼める部分とそうでない部分を分けて指示してください。

## 毎月の作業順序と担当

| Step | 内容 | 担当 | 理由 |
|---|---|---|---|
| 1-1 | mediaテーブル取り込み | Claudeに直接依頼可（セッション切れ時はClaudeの指示で人がログイン） | Redashログイン（Okta SSO・MFA）は人でないと突破できない。まずClaudeに実行を頼み、エラーが出たらClaudeが「`npm run login-redash`でログインしてください」と案内するので、その時だけ人が対応する |
| 1-2〜1-4 | メディア情報の手動入力（delivery_status更新、新規メディア確認、単価・company・contact設定） | 人（判断して指示すればClaudeに手伝わせることも可） | 単価や契約先の設定は業務判断。Claudeに丸投げせず、「◯◯の単価は△△円で設定して」のように具体的な値を人が決めてから頼む |
| 2-1 | articles_for_payment取り込み | Claudeに直接依頼可（セッション切れ時はClaudeの指示で人がログイン） | 1-1と同様 |
| 2-2 | 支払対象外記事の確認（ALL STOP除外、重複マージ） | 人 | どの記事がALL STOP対象か、どのレコードを重複とみなすかは業務判断 |
| 3-2 | payment_by_media取り込み | Claudeに直接依頼可（セッション切れ時はClaudeの指示で人がログイン） | 1-1と同様 |
| 3-1 | 特殊対応メディアのデータ入力（Prefillフォーム） | 人 | 特殊対応の内容そのものが業務判断 |
| 4-1 | レポートViewの更新（Filter・company・media・issue_date） | 人 | 設定後の見た目確認まで含めて人が行う |
| 4-2 | 支払通知書PDF生成・送付（GitHub Actions） | 人が最終実行 | 機械的な操作だが、本番の口座・金額データを無人で扱う操作のため、Claude自身が実行しようとすると安全チェックでブロックされる。必ず人がGitHub上のボタンを押すか、自分のターミナルで実行する |

```
Step 1-1（Claudeに依頼可。セッション切れ時はClaudeの案内で人がログイン）
  ↓
Step 1-2〜1-4（人が判断、Claudeは指示された値の入力のみ手伝える）
  ↓
Step 2-1（Claudeに依頼可。セッション切れ時はClaudeの案内で人がログイン）
  ↓
Step 2-2（人）
  ↓
Step 3-2（Claudeに依頼可。セッション切れ時はClaudeの案内で人がログイン）
  ↓
Step 3-1（人）
  ↓
Step 4-1（人）
  ↓
Step 4-2（人が最終実行）← ここで支払通知書PDFが send_file に入る
```

前のステップが終わっていない状態で次を実行すると、データが不完全な状態でレポート・PDFが作られてしまうため、必ず順番通りに実施してください。

## 事前準備（ローカル実行担当者・初回のみ）

Step 1-1 / 2-1 / 3-2 をローカルで実行する人は、最初に以下を済ませておきます（Redashログインは毎回の事前準備ではなく、Claudeに実行を頼んで認証エラーが出たときだけ行えば十分です。下記3.参照）。

1. リポジトリを取得し、依存パッケージをインストール
   ```bash
   cd ~/Project/stardust-content-report-automation
   npm install
   ```
2. Airtable PAT をmacOSキーチェーンに保存（[README](../README.md)の「セットアップ」2.参照）
3. Redashログインセッションの取得は、先回りして行う必要はありません。Claudeに「Step1を実行して」のように頼み、認証エラーになったら、Claudeが案内する通りに以下を実行してください。
   ```bash
   npm run login-redash
   ```
   ブラウザが開くのでOkta SSOログイン（MFA含む）を完了する。セッションには有効期限があるため、再度エラーが出たときも同様に再実行する（**MFAが必要なため、これだけは必ず人が行う**）
4. 設定確認
   ```bash
   npm run check-config
   ```

GitHub Actions（Step 4-2）のみを実行する担当者は、上記のローカルセットアップは不要です。リポジトリへのアクセス権（Collaborator）だけ確認してください（下記「Step 4-2」参照）。

## 各ステップの実行方法

### Step 1-1: mediaテーブル取り込み（Claudeに直接依頼可）

Claudeに次のように頼むだけで実行できます。Redashセッションが切れている場合は、Claudeが「`npm run login-redash`でログインしてください」と案内するので、その時だけ人がMFAログインを行い、終わったらClaudeに再実行を頼んでください。

> 「stardust-content-report-automationでStep1（npm run step1）を実行して」

ローカルで自分で実行する場合は:

```bash
npm run step1
```

Redash（query 20112）から取得したデータを、Airtableの`media`テーブルにUpsertします。

### Step 1-2〜1-4（人が判断）

Airtable UI上で以下を行います。

- delivery_status の更新
- 新規に支払対象となったメディアの確認
- 単価・company・contact の設定

これらは業務判断が必要なため、基本は人が行います。Claudeに手伝わせる場合も、「このメディアの単価を◯円、contactを△△に設定して」のように、判断済みの値を具体的に指示してください。

### Step 2-1: articles_for_payment 取り込み（Claudeに直接依頼可）

> 「Step2を対象月2026-05で実行して」

```bash
npm run step2          # 省略時は前月が対象
npm run step2 -- 2026-05  # 月を指定する場合
```

Redash（query 36948）から記事データを取り込み、重複チェックも行います。認証エラー時の対応はStep1-1と同じです（Claudeの案内に従って人がログインし、再実行を頼む）。

### Step 2-2（人が判断）

支払対象外記事の確認（ALL STOP記事の除外、重複レコードのマージ）を行います。どの記事がALL STOP対象か、どのレコードを重複とみなすかは業務判断のため人が行います。

### Step 3-2: payment_by_media 取り込み（Claudeに直接依頼可）

```bash
npm run step3
npm run step3 -- 2026-05  # 月を指定する場合
```

Redash（query 36962）から支払データを取り込みます。認証エラー時の対応はStep1-1と同じです（Claudeの案内に従って人がログインし、再実行を頼む）。

> Step 3 実行前に、Airtableのデータ同期（Fivetran）に10分程度かかるため、Step 2-2の作業直後は少し待ってから実行してください。

### Step 3-1（人が判断）

特殊対応メディアのデータをAirtable Prefillフォームから手動入力します。特殊対応の内容そのものが業務判断のため人が行います。

### Step 4-1（人が確認）

レポートView の更新（Filter・company・media・issue_date の設定）を行います。設定後の見た目確認まで含めて人が行います。ここまで完了した時点で、`payment_by_publisher` のデータが確定した状態になります。

### Step 4-2: 支払通知書PDF生成・送付（人が最終実行）

Step 4-1までが完了し、データが確定した後に実行します。手順自体は機械的（ボタン一つ）ですが、**本番の口座・金額データを無人で扱う操作のため、Claude自身に実行させようとすると安全チェックでブロックされます**。必ず人がGitHub上で以下を行ってください。

1. リポジトリのGitHubページ → `Actions` タブ → `Generate Invoice PDFs` ワークフローを選択
   https://github.com/yukariyamasaki-svg/stardust-content-report-automation/actions/workflows/invoice-pdf.yml
2. 右側の「Run workflow」ボタン（緑色、ドロップダウン形式）をクリック
3. 「対象月（YYYY-MM形式。空なら前月）」の入力欄が出る
   - 通常は**空欄のまま**で問題ない（前月分が自動的に対象になる）
   - 特定の月を対象にしたい場合は `2026-11` のように入力する
4. 緑色の「Run workflow」ボタンをクリックして実行開始
5. 1〜2分ほどで完了する（緑のチェックマーク✓なら成功、赤い✗なら失敗）

意図的に **cron（定期自動実行）は設定していない**。`payment_by_publisher` のデータが確定するタイミングが月によって変動しうるため、担当者がデータ確定（Step 4-1完了）を確認した上でボタンを押す運用とした。

実行には、このリポジトリへの**書き込み権限（Collaborator）**が必要です。権限がない場合は管理者（山崎）に依頼してください。

ターミナルから実行できる人は、GitHub上のボタンの代わりに自分のターミナルで次を実行しても構いません（Claudeに実行を頼んでもブロックされるため、必ず自分の端末で）。

```bash
gh workflow run invoice-pdf.yml --repo yukariyamasaki-svg/stardust-content-report-automation
```

#### 実行後の確認

1. 完了した実行をクリックして開き、「generate」ジョブのログを確認する
   - 各レコードについて「✓ ◯◯◯ を生成しました」と表示される
   - その下に「- send_file へアップロード完了」または「- send_file は既に添付ファイルがあるためアップロードをスキップしました（重複防止）」のどちらかが表示される
     - **「アップロード完了」**＝新しくPDFが追加された
     - **「スキップしました」**＝そのレコードには既にPDFが入っているので何もしていない（二重アップロードを防ぐための正常な動作）
2. Airtableの`payment_by_publisher`テーブルを開き、対象月のレコードの`send_file`に正しくPDFが入っているか、何件かサンプルで目視確認する
3. 実行結果画面の下部にある「Artifacts」から`invoice-pdfs`をダウンロードすると、生成された全PDFをその場で確認できる（Airtableを開かなくても内容チェックできる）

## トラブルシューティング

| 症状 | 対処 |
|---|---|
| `npm run step1/2/3` で `Airtable PAT がキーチェーンから取得できませんでした` | 事前準備2を再実行。`npm run check-config` で確認 |
| `npm run step1/2/3` でRedash関連のエラー（refresh/job失敗、403等） | Redashログインセッション切れ。Claudeに頼んでいる場合はそのまま案内に従い、人が`npm run login-redash`を実行（MFAが必要）してからClaudeに再実行を頼む |
| `Airtable 422 エラー` | フィールド名の不一致の可能性。Redash CSVのカラム名とAirtableのフィールド名を確認 |
| GitHub Actionsの Actionsタブが見つからない／開けない | GitHubにログインできているか確認（右上のアイコン）。ブラウザを変えて再試行 |
| GitHub Actionsの「Run workflow」ボタンが見つからない／押せない | リポジトリへの書き込み権限（Collaborator）がない可能性。管理者に権限付与を依頼 |
| GitHub Actionsの実行が赤い✗（失敗）になる | 失敗した実行を開き、赤くなっているステップのログを確認。「Airtable PAT がキーチェーンから取得できませんでした」等のエラーはリポジトリ側のSecret設定の問題なので管理者に連絡 |
| GitHub Actionsで全件「スキップしました」と出て何もアップロードされない | 対象月の`send_file`に既に全件PDFが入っている場合の正常な挙動。新しい月のレコードに対して実行し直す、または対象月を指定し直す |
| PDFの内容が実際のデータと合っていない | 対象月の`payment_by_publisher`データ（金額・口座情報など）がまだ確定していない可能性。Step 4-1までの作業が終わっているか確認してから再実行 |
| ClaudeにStep4-2の実行を頼んだらブロックされた | 想定どおりの動作。人が自分でGitHub上のボタンを押すか、自分のターミナルで`gh workflow run`を実行する |

## 参照

- [Notion手順書](https://app.notion.com/p/42f3c6b5fdc180829d7dc983e36ca469)（全7ステップ・各手動作業の詳細）
- [README.md](../README.md)（セットアップ・コマンド一覧・注意事項）
- リポジトリ: https://github.com/yukariyamasaki-svg/stardust-content-report-automation

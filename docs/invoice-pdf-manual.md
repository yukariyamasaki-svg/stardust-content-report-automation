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
| 4-1 | レポートViewの更新（Filter・company・media・issue_date）＋メディア別レポート分割（文藝春秋・集英社）の確認 | 人 | 設定後の見た目確認まで含めて人が行う。分割し忘れるとPDFも正しく分かれない |
| 4-2 | 支払通知書PDF生成・送付（GitHub Actions） | 人が最終実行 | 機械的な操作だが、本番の口座・金額データを無人で扱う操作のため、Claude自身が実行しようとすると安全チェックでブロックされる。必ず人がGitHub上のボタンを押すか、自分のターミナルで実行する |
| 4-3 | 支払通知書メールのGmail下書き自動作成 | 自動（GitHub Actionsのcron）。人は`send_report`を「ready to send」にするだけ | PDF確認後、Airtableの`send_report`列を「ready to send」にすると、30分以内に自動でGmail下書きが作られる。下書きのままなので、最終的な送信（メール本文の確認含む）は人が行う |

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
  ↓
Step 4-3（自動。人は send_report を「ready to send」にするだけ）← Gmail下書きが自動作成される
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

#### 1-2. 新規の支払対象メディア・支払条件変更の確認

- Stardust担当者（Masahiro Matsui、Shun Suzuki、Yumika Matsuda）に、当月から新しく支払対象になるメディアが増えたか、支払条件が変更になったメディアがあるかを確認する
- 確認後、以下を**必ず**更新する（抜けると後工程や社外公表資料に影響する）
  - [スマニュー＋外部公表用メディア名・メディア数シート](https://docs.google.com/spreadsheets/d/10qxhCMnKTKVRnX2TZCNk59x4Rue_k7C1rMELinmfRko/edit) — LP・PRに使用するため必ず反映（新規・配信終了メディアを「メディア一覧」「詳細1-配信中」シートへ）
  - [stardust content費用シート](https://docs.google.com/spreadsheets/d/1796Z1uN8K__OnZ41zQ-R0I4_l4k0qqk4_uK6oqADMdo/edit) — 予算管理に使用するため、新規メディアや単価・上限配信本数変更を必ず反映

#### 1-3. 当月に支払の発生するメディア情報を埋める（前月末日）

Airtable `media` テーブル → All View で、対象媒体に以下を入力する。

- `imp_based_payment`: チェックを入れる
- `article_unit_price`: 記事単価（契約書を参照）
- `payment_notes_for_report`（任意）: レポートに記載したい特記事項

#### 1-4. 会社情報・レポート送付先を埋める（前月末日）

Airtable `media` テーブル → `imp_based_payment` view で以下を整理する。

- `company` 列: 会社が紐づいていなければ紐付ける（データが無ければ `company` テーブルに新規作成）
- `contact`: `company` レコードに contact が紐づいていなければ `contact` テーブルに新規作成
- `contact_for_content_report` 列: レポート送信先の contact を media レコードに紐付ける

これらは業務判断が必要なため、基本は人が行います。Claudeに手伝わせる場合も、「このメディアの単価を◯円、contactを△△に設定して」のように、判断済みの値を具体的に指示してください。

### Step 2-1: articles_for_payment 取り込み（Claudeに直接依頼可）

> 「Step2を対象月2026-05で実行して」

```bash
npm run step2          # 省略時は前月が対象
npm run step2 -- 2026-05  # 月を指定する場合
```

Redash（query 36948）から記事データを取り込み、重複チェックも行います。認証エラー時の対応はStep1-1と同じです（Claudeの案内に従って人がログインし、再実行を頼む）。

### Step 2-2（人が判断）

支払対象外記事の確認（ALL STOP記事の除外、重複レコードのマージ）を行います。

- `articles_for_payment` テーブルの[支払い対象外View](https://airtable.com/app3b98vMEzYKVnfY/tblJUJDfbB0ZcMdlT/viwlrfzeBMiVQKxoT?blocks=hide)にALL STOPされた記事が一覧表示される
- 支払対象から除外してよい場合は `excluded_from_payment` 列にチェックを入れる
- **2024/04/01以降、配信停止処理された記事はクエリ側で自動的に支払対象外になるよう変更済み**。そのため通常月はこのViewに記事が出てこない／対応不要なことが多い。念のため該当媒体の記事一覧Viewで重複がないかも確認する
- Step 2-1実行時に「重複確認用ページ」で重複が見つかった場合は、`Review duplicates` から前月以前のレコードに新しいレコードをマージし、今月の支払対象から外す

**例外・つまずきやすい点**（過去に実際に発生したパターン。毎月微妙に内容が変わるので、最新の事例はNotion手順書のアーカイブを参照）

- 媒体の入稿システム側の不具合で同じ記事が重複入稿される（過去例: みんかぶ、ダイヤモンド、婦人画報＆美しいキモノプレミアム、Myゴルフダイジェストなど）→ 入稿日時が古い方を支払対象として残し、新しい方（または逆、ケースによる）を除外する
- 前月の超過本数・削除対応が当月のカウントに影響していないか確認が必要な媒体がある（例: 月の本数上限がある媒体で、超過分を翌月削除した場合など）
- どの記事を残す／除外するかの最終判断がつかない場合は、Stardust担当者（Masahiro Matsui、Shun Suzuki、Yumika Matsuda）に確認する

どの記事がALL STOP対象か、どのレコードを重複とみなすかは業務判断のため人が行います。

### Step 3-2: payment_by_media 取り込み（Claudeに直接依頼可）

```bash
npm run step3
npm run step3 -- 2026-05  # 月を指定する場合
```

Redash（query 36962）から支払データを取り込みます。認証エラー時の対応はStep1-1と同じです（Claudeの案内に従って人がログインし、再実行を頼む）。

> Step 3 実行前に、Airtableのデータ同期（Fivetran）に10分程度かかるため、Step 2-2の作業直後は少し待ってから実行してください。

### Step 3-1（人が判断）

特殊対応メディアのデータをAirtable Prefillフォームから手動入力します。記事増加施策で別途インセンティブを支払う場合も、ここで手動入力します。

- 現時点で特殊対応が必要なのは「ダイヤモンド・プレミアム（AIインフォグラフィック用、media_id=4）」のみだが、**2026/5分以降はStep 2-1の取り込みで自動的にデータが入るようになったため、毎月の作業は不要**（[Airtableの専用ビュー](https://airtable.com/app3b98vMEzYKVnfY/tblxGrRylEaemxsIX/viw5njYJRbPQPZWqU?blocks=hide)で確認できる）
- 今後、新しいインセンティブ支払いや特殊対応が発生した場合は、[Prefillフォーム](https://airtable.com/app3b98vMEzYKVnfY/shrBWBSfD4Z7681Nw)から該当media_id・article_cnt・total_paymentを入力する
- 特殊対応の内容そのもの（何を対象にするか、金額をどう計算するか）は業務判断のため人が行う

### Step 4-1（人が確認）

`payment_by_publisher` テーブルの[最新月レポート作成用View](https://airtable.com/app3b98vMEzYKVnfY/tblOgMd0SNWFpuLf4/viwRaughXJACG3UCy?blocks=hide)で以下を行います。

- Filter の値を最新月にする
- `company` 列、`media` 列、`issue_date` 列を埋める
- 本数データが確定したら、[stardust content費用シート](https://docs.google.com/spreadsheets/d/1796Z1uN8K__OnZ41zQ-R0I4_l4k0qqk4_uK6oqADMdo/edit)のショット本数、[SN+ 入稿数データ（Redash連携）シート](https://docs.google.com/spreadsheets/d/1LxVaVCLK9jm3xhyHfDCdWaGx3ugB1ievEEMOi_o8EUs/edit)の本数/条件も更新する

設定後の見た目確認まで含めて人が行います。ここまで完了した時点で、`payment_by_publisher` のデータが確定した状態になります。

#### 特別対応：メディア別にレポートを分ける媒体（例外）

以下の媒体は、1つの支払先に対して複数の `payment_by_publisher` レコード（＝複数の支払通知書）に分けて作成する必要があります。

- 文藝春秋: NumberPremium と 週刊文春オンライン を分ける
- 集英社: Webスポルティーバ と 集英社オンライン を分ける

対応方法: `payment_by_publisher` テーブル上で、対象媒体のレコードをメディア単位で分割する（同じ支払先でも媒体ごとに別レコードにする）。このリポジトリのStep 4-2（PDF生成・アップロード）は `payment_by_publisher` の**レコード単位**でPDFを1枚ずつ生成するため、ここで正しく分割されていれば、PDF側は自動的に媒体ごとに分かれて生成されます。逆に、ここで分割し忘れると、PDFも正しく分かれません。

> この「メディア別レポート分割」はNotion手順書では「4-2」という番号が振られていますが、このリポジトリで「Step 4-2」と呼んでいる支払通知書PDF生成・送付（GitHub Actions）とは**別の作業**です。番号が重複して紛らわしいため注意してください。

### Step 4-2: 支払通知書PDF生成・送付（人が最終実行）

Step 4-1までが完了し、データが確定した後に実行します。手順自体は機械的（ボタン一つ）ですが、**本番の口座・金額データを無人で扱う操作のため、Claude自身に実行させようとすると安全チェックでブロックされます**。必ず人がGitHub上で以下を行ってください。

> Notion手順書の「5. Airtable payment_by_publisher テーブルからコンテンツ掲載レポートを作成する」には、`open_report_file`を手元に保存→`report_file`へ再アップロード→n8nの自動化で`send_file`にアップロード、という経路と、その後スプレッドシートでPDFとCSVを照合する「ダブルチェック手順」が書かれています。**このリポジトリのStep 4-2は、その経路を使わず、Airtableのデータから直接PDFを生成して`send_file`にアップロードします**（n8n・report_fileは経由しません）。そのため、n8n経由のアップロードが行われたかの確認や、スプレッドシートでの照合作業は、このリポジトリの自動化を使う場合は基本的に不要です。何らかの理由でデータとPDFの内容に不安がある場合のみ、参考として旧手順（Notion参照）のダブルチェックを行ってください。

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

### Step 4-3: 支払通知書メールのGmail下書き自動作成（自動）

Step 4-2でPDFを確認した後、Airtableの`payment_by_publisher`テーブルで対象レコードの`send_report`列を「ready to send」にすると、GitHub Actions（`draft-email.yml`）が30分おきに検出し、自動でGmail下書きを作成します。人が実行操作をする必要はありません。

- 宛先: `for_contetns_report_email`（会社の担当者メールアドレス、Airtableのlookup）
- 件名・本文: `month_japanese`・`total_amount_of_pay_tax_included`を埋め込んだ定型文
- 添付: `send_file`（または`send_file_auto`）に入っているPDFをそのまま添付
- 下書き先: `GMAIL_REFRESH_TOKEN`を認可したGmailアカウント（現在は山崎のアカウント。将来担当が変わる場合は再認可が必要）
- 重複防止: 添付ファイル名（`{payment_report_id}.pdf`）で既存の下書きを検索し、既にあれば作り直さない
- 対象月は限定している（基本は前月のみ）。過去の古い`ready to send`レコードが無差別に処理されることはない

下書きは自動送信されません。**内容を確認し、人が「送信」を押すまでメールは送られません。**

> 注: `send_report`を「ready to send」にすると、既存のZapier連携により**Zendeskチケットも同時に作成されます**（この自動化とは別の仕組みで、今回変更していません）。チケット作成のみで他の処理はしていないため、Gmail下書きと機能が重複しています。重複が不要であれば、Zapier側のZapを無効化するかどうかは別途検討してください（Zapierの操作はこのリポジトリの範囲外で、Claudeからは操作できません）。

手動で特定の月を対象に実行したい場合（例: 前月以外の月を再処理したい場合）は、GitHubの`Actions`タブ→`Draft Payment Notification Emails`ワークフローから`Run workflow`を選び、「対象月（YYYY-MM形式。空なら前月）」に月を指定して実行できます。

#### 初回セットアップ（管理者のみ・済み）

Gmail下書き作成にはGoogle CloudのOAuthクライアント（ウェブアプリケーションタイプ、リダイレクトURIに`https://developers.google.com/oauthplayground`を登録）と、下書きを作りたいGmailアカウントで認可したrefresh tokenが必要です。取得した3つの値（`GMAIL_CLIENT_ID`／`GMAIL_CLIENT_SECRET`／`GMAIL_REFRESH_TOKEN`）はGitHub Secretsに登録済みです（現在は山崎のGmailアカウントで認可）。通常の運用でこの設定を再度行う必要はありませんが、担当者が変わる場合やrefresh tokenが失効した場合は、OAuth Playground（https://developers.google.com/oauthplayground）で同じClient ID/Secretを使い、新しいアカウントで再認可してrefresh tokenを取り直し、`GMAIL_REFRESH_TOKEN`を更新してください。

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
| 新規メディアの単価・特殊対応・支払対象外の判断がつかない | Stardust担当者（Masahiro Matsui、Shun Suzuki、Yumika Matsuda）に確認する |
| `send_report`を「ready to send」にしてもGmail下書きができない | 最大30分待つ（cronの間隔）。対象月が前月以外の場合は`workflow_dispatch`で対象月を指定して手動実行する。`for_contetns_report_email`が空だとスキップされるので、会社・担当者のメールアドレス設定を確認する |
| GitHub Actionsの`draft-email.yml`が失敗する | `Actions`タブで実行ログを確認。`GMAIL_CLIENT_ID`/`GMAIL_CLIENT_SECRET`/`GMAIL_REFRESH_TOKEN`関連のエラーならGitHub Secretsの設定問題なので管理者に連絡（refresh tokenは失効することがあるため、再発行が必要な場合がある） |
| 同じレコードのGmail下書きが重複して作られた/作られない | 添付ファイル名（`{payment_report_id}.pdf`）でGmail内を検索して重複防止している。手動で下書きを削除した後に再実行すると再作成される点に注意 |

## 参照

- [Notion手順書「コンテンツ掲載レポートの作成フロー」](https://app.notion.com/p/42f3c6b5fdc180829d7dc983e36ca469)（Workspace / JP Business Development / JP Media Partnership Team / Stardust Article team / Article Squad オペレーションマニュアル配下。全7ステップ・各手動作業の詳細・月ごとの例外対応アーカイブ）
- [README.md](../README.md)（セットアップ・コマンド一覧・注意事項）
- リポジトリ: https://github.com/yukariyamasaki-svg/stardust-content-report-automation

# コンテンツ掲載レポート作成 自動化スクリプト（Node.js版）

SmartNews+ 掲載本数ベース支払い媒体のコンテンツ掲載レポート作成フローのうち、「Redash → Airtable」のデータ取り込み部分（Step 1-1 / Step 2-1 / Step 3-2）を自動化する Node.js スクリプトです。

元は GAS (Google Apps Script) で実装されていましたが（[gas-legacy/](gas-legacy/) に退避済み）、Redash（query.smartnews.net）が Okta SSO 配下にあり、GAS の `UrlFetchApp` では SSO セッションを確立できない（ブラウザ操作が必要）ことが判明したため、Node.js + Playwright に移植しました。詳細は [gas-legacy/README.md](gas-legacy/README.md) の先頭の注記を参照してください。

## 全体フロー

```
Step 1 (自動) → 手動確認 → Step 2 (自動) → 手動確認 → Step 3 (自動) → 手動確認
```

7ステップの全体像・各手動作業の内容は元の [Notion手順書](https://app.notion.com/p/42f3c6b5fdc180829d7dc983e36ca469) を参照してください。このリポジトリが自動化しているのは 1-1 / 2-1 / 3-2（ローカル実行）と 4-2（GitHub Actions）です。

毎月の作業を手動ステップも含めて順番にまとめた運用マニュアルは [docs/invoice-pdf-manual.md](docs/invoice-pdf-manual.md) を参照してください。

## セットアップ

### 1. 依存パッケージのインストール

```bash
cd ~/Project/stardust-content-report-automation
npm install
```

`login-redash.js` はOktaログイン用にシステムの Google Chrome（`/Applications/Google Chrome.app`）を使います。別途ブラウザのダウンロードは不要です（インストールされていない場合は `npx playwright install chromium` で代替ブラウザを取得できますが、その場合は `login-redash.js` の `channel: 'chrome'` を削除してください）。

### 2. Airtable PAT をキーチェーンに保存（初回のみ）

[Airtable Personal Access Token](https://airtable.com/create/tokens) を発行し（対象 base: `JP Stardust` / `app3b98vMEzYKVnfY`、スコープ: `data.records:read`, `data.records:write`）、以下のコマンドでmacOSのログインキーチェーンに保存します（ターミナルに値を打ち込まず、ポップアップするダイアログに貼り付けます）。

```bash
TOKEN=$(osascript -e 'text returned of (display dialog "Airtableトークンを貼り付けてください" default answer "" with hidden answer)')
security add-generic-password -a "airtable-pat" -s "stardust-content-report-airtable" -w "$TOKEN" -U
unset TOKEN
```

確認（値は表示されません）:

```bash
npm run check-config
```

### 3. Redash ログインセッションの取得（初回・期限切れ時）

```bash
npm run login-redash
```

ブラウザが開くので、Okta SSO ログイン（MFA含む）を完了してください。ログインが完了すると自動的に `auth/redash-session.json` に保存されます。

セッションには有効期限があります。Step 1〜3 実行時に認証エラーになったら、このコマンドを再実行してください（MFA が必要なため、この再ログインだけは自動化できません）。

## 使い方

| ステップ | コマンド | 説明 |
|---|---|---|
| 1-1 | `npm run step1` | Redash (query 20112) → media テーブル Upsert |
| 2-1 | `npm run step2` | Redash (query 36948) → articles_for_payment インポート + 重複チェック（対象月省略時は前月） |
| 2-1 (月指定) | `npm run step2 -- 2026-05` | 月を指定して実行 |
| 3-2 | `npm run step3` | Redash (query 36962) → payment_by_media インポート |
| 3-2 (月指定) | `npm run step3 -- 2026-05` | 月を指定して実行 |
| 4-2 | `npm run step5 -- 2026-05 /tmp/invoice-pdfs` | `payment_by_publisher`/`payment_by_media` のデータから「支払通知書」PDFを直接生成（ローカル保存のみ、Airtableへのアップロードなし） |
| 4-2 (アップロードまで) | `npm run step5 -- 2026-05 /tmp/invoice-pdfs --upload` | 生成に加えて各レコードの `send_file` へアップロードまで実行。`send_file` に既にアップロード済みの添付がある場合は重複防止のためスキップする |
| - | `npm run check-config` | 設定・セッション・PATの存在確認 |

### 手動作業が必要なステップ（変更なし）

GAS版 README に記載の内容と同じです（Airtable UI上での手動操作）。

1. **Step 1-2〜1-4**: メディア情報の手動入力（delivery_status 更新、新規支払対象メディアの確認、単価・company・contact 設定）
2. **Step 2-2**: 支払対象外記事の確認（ALL STOP記事の除外、重複レコードのマージ）
3. **Step 3-1**: 特殊対応メディアのデータ手動入力（Airtable Prefill フォーム）
4. **Step 4-1**: レポートView の更新（Filter・company・media・issue_date）

## 月次の支払通知書PDF生成（GitHub Actions）

「支払通知書」PDFの生成と `send_file` へのアップロード（上記の step5）は、Redash/Okta SSOへのログインが不要（Airtableのデータのみを使う）なため、GitHub Actionsでの自動化対象にしている。Step 1〜3（Redashデータ取り込み）やその後の手動作業（Step 1-2〜4-1）が完了し、`payment_by_publisher` のデータが確定した後に、誰でも以下の手順で実行できる。

1. このリポジトリのGitHubページ → `Actions` タブ → `Generate Invoice PDFs` ワークフローを選択
2. `Run workflow` ボタンを押す（対象月を指定しない場合は前月分が対象になる）
3. 実行後、`send_file` に各レコードの支払通知書PDFが添付される。生成したPDFはワークフローの実行結果（Artifacts）からもダウンロードして確認できる

意図的に **cron（定期自動実行）は設定していない**。`payment_by_publisher` のデータが確定するタイミングが月によって変動しうるため、担当者がデータ確定を確認した上でボタンを押す運用とした。

### 初回セットアップ（リポジトリのSecrets登録）

GitHub Actions実行環境にはmacOSキーチェーンがないため、Airtable PATをGitHub Actionsのリポジトリ Secretsに `AIRTABLE_PAT` として登録する必要がある（ローカルのキーチェーンとは別に、同じ値を登録する）。

```bash
security find-generic-password -a "airtable-pat" -s "stardust-content-report-airtable" -w | gh secret set AIRTABLE_PAT
```

## 注意事項

- 集計は **UTC ベース** です（JST ではありません）
- Step 3 実行前に、Airtable のデータ同期 (Fivetran) に **10分程度** かかります
- Redash クエリのタイムアウトは120秒です
- Airtable は 5 requests/sec の制限があり、10件バッチごとに250msのウェイトを入れています

## トラブルシューティング

| 症状 | 対処 |
|---|---|
| `Airtable PAT がキーチェーンから取得できませんでした` | セットアップ手順2を再実行。`npm run check-config` で確認 |
| Redash 関連のエラー（refresh/job失敗、403等） | セッション切れの可能性。`npm run login-redash` を再実行 |
| `Airtable 422 エラー` | フィールド名の不一致の可能性。Redash CSV のカラム名と Airtable のフィールド名を確認 |

## 旧GAS実装について

[gas-legacy/](gas-legacy/) に元のGAS実装（`.gs`ファイル）を残しています。Redash認証方式がOkta SSOに対応していない（動作未確認のまま）ため、現在は使用していません。ロジックの参照用として保持しています。

`sn-plus-article-type-weekly-monitor.js` と `週次モニタリング_運用マニュアル.md` は、このレポート作成フローとは別の「週次AI記事モニタリング」のためのファイルで、本READMEの対象外です。

> **⚠️ 退避済み・未使用（2026-12-07）**
> この GAS 実装は、Redash（query.smartnews.net）が Okta SSO 配下にあり、`UrlFetchApp` + `api_key` では認証できないことが判明したため使用を停止しました。GAS はブラウザ操作（SSOログイン）ができないため、原理的に単体では対応できません。
> 現在は [リポジトリルートの Node.js 版](../README.md) を使用してください（ロジックは本ディレクトリのファイルを参照して移植しています）。
> また `Config.gs` の `AIRTABLE_TABLE_PAYMENT_BY_MEDIA` は実際には誤ったテーブルID（`payment_by_publisher`のID）を指していたことが判明しています（未実行だったため実害なし）。Node版の `config.js` では修正済みです。

# コンテンツ掲載レポート作成 自動化スクリプト

SmartNews+ 掲載本数ベース支払い媒体のコンテンツ掲載レポート作成フローを半自動化する GAS プロジェクトです。

## セットアップ

### 1. GAS プロジェクトの作成

1. [Google Apps Script](https://script.google.com/) にアクセス
2. 「新しいプロジェクト」を作成
3. 各 `.gs` ファイルの内容をコピーして、GAS エディタ上にファイルを作成:
   - `Config.gs`
   - `RedashClient.gs`
   - `AirtableClient.gs`
   - `Step1_MediaImport.gs`
   - `Step2_ArticlesImport.gs`
   - `Step3_PaymentImport.gs`
   - `Main.gs`

### 2. Script Properties の設定

GAS エディタ → ⚙️ プロジェクトの設定 → スクリプトプロパティ に以下を追加:

| プロパティ名 | 値 |
|---|---|
| `REDASH_API_KEY` | Redash の API キー (ユーザー設定ページから取得) |
| `AIRTABLE_PAT` | Airtable の Personal Access Token (https://airtable.com/create/tokens) |

#### Airtable PAT に必要なスコープ:
- `data.records:read`
- `data.records:write`

#### Airtable PAT に必要な Base アクセス:
- `JP Stardust` (app3b98vMEzYKVnfY)

### 3. テーブルID の確認

`Config.gs` 内のテーブルIDが実際の Airtable テーブルと一致しているか確認してください。
特に `AIRTABLE_TABLE_PAYMENT_BY_MEDIA` と `AIRTABLE_TABLE_PAYMENT_BY_PUBLISHER` は要確認です。

## 使い方

### 実行フロー

```
Step 1 (自動) → 手動確認 → Step 2 (自動) → 手動確認 → Step 3 (自動) → 手動確認
```

### 各ステップの実行方法

GAS エディタで関数を選択して ▶ 実行:

| ステップ | 関数名 | 説明 |
|---|---|---|
| 1-1 | `step1_importMedia()` | Redash → media テーブル Upsert |
| 2-1 | `step2_importArticles()` | Redash → articles_for_payment インポート + 重複チェック |
| 2-1 (月指定) | `step2_importArticles('2026-05')` | 月を指定して実行 |
| 3-2 | `step3_importPaymentByMedia()` | Redash → payment_by_media インポート |
| - | `showProgress()` | 全体フローの確認 |
| - | `checkConfig_()` | 設定の確認 |

### 手動作業が必要なステップ

以下のステップは Airtable UI 上で手動操作が必要です:

1. **Step 1-2〜1-4**: メディア情報の手動入力
   - `delivery_status` の更新
   - 新規支払対象メディアの確認 (Stardust担当者)
   - `imp_based_payment`, `article_unit_price` の設定
   - company, contact の紐付け

2. **Step 2-2**: 支払対象外記事の確認
   - ALL STOP 記事の `excluded_from_payment` チェック
   - 重複レコードのマージ

3. **Step 3-1**: 特殊対応メディアのデータ手動入力
   - Airtable Prefill フォームから入力

4. **Step 4-1**: レポートView の更新
   - payment_by_publisher の Filter 更新
   - company, media, issue_date の入力

## 注意事項

- 集計は **UTC ベース** です (JST ではありません)
- Step 3-2 実行前に、Airtable のデータ同期 (Fivetran) に **10分程度** かかります
- 大量の new record が作成される場合は、カラムマッピングが誤っている可能性があります
- Redash クエリのタイムアウトは120秒に設定されています

## トラブルシューティング

- **API Key エラー**: Script Properties が正しく設定されているか確認
- **Airtable 422 エラー**: フィールド名の不一致の可能性。Redash CSV のカラム名と Airtable のフィールド名を確認
- **レート制限**: Airtable は 5 requests/sec の制限あり。スクリプト内で 250ms のウェイトを入れていますが、大量データの場合はエラーになる可能性あり

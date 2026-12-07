/**
 * コンテンツ掲載レポート作成 自動化スクリプト
 *
 * 使い方:
 *   各ステップの関数を GAS エディタから個別に実行してください。
 *   ステップ間では必ず手動確認を行ってから次へ進んでください。
 *
 * 実行順序:
 *   1. step1_importMedia()         - メディアデータのインポート
 *   2. (手動) delivery_status, imp_based_payment, article_unit_price 等を確認・更新
 *   3. (手動) 新規支払対象メディアの確認 (Stardust担当者)
 *   4. (手動) company, contact 情報の紐付け
 *   5. step2_importArticles()      - 記事リストのインポート + 重複チェック
 *   6. (手動) 重複レコードのマージ、支払い対象外記事の確認
 *   7. (手動) 特殊対応メディアのデータ手動入力 (Step 3-1)
 *   8. step3_importPaymentByMedia() - 支払額データのインポート
 *   9. (手動) payment_by_publisher の View 更新
 */

/**
 * 全ステップを対話的に実行するためのメニュー (Spreadsheet bound の場合のみ有効)
 */
function onOpen() {
  try {
    const ui = SpreadsheetApp.getUi();
    ui.createMenu('📊 コンテンツレポート')
      .addItem('Step 1: メディアデータ インポート', 'step1_importMedia')
      .addSeparator()
      .addItem('Step 2: 記事リスト インポート (前月)', 'runStep2Default_')
      .addItem('Step 2: 記事リスト インポート (月指定)', 'runStep2WithPrompt_')
      .addItem('Step 2: 重複チェックのみ', 'runStep2DuplicateCheck_')
      .addSeparator()
      .addItem('Step 3: 支払額データ インポート (前月)', 'runStep3Default_')
      .addItem('Step 3: 支払額データ インポート (月指定)', 'runStep3WithPrompt_')
      .addSeparator()
      .addItem('🔧 設定確認', 'checkConfig_')
      .addToUi();
  } catch (e) {
    // スタンドアロンスクリプトの場合はメニューなし
    Logger.log('Note: メニューはSpreadsheet連携時のみ表示されます');
  }
}

// --- ラッパー関数 ---

function runStep2Default_() {
  step2_importArticles();
}

function runStep2WithPrompt_() {
  const ui = SpreadsheetApp.getUi();
  const response = ui.prompt('対象月を入力してください (例: 2026-05)', ui.ButtonSet.OK_CANCEL);
  if (response.getSelectedButton() === ui.Button.OK) {
    step2_importArticles(response.getResponseText().trim());
  }
}

function runStep2DuplicateCheck_() {
  step2_checkDuplicates();
}

function runStep3Default_() {
  step3_importPaymentByMedia();
}

function runStep3WithPrompt_() {
  const ui = SpreadsheetApp.getUi();
  const response = ui.prompt('対象月を入力してください (例: 2026-05)', ui.ButtonSet.OK_CANCEL);
  if (response.getSelectedButton() === ui.Button.OK) {
    step3_importPaymentByMedia(response.getResponseText().trim());
  }
}

/**
 * 設定の確認
 */
function checkConfig_() {
  Logger.log('=== 設定確認 ===');
  Logger.log(`Redash Base URL: ${CONFIG.REDASH_BASE_URL}`);
  Logger.log(`Redash API Key: ${getRedashApiKey_() ? '設定済み ✓' : '未設定 ✗'}`);
  Logger.log(`Airtable PAT: ${getAirtablePat_() ? '設定済み ✓' : '未設定 ✗'}`);
  Logger.log(`Airtable Base ID: ${CONFIG.AIRTABLE_BASE_ID}`);
  Logger.log('');
  Logger.log('Query IDs:');
  Logger.log(`  Media: ${CONFIG.REDASH_QUERY_MEDIA}`);
  Logger.log(`  Articles: ${CONFIG.REDASH_QUERY_ARTICLES}`);
  Logger.log(`  Payment: ${CONFIG.REDASH_QUERY_PAYMENT}`);
  Logger.log('');
  Logger.log('Table IDs:');
  Logger.log(`  Media: ${CONFIG.AIRTABLE_TABLE_MEDIA}`);
  Logger.log(`  Articles: ${CONFIG.AIRTABLE_TABLE_ARTICLES}`);
  Logger.log(`  Payment by Media: ${CONFIG.AIRTABLE_TABLE_PAYMENT_BY_MEDIA}`);
}

/**
 * 全体の進捗ステータスを表示する
 */
function showProgress() {
  Logger.log('=== コンテンツ掲載レポート作成フロー ===');
  Logger.log('');
  Logger.log('Step 1: メディア情報の整理');
  Logger.log('  1-1. [自動] media テーブルにデータをインポート → step1_importMedia()');
  Logger.log('  1-2. [手動] 新規支払対象メディアの確認');
  Logger.log('  1-3. [手動] 支払発生メディアの情報入力 (imp_based_payment, article_unit_price)');
  Logger.log('  1-4. [手動] 会社情報・送付先の紐付け');
  Logger.log('');
  Logger.log('Step 2: 記事リストの整理');
  Logger.log('  2-1. [自動] 記事リストのインポート + 重複チェック → step2_importArticles()');
  Logger.log('  2-2. [手動] 支払対象外記事の確認 (ALL STOP等)');
  Logger.log('');
  Logger.log('Step 3: 支払額の確定');
  Logger.log('  3-1. [手動] 特殊対応メディアのデータ入力 (Prefillフォーム)');
  Logger.log('  3-2. [自動] 支払額データのインポート → step3_importPaymentByMedia()');
  Logger.log('');
  Logger.log('Step 4: レポートView更新');
  Logger.log('  4-1. [手動] payment_by_publisher の Filter 更新、company/media/issue_date 入力');
}

const config = require('../config');
const { fetchQueryResultCsv } = require('../lib/redash');
const { parseCsvToObjects } = require('../lib/csv');
const { createRecords, coerceFieldsForTable } = require('../lib/airtable');
const { getTargetPeriod } = require('../lib/period');

// Redash CSV のカラム名は "month" だが、Airtable payment_by_media 側のフィールド名は "MONTH"（大文字）のため変換する
const FIELD_NAME_OVERRIDES = { month: 'MONTH' };

function mapPaymentFields(row) {
  const fields = {};
  for (const [key, value] of Object.entries(row)) {
    if (value !== '') fields[FIELD_NAME_OVERRIDES[key] || key] = value;
  }
  return fields;
}

// [Step 3-2] Redash query 36962 を実行し、メディアごとの支払額データを payment_by_media にインポートする
// ※ Step 3-1 (特殊対応メディアの手動入力) は Airtable UI から手動で行う
async function step3ImportPaymentByMedia(targetMonth) {
  const period = getTargetPeriod(targetMonth);
  console.log(`=== Step 3-2: 支払額データのインポート (${period.start} 〜 ${period.end}) ===`);

  console.log('');
  console.log('【事前確認】');
  console.log('Step 3-1 の手動入力（特殊対応メディア）は完了していますか？');
  console.log('- ダイヤモンド・プレミアム（インフォグラフィック用）等の Prefill フォーム入力');
  console.log('');

  console.log('Redash query 36962 を実行中...');
  console.log('(Airtable データ同期の反映に10分程度かかる場合があります)');
  // クエリのパラメータは date-range 型の "dt" で、Redash API上は { dt: { start, end } } のネスト形式で渡す
  const csv = await fetchQueryResultCsv(config.REDASH_QUERY_PAYMENT, {
    dt: { start: period.start, end: period.end },
  });
  const records = parseCsvToObjects(csv);
  console.log(`取得レコード数: ${records.length}`);

  if (records.length === 0) {
    console.log('警告: 取得した支払データが0件です。期間とデータ同期状況を確認してください。');
    return { imported: 0 };
  }

  const airtableRecords = [];
  for (const row of records) {
    const fields = await coerceFieldsForTable(config.AIRTABLE_TABLE_PAYMENT_BY_MEDIA, mapPaymentFields(row));
    airtableRecords.push({ fields });
  }

  console.log(`Airtable payment_by_media テーブルに ${airtableRecords.length} 件をインポートします...`);
  const created = await createRecords(config.AIRTABLE_TABLE_PAYMENT_BY_MEDIA, airtableRecords);
  console.log(`インポート完了: ${created} 件`);

  console.log('');
  console.log('=== Step 3-2 完了 ===');
  console.log('');
  console.log('【次のアクション】');
  console.log('1. Airtable の Automation が起動し、payment_by_publisher にレコードが自動作成されます');
  console.log('2. payment_by_publisher テーブルの「最新月レポート作成用 View」にアクセスしてください');
  console.log('3. Filter の値を最新月に更新してください');
  console.log('4. company 列、media 列、issue_date 列を埋めてください');

  return { imported: created };
}

if (require.main === module) {
  const targetMonth = process.argv[2];
  step3ImportPaymentByMedia(targetMonth).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { step3ImportPaymentByMedia, mapPaymentFields };

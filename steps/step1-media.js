const config = require('../config');
const { fetchQueryResultCsv } = require('../lib/redash');
const { parseCsvToObjects } = require('../lib/csv');
const { upsertRecords, coerceFieldsForTable } = require('../lib/airtable');

// Redash のカラム名をそのまま Airtable のフィールド名として使用する（GAS版と同じ方針）。
// 型変換は Airtable の実スキーマを見て行う（coerceFieldsForTable）。
function mapMediaFields(row) {
  const fields = {};
  for (const [key, value] of Object.entries(row)) {
    if (value !== '') fields[key] = value;
  }
  return fields;
}

// [Step 1-1] Redash query 20112 を実行し、media_id をキーにして Airtable media テーブルへ Upsert
async function step1ImportMedia() {
  console.log('=== Step 1-1: メディアデータのインポート開始 ===');
  console.log('Redash query 20112 を実行中...');
  const csv = await fetchQueryResultCsv(config.REDASH_QUERY_MEDIA);
  const records = parseCsvToObjects(csv);
  console.log(`取得レコード数: ${records.length}`);

  if (records.length === 0) {
    throw new Error('Redash から取得したデータが空です');
  }

  const airtableRecords = [];
  for (const row of records) {
    const fields = await coerceFieldsForTable(config.AIRTABLE_TABLE_MEDIA, mapMediaFields(row));
    airtableRecords.push({ fields });
  }

  console.log(`Airtable media テーブルに ${airtableRecords.length} 件を Upsert します...`);
  const result = await upsertRecords(config.AIRTABLE_TABLE_MEDIA, airtableRecords, [config.MEDIA_MERGE_FIELD]);

  console.log(`完了: 新規作成 ${result.created} 件, 更新 ${result.updated} 件`);
  console.log('=== Step 1-1 完了 ===');
  console.log('');
  console.log('【次のアクション】');
  console.log('1. Airtable の media テーブル All view で delivery_status を確認・更新してください');
  console.log('2. 新規支払対象メディアがあれば Stardust担当者に確認してください');
  console.log('3. imp_based_payment, article_unit_price 等を手動で設定してください');

  return { created: result.created, updated: result.updated, total: records.length };
}

if (require.main === module) {
  step1ImportMedia().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { step1ImportMedia, mapMediaFields };

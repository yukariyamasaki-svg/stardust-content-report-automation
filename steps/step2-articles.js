const config = require('../config');
const { fetchQueryResultCsv } = require('../lib/redash');
const { parseCsvToObjects } = require('../lib/csv');
const { createRecords, fetchAll, coerceFieldsForTable } = require('../lib/airtable');
const { getTargetPeriod } = require('../lib/period');

function mapArticleFields(row) {
  const fields = {};
  for (const [key, value] of Object.entries(row)) {
    if (value !== '') fields[key] = value;
  }
  return fields;
}

// articles_for_payment テーブル内で同じ article_id が複数存在するレコードを検索
async function checkDuplicateArticles() {
  const allRecords = await fetchAll(config.AIRTABLE_TABLE_ARTICLES, {
    fields: ['article_id', 'title', 'media_name', 'published_at'],
  });

  const seen = {};
  const duplicates = [];

  for (const rec of allRecords) {
    const articleId = rec.fields.article_id;
    if (!articleId) continue;

    if (seen[articleId]) {
      duplicates.push({
        articleId,
        title: rec.fields.title || '',
        mediaName: rec.fields.media_name || '',
        recordId: rec.id,
        existingRecordId: seen[articleId].id,
      });
    } else {
      seen[articleId] = rec;
    }
  }

  return duplicates;
}

// [Step 2-1] Redash query 36948 を実行し、支払い対象候補の記事リストを articles_for_payment にインポートする
async function step2ImportArticles(targetMonth) {
  const period = getTargetPeriod(targetMonth);
  console.log(`=== Step 2-1: 記事リストのインポート (${period.start} 〜 ${period.end}) ===`);

  console.log('Redash query 36948 を実行中...');
  // クエリのパラメータは date-range 型の "dt" で、Redash API上は { dt: { start, end } } のネスト形式で渡す
  const csv = await fetchQueryResultCsv(config.REDASH_QUERY_ARTICLES, {
    dt: { start: period.start, end: period.end },
  });
  const records = parseCsvToObjects(csv);
  console.log(`取得レコード数: ${records.length}`);

  if (records.length === 0) {
    console.log('警告: 取得した記事データが0件です。期間を確認してください。');
    return { imported: 0, duplicates: [] };
  }

  const airtableRecords = [];
  for (const row of records) {
    const fields = await coerceFieldsForTable(config.AIRTABLE_TABLE_ARTICLES, mapArticleFields(row));
    airtableRecords.push({ fields });
  }

  console.log(`Airtable articles_for_payment テーブルに ${airtableRecords.length} 件をインポートします...`);
  const created = await createRecords(config.AIRTABLE_TABLE_ARTICLES, airtableRecords);
  console.log(`インポート完了: ${created} 件`);

  console.log('重複チェックを実行中...');
  const duplicates = await checkDuplicateArticles();

  console.log('=== Step 2-1 完了 ===');
  console.log('');
  console.log('【次のアクション】');
  if (duplicates.length > 0) {
    console.log(`⚠️ ${duplicates.length} 件の重複が検出されました。Airtable の重複確認用ページで確認してください。`);
    console.log('前月以前のレコードにマージし、今月分の支払い対象から除外してください。');
  } else {
    console.log('重複は検出されませんでした。');
  }
  console.log('');
  console.log('Step 2-2 に進む前に:');
  console.log('- ALL STOP された記事を支払い対象外Viewで確認し、excluded_from_payment にチェックを入れてください');

  return { imported: created, duplicates };
}

if (require.main === module) {
  const targetMonth = process.argv[2];
  step2ImportArticles(targetMonth).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { step2ImportArticles, checkDuplicateArticles, mapArticleFields };

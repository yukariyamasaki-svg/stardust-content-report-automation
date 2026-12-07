/**
 * Step 2: 支払い対象となる記事リストの整理
 * Redash query 36948 からデータを取得し、Airtable の articles_for_payment テーブルへインポート
 * その後、重複チェックを行う
 */

/**
 * [Step 2-1] 支払い対象候補の記事リストを取得しインポートする
 * @param {string} [targetMonth] - 対象月 (例: '2026-05') 省略時は前月
 */
function step2_importArticles(targetMonth) {
  const period = getTargetPeriod_(targetMonth);
  Logger.log(`=== Step 2-1: 記事リストのインポート (${period.start} 〜 ${period.end}) ===`);

  // 1. Redash からCSVを取得
  Logger.log('Redash query 36948 を実行中...');
  const csv = fetchRedashQueryResult(CONFIG.REDASH_QUERY_ARTICLES, {
    p_dt: `${period.start}--${period.end}`,
  });
  const records = parseCsv(csv);
  Logger.log(`取得レコード数: ${records.length}`);

  if (records.length === 0) {
    Logger.log('警告: 取得した記事データが0件です。期間を確認してください。');
    return { imported: 0, duplicates: [] };
  }

  // 2. Airtable に新規レコードとしてインポート (Merge なし)
  const airtableRecords = records.map(row => ({
    fields: mapArticleFields_(row),
  }));

  Logger.log(`Airtable articles_for_payment テーブルに ${airtableRecords.length} 件をインポートします...`);
  const created = airtableCreateRecords(CONFIG.AIRTABLE_TABLE_ARTICLES, airtableRecords);
  Logger.log(`インポート完了: ${created} 件`);

  // 3. 重複チェック
  Logger.log('重複チェックを実行中...');
  const duplicates = checkDuplicateArticles_(period);

  Logger.log('=== Step 2-1 完了 ===');
  Logger.log('');
  Logger.log('【次のアクション】');
  if (duplicates.length > 0) {
    Logger.log(`⚠️ ${duplicates.length} 件の重複が検出されました。Airtable の重複確認用ページで確認してください。`);
    Logger.log('前月以前のレコードにマージし、今月分の支払い対象から除外してください。');
  } else {
    Logger.log('重複は検出されませんでした。');
  }
  Logger.log('');
  Logger.log('Step 2-2 に進む前に:');
  Logger.log('- ALL STOP された記事を支払い対象外Viewで確認し、excluded_from_payment にチェックを入れてください');

  return { imported: created, duplicates };
}

/**
 * [Step 2-2] 重複記事の検出レポートを出力する (インポート済みデータに対して)
 * @param {string} [targetMonth] - 対象月
 */
function step2_checkDuplicates(targetMonth) {
  const period = getTargetPeriod_(targetMonth);
  Logger.log(`=== Step 2-2: 重複チェック (${period.start} 〜 ${period.end}) ===`);

  const duplicates = checkDuplicateArticles_(period);

  if (duplicates.length === 0) {
    Logger.log('重複は検出されませんでした。');
  } else {
    Logger.log(`⚠️ ${duplicates.length} 件の重複候補:`);
    duplicates.forEach(d => {
      Logger.log(`  - article_id: ${d.articleId}, title: ${d.title}, media: ${d.mediaName}`);
    });
  }

  return duplicates;
}

/**
 * 重複記事を検出する
 * articles_for_payment テーブル内で同じ article_id が複数存在するレコードを検索
 */
function checkDuplicateArticles_(period) {
  // 全レコードを取得して article_id の重複をチェック
  const allRecords = airtableFetchAll(CONFIG.AIRTABLE_TABLE_ARTICLES, {
    fields: ['article_id', 'title', 'media_name', 'published_at'],
  });

  const articleMap = {};
  const duplicates = [];

  allRecords.forEach(rec => {
    const articleId = rec.fields.article_id;
    if (!articleId) return;

    if (articleMap[articleId]) {
      duplicates.push({
        articleId: articleId,
        title: rec.fields.title || '',
        mediaName: rec.fields.media_name || '',
        recordId: rec.id,
        existingRecordId: articleMap[articleId].id,
      });
    } else {
      articleMap[articleId] = rec;
    }
  });

  return duplicates;
}

/**
 * 対象期間を計算する
 */
function getTargetPeriod_(targetMonth) {
  let year, month;

  if (targetMonth) {
    const parts = targetMonth.split('-');
    year = parseInt(parts[0], 10);
    month = parseInt(parts[1], 10);
  } else {
    // デフォルト: 前月
    const now = new Date();
    year = now.getFullYear();
    month = now.getMonth(); // 0-indexed なので前月になる
    if (month === 0) {
      year -= 1;
      month = 12;
    }
  }

  const start = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const end = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  return { start, end, year, month };
}

/**
 * 記事フィールドのマッピング
 */
function mapArticleFields_(row) {
  const fields = {};
  Object.keys(row).forEach(key => {
    if (row[key] !== '') {
      if (key === 'media_id' || key === 'article_id') {
        const parsed = parseInt(row[key], 10);
        fields[key] = isNaN(parsed) ? row[key] : parsed;
      } else {
        fields[key] = row[key];
      }
    }
  });
  return fields;
}

/**
 * Step 1: メディア情報の整理
 * Redash query 20112 からメディアデータを取得し、Airtable の media テーブルに Upsert する
 */

/**
 * [Step 1-1] media テーブルにデータをインポートする
 * Redash query 20112 を実行し、media_id をキーにして Airtable media テーブルへ Upsert
 */
function step1_importMedia() {
  Logger.log('=== Step 1-1: メディアデータのインポート開始 ===');

  // 1. Redash からCSVを取得
  Logger.log('Redash query 20112 を実行中...');
  const csv = fetchRedashQueryResult(CONFIG.REDASH_QUERY_MEDIA);
  const records = parseCsv(csv);
  Logger.log(`取得レコード数: ${records.length}`);

  if (records.length === 0) {
    throw new Error('Redash から取得したデータが空です');
  }

  // 2. Airtable Upsert 用のデータを構成
  const airtableRecords = records.map(row => ({
    fields: mapMediaFields_(row),
  }));

  // 3. Airtable に Upsert (media_id をキーにマージ)
  Logger.log(`Airtable media テーブルに ${airtableRecords.length} 件を Upsert します...`);
  const result = airtableUpsertRecords(
    CONFIG.AIRTABLE_TABLE_MEDIA,
    airtableRecords,
    [CONFIG.MEDIA_MERGE_FIELD]
  );

  Logger.log(`完了: 新規作成 ${result.created} 件, 更新 ${result.updated} 件`);
  Logger.log('=== Step 1-1 完了 ===');
  Logger.log('');
  Logger.log('【次のアクション】');
  Logger.log('1. Airtable の media テーブル All view で delivery_status を確認・更新してください');
  Logger.log('2. 新規支払対象メディアがあれば Stardust担当者に確認してください');
  Logger.log('3. imp_based_payment, article_unit_price 等を手動で設定してください');

  return { created: result.created, updated: result.updated, total: records.length };
}

/**
 * Redash のCSVカラムを Airtable のフィールドにマッピング
 * ※ 実際のカラム名に合わせて調整が必要
 */
function mapMediaFields_(row) {
  const fields = {};
  // Redash のカラム名をそのまま Airtable のフィールド名として使用
  // 必要に応じてマッピングを調整
  Object.keys(row).forEach(key => {
    if (row[key] !== '') {
      // 数値フィールドの変換
      if (key === 'media_id') {
        fields[key] = parseInt(row[key], 10) || row[key];
      } else {
        fields[key] = row[key];
      }
    }
  });
  return fields;
}

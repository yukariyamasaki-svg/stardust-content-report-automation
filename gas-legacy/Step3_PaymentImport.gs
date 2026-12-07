/**
 * Step 3: メディアごとに対象記事本数・支払金額を確定する
 * Redash query 36962 からデータを取得し、Airtable の payment_by_media テーブルへインポート
 */

/**
 * [Step 3-2] メディアごとの支払額データを取得し payment_by_media テーブルへインポートする
 * ※ Step 3-1 (特殊対応メディアの手動入力) は Airtable UI から手動で行う
 * @param {string} [targetMonth] - 対象月 (例: '2026-05') 省略時は前月
 */
function step3_importPaymentByMedia(targetMonth) {
  const period = getTargetPeriod_(targetMonth);
  Logger.log(`=== Step 3-2: 支払額データのインポート (${period.start} 〜 ${period.end}) ===`);

  Logger.log('');
  Logger.log('【事前確認】');
  Logger.log('Step 3-1 の手動入力（特殊対応メディア）は完了していますか？');
  Logger.log('- ダイヤモンド・プレミアム（インフォグラフィック用）等の Prefill フォーム入力');
  Logger.log('');

  // 1. Redash からCSVを取得
  Logger.log('Redash query 36962 を実行中...');
  Logger.log('(Airtable データ同期の反映に10分程度かかる場合があります)');
  const csv = fetchRedashQueryResult(CONFIG.REDASH_QUERY_PAYMENT, {
    p_dt: `${period.start}--${period.end}`,
  });
  const records = parseCsv(csv);
  Logger.log(`取得レコード数: ${records.length}`);

  if (records.length === 0) {
    Logger.log('警告: 取得した支払データが0件です。期間とデータ同期状況を確認してください。');
    return { imported: 0 };
  }

  // 2. Airtable に新規レコードとしてインポート (Merge なし)
  const airtableRecords = records.map(row => ({
    fields: mapPaymentFields_(row),
  }));

  Logger.log(`Airtable payment_by_media テーブルに ${airtableRecords.length} 件をインポートします...`);
  const created = airtableCreateRecords(CONFIG.AIRTABLE_TABLE_PAYMENT_BY_MEDIA, airtableRecords);
  Logger.log(`インポート完了: ${created} 件`);

  Logger.log('');
  Logger.log('=== Step 3-2 完了 ===');
  Logger.log('');
  Logger.log('【次のアクション】');
  Logger.log('1. Airtable の Automation が起動し、payment_by_publisher にレコードが自動作成されます');
  Logger.log('2. payment_by_publisher テーブルの「最新月レポート作成用 View」にアクセスしてください');
  Logger.log('3. Filter の値を最新月に更新してください');
  Logger.log('4. company 列、media 列、issue_date 列を埋めてください');

  return { imported: created };
}

/**
 * 支払フィールドのマッピング
 */
function mapPaymentFields_(row) {
  const fields = {};
  Object.keys(row).forEach(key => {
    if (row[key] !== '') {
      // 数値フィールドの変換
      if (['media_id', 'article_count', 'article_unit_price', 'total_payment'].includes(key)) {
        const parsed = parseFloat(row[key]);
        fields[key] = isNaN(parsed) ? row[key] : parsed;
      } else {
        fields[key] = row[key];
      }
    }
  });
  return fields;
}

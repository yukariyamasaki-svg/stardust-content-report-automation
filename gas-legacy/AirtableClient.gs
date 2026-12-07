/**
 * Airtable API クライアント
 */

const AIRTABLE_API_BASE = 'https://api.airtable.com/v0';

/**
 * Airtable テーブルから全レコードを取得する
 * @param {string} tableId - テーブルID
 * @param {Object} [options] - オプション (fields, filterByFormula, view 等)
 * @returns {Object[]} レコード配列
 */
function airtableFetchAll(tableId, options) {
  const pat = getAirtablePat_();
  if (!pat) throw new Error('AIRTABLE_PAT が Script Properties に設定されていません');

  const records = [];
  let offset = null;

  do {
    let url = `${AIRTABLE_API_BASE}/${CONFIG.AIRTABLE_BASE_ID}/${tableId}?`;
    if (options && options.fields) {
      options.fields.forEach(f => { url += `fields[]=${encodeURIComponent(f)}&`; });
    }
    if (options && options.filterByFormula) {
      url += `filterByFormula=${encodeURIComponent(options.filterByFormula)}&`;
    }
    if (options && options.view) {
      url += `view=${encodeURIComponent(options.view)}&`;
    }
    if (offset) {
      url += `offset=${offset}&`;
    }

    const response = UrlFetchApp.fetch(url, {
      headers: { 'Authorization': `Bearer ${pat}` },
      muteHttpExceptions: true,
    });

    if (response.getResponseCode() !== 200) {
      throw new Error(`Airtable GET エラー: ${response.getResponseCode()} - ${response.getContentText().substring(0, 300)}`);
    }

    const data = JSON.parse(response.getContentText());
    records.push(...data.records);
    offset = data.offset || null;
  } while (offset);

  return records;
}

/**
 * Airtable にレコードを新規作成する (10件ずつバッチ)
 * @param {string} tableId
 * @param {Object[]} records - { fields: { ... } } の配列
 * @returns {number} 作成されたレコード数
 */
function airtableCreateRecords(tableId, records) {
  const pat = getAirtablePat_();
  let created = 0;

  for (let i = 0; i < records.length; i += 10) {
    const batch = records.slice(i, i + 10);
    const url = `${AIRTABLE_API_BASE}/${CONFIG.AIRTABLE_BASE_ID}/${tableId}`;

    const response = UrlFetchApp.fetch(url, {
      method: 'post',
      headers: {
        'Authorization': `Bearer ${pat}`,
        'Content-Type': 'application/json',
      },
      payload: JSON.stringify({ records: batch }),
      muteHttpExceptions: true,
    });

    if (response.getResponseCode() !== 200) {
      throw new Error(`Airtable CREATE エラー (batch ${i}): ${response.getResponseCode()} - ${response.getContentText().substring(0, 300)}`);
    }

    created += batch.length;

    // レート制限対策: 5リクエスト/秒
    if (i + 10 < records.length) {
      Utilities.sleep(250);
    }
  }
  return created;
}

/**
 * Airtable のレコードを更新する (10件ずつバッチ, PATCH)
 * @param {string} tableId
 * @param {Object[]} records - { id: 'recXXX', fields: { ... } } の配列
 * @returns {number} 更新されたレコード数
 */
function airtableUpdateRecords(tableId, records) {
  const pat = getAirtablePat_();
  let updated = 0;

  for (let i = 0; i < records.length; i += 10) {
    const batch = records.slice(i, i + 10);
    const url = `${AIRTABLE_API_BASE}/${CONFIG.AIRTABLE_BASE_ID}/${tableId}`;

    const response = UrlFetchApp.fetch(url, {
      method: 'patch',
      headers: {
        'Authorization': `Bearer ${pat}`,
        'Content-Type': 'application/json',
      },
      payload: JSON.stringify({ records: batch }),
      muteHttpExceptions: true,
    });

    if (response.getResponseCode() !== 200) {
      throw new Error(`Airtable UPDATE エラー (batch ${i}): ${response.getResponseCode()} - ${response.getContentText().substring(0, 300)}`);
    }

    updated += batch.length;

    if (i + 10 < records.length) {
      Utilities.sleep(250);
    }
  }
  return updated;
}

/**
 * Airtable の Upsert (マージ) - fieldsToMergeOn で既存レコードとマッチング
 * @param {string} tableId
 * @param {Object[]} records - { fields: { ... } } の配列
 * @param {string[]} fieldsToMergeOn - マージキーとなるフィールド名の配列
 * @returns {Object} { created: number, updated: number }
 */
function airtableUpsertRecords(tableId, records, fieldsToMergeOn) {
  const pat = getAirtablePat_();
  let created = 0;
  let updated = 0;

  for (let i = 0; i < records.length; i += 10) {
    const batch = records.slice(i, i + 10);
    const url = `${AIRTABLE_API_BASE}/${CONFIG.AIRTABLE_BASE_ID}/${tableId}`;

    const payload = {
      performUpsert: {
        fieldsToMergeOn: fieldsToMergeOn,
      },
      records: batch,
    };

    const response = UrlFetchApp.fetch(url, {
      method: 'patch',
      headers: {
        'Authorization': `Bearer ${pat}`,
        'Content-Type': 'application/json',
      },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true,
    });

    if (response.getResponseCode() !== 200) {
      throw new Error(`Airtable UPSERT エラー (batch ${i}): ${response.getResponseCode()} - ${response.getContentText().substring(0, 300)}`);
    }

    const result = JSON.parse(response.getContentText());
    if (result.createdRecords) created += result.createdRecords.length;
    if (result.updatedRecords) updated += result.updatedRecords.length;

    if (i + 10 < records.length) {
      Utilities.sleep(250);
    }
  }
  return { created, updated };
}

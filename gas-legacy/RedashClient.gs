/**
 * Redash API クライアント
 */

/**
 * Redash クエリを実行し、最新の結果をCSV形式で取得する
 * @param {number} queryId - クエリID
 * @param {Object} [params] - クエリパラメータ (例: { p_dt: '2026-03-01--2026-03-31' })
 * @returns {string} CSV文字列
 */
function fetchRedashQueryResult(queryId, params) {
  const apiKey = getRedashApiKey_();
  if (!apiKey) throw new Error('REDASH_API_KEY が Script Properties に設定されていません');

  // まずクエリをリフレッシュ（実行）する
  refreshRedashQuery_(queryId, apiKey, params);

  // 結果をCSVでダウンロード
  let url = `${CONFIG.REDASH_BASE_URL}/api/queries/${queryId}/results.csv?api_key=${apiKey}`;
  if (params) {
    Object.keys(params).forEach(key => {
      url += `&${encodeURIComponent(key)}=${encodeURIComponent(params[key])}`;
    });
  }

  const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  if (response.getResponseCode() !== 200) {
    throw new Error(`Redash CSV取得エラー (query ${queryId}): ${response.getResponseCode()} - ${response.getContentText().substring(0, 200)}`);
  }
  return response.getContentText();
}

/**
 * Redash クエリをリフレッシュする
 */
function refreshRedashQuery_(queryId, apiKey, params) {
  const url = `${CONFIG.REDASH_BASE_URL}/api/queries/${queryId}/refresh?api_key=${apiKey}`;

  const options = {
    method: 'post',
    contentType: 'application/json',
    muteHttpExceptions: true,
  };

  if (params) {
    options.payload = JSON.stringify({ parameters: params });
  }

  const response = UrlFetchApp.fetch(url, options);
  if (response.getResponseCode() !== 200) {
    Logger.log(`Redash refresh warning (query ${queryId}): ${response.getResponseCode()}`);
  }

  // クエリ実行完了を待つ (最大120秒)
  waitForQueryJob_(queryId, apiKey, params);
}

/**
 * クエリジョブの完了を待機する
 */
function waitForQueryJob_(queryId, apiKey, params) {
  const maxWait = 120;
  const interval = 5;
  let elapsed = 0;

  while (elapsed < maxWait) {
    Utilities.sleep(interval * 1000);
    elapsed += interval;

    let url = `${CONFIG.REDASH_BASE_URL}/api/queries/${queryId}?api_key=${apiKey}`;
    const response = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
    if (response.getResponseCode() === 200) {
      const data = JSON.parse(response.getContentText());
      const jobStatus = data.latest_query_data_id;
      if (jobStatus) {
        Logger.log(`Query ${queryId} 完了 (${elapsed}秒)`);
        return;
      }
    }
  }
  Logger.log(`Query ${queryId}: タイムアウト (${maxWait}秒)。最後にキャッシュされた結果を使用します。`);
}

/**
 * CSV文字列を2次元配列にパースする
 * @param {string} csv
 * @returns {Object[]} ヘッダーをキーにしたオブジェクトの配列
 */
function parseCsv(csv) {
  const rows = Utilities.parseCsv(csv);
  if (rows.length < 2) return [];

  const headers = rows[0];
  const records = [];
  for (let i = 1; i < rows.length; i++) {
    const record = {};
    for (let j = 0; j < headers.length; j++) {
      record[headers[j]] = rows[i][j] || '';
    }
    records.push(record);
  }
  return records;
}

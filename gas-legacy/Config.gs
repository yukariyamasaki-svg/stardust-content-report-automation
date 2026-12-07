/**
 * 設定ファイル
 * Script Properties に以下を設定してください:
 * - REDASH_API_KEY: Redash の API キー
 * - AIRTABLE_PAT: Airtable の Personal Access Token
 */

const CONFIG = {
  // Redash
  REDASH_BASE_URL: 'https://query.smartnews.net',
  REDASH_QUERY_MEDIA: 20112,
  REDASH_QUERY_ARTICLES: 36948,
  REDASH_QUERY_PAYMENT: 36962,

  // Airtable
  AIRTABLE_BASE_ID: 'app3b98vMEzYKVnfY',
  AIRTABLE_TABLE_MEDIA: 'tblxGrRylEaemxsIX',
  AIRTABLE_TABLE_ARTICLES: 'tblJUJDfbB0ZcMdlT',
  AIRTABLE_TABLE_PAYMENT_BY_MEDIA: 'tblOgMd0SNWFpuLf4', // payment_by_media
  AIRTABLE_TABLE_PAYMENT_BY_PUBLISHER: 'tblOgMd0SNWFpuLf4', // 要確認: 実テーブルIDに差し替え

  // media テーブルのマージキー
  MEDIA_MERGE_FIELD: 'media_id',
};

function getRedashApiKey_() {
  return PropertiesService.getScriptProperties().getProperty('REDASH_API_KEY');
}

function getAirtablePat_() {
  return PropertiesService.getScriptProperties().getProperty('AIRTABLE_PAT');
}

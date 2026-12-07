const { request } = require('playwright');
const path = require('path');
const config = require('../config');

const STORAGE_PATH = path.join(__dirname, '..', 'auth', 'redash-session.json');
const POLL_INTERVAL_MS = 5000;
const POLL_TIMEOUT_MS = 120000;

// query.smartnews.net は Okta SSO 配下にあり、api_key だけでは認証できない。
// login-redash.js が保存したブラウザセッション（Cookie）で認証する。
async function withRedashContext(fn) {
  const ctx = await request.newContext({ storageState: STORAGE_PATH, baseURL: config.REDASH_BASE_URL });
  try {
    return await fn(ctx);
  } finally {
    await ctx.dispose();
  }
}

async function refreshQuery(ctx, queryId, params) {
  // /api/queries/{id}/refresh はパラメータ付きクエリでは常に
  // "Missing parameter value" エラーになる。/results エンドポイントに
  // max_age: 0 を付けて POST すると同様にジョブが起動し、パラメータも正しく渡せる。
  const res = await ctx.post(`/api/queries/${queryId}/results`, {
    data: { parameters: params || {}, max_age: 0 },
  });
  if (!res.ok()) {
    throw new Error(`Redash refresh エラー: ${res.status()} - ${(await res.text()).slice(0, 300)}`);
  }
  const body = await res.json();
  return body.job.id;
}

async function waitForJob(ctx, jobId) {
  const deadline = Date.now() + POLL_TIMEOUT_MS;

  while (Date.now() < deadline) {
    const res = await ctx.get(`/api/jobs/${jobId}`);
    if (!res.ok()) {
      throw new Error(`Redash ジョブ確認エラー: ${res.status()}`);
    }
    const { job } = await res.json();
    if (job.status === 3) return job.query_result_id;
    if (job.status === 4) throw new Error(`Redash ジョブ失敗: ${job.error || '不明なエラー'}`);
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }

  throw new Error('Redash ジョブがタイムアウトしました（120秒）');
}

async function fetchQueryResultCsv(queryId, params) {
  return withRedashContext(async (ctx) => {
    const jobId = await refreshQuery(ctx, queryId, params);
    const resultId = await waitForJob(ctx, jobId);
    const res = await ctx.get(`/api/queries/${queryId}/results/${resultId}.csv`);
    if (!res.ok()) {
      throw new Error(`Redash CSV取得エラー: ${res.status()}`);
    }
    return res.text();
  });
}

module.exports = { fetchQueryResultCsv, STORAGE_PATH };

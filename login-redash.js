const { chromium, request } = require('playwright');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const { STORAGE_PATH } = require('./lib/redash');

// Redash（query.smartnews.net）にOkta SSO経由でログインしてセッションを保存する。
// query.smartnews.netはOkta SSOゲートの背後にあり、APIキー単体ではHTTPリクエストが
// 素通りできない（ログインページのHTMLが返ってくる）ため、data-studio-pdf-download/
// login-redash.js と同じ「ブラウザで一度ログイン→セッション保存」方式を使う。
//
// セッションには有効期限があり、各ステップ実行時に認証エラーになったら、このスクリプトを
// 再実行してセッションを更新する必要がある（Okta SSOのMFAが人の操作を要求するため、
// この再ログインだけは自動化できない）。
//
// 実行: npm run login-redash
async function main() {
  const browser = await chromium.launch({ headless: false, channel: 'chrome' });
  const context = await browser.newContext();
  const page = await context.newPage();

  const redashHost = new URL(config.REDASH_BASE_URL).hostname;
  await page.goto(`${config.REDASH_BASE_URL}/queries/${config.REDASH_QUERY_MEDIA}`);

  console.log('');
  console.log('=== ブラウザでOkta SSOログインを完了してください ===');
  console.log('=== ログイン完了後、自動的に次に進みます ===');
  console.log('');

  // /login配下から抜けるまで待つことで、ログイン完了前に未認証のセッションを
  // 保存してしまう不具合を避ける。
  await page.waitForURL((url) => url.hostname === redashHost && !url.pathname.startsWith('/login'), {
    timeout: 300000,
  });

  const storageState = await context.storageState();
  await browser.close();

  // cookie以外（originsに乗るlocalStorage等）は保存しない。認証に必要なのはcookieのみ。
  const strippedState = { ...storageState, origins: [] };
  fs.mkdirSync(path.dirname(STORAGE_PATH), { recursive: true });
  fs.writeFileSync(STORAGE_PATH, JSON.stringify(strippedState), 'utf8');

  // 実際にAPIが正しくJSONを返すかを確認してから成功と判定する。
  const apiCtx = await request.newContext({ storageState: STORAGE_PATH, baseURL: config.REDASH_BASE_URL });
  try {
    const res = await apiCtx.get(`/api/queries/${config.REDASH_QUERY_MEDIA}`);
    const contentType = res.headers()['content-type'] || '';
    if (!res.ok() || !contentType.includes('application/json')) {
      console.error(
        'セッションの検証に失敗しました。もう一度 npm run login-redash を実行し、最後まで（MFA含め）ログインを完了させてください。'
      );
      process.exit(1);
    }
    await res.json();
  } finally {
    await apiCtx.dispose();
  }

  console.log(`セッション保存完了（検証OK）: ${STORAGE_PATH}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

const fs = require('fs');
const config = require('./config');
const { getAirtablePat } = require('./lib/keychain');
const { STORAGE_PATH } = require('./lib/redash');

function main() {
  console.log('=== 設定確認 ===');
  console.log('');

  try {
    getAirtablePat();
    console.log('Airtable PAT (キーチェーン): 設定済み ✓');
  } catch (err) {
    console.log('Airtable PAT (キーチェーン): 未設定 ✗');
    console.log(`  ${err.message}`);
  }

  if (fs.existsSync(STORAGE_PATH)) {
    console.log(`Redash セッション (${STORAGE_PATH}): 存在します ✓`);
  } else {
    console.log(`Redash セッション (${STORAGE_PATH}): 存在しません ✗ — npm run login-redash を実行してください`);
  }

  console.log('');
  console.log('設定値:');
  console.log(JSON.stringify(config, null, 2));
}

main();

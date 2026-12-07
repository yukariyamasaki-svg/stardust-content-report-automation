const { execFileSync } = require('child_process');
const config = require('../config');

let cachedPat = null;

function getAirtablePat() {
  if (cachedPat) return cachedPat;

  const pat = execFileSync(
    'security',
    ['find-generic-password', '-a', config.KEYCHAIN_ACCOUNT, '-s', config.KEYCHAIN_SERVICE, '-w'],
    { encoding: 'utf8' }
  ).trim();

  if (!pat) {
    throw new Error(
      `Airtable PAT がキーチェーンから取得できませんでした（service: ${config.KEYCHAIN_SERVICE}, account: ${config.KEYCHAIN_ACCOUNT}）`
    );
  }

  cachedPat = pat;
  return cachedPat;
}

module.exports = { getAirtablePat };

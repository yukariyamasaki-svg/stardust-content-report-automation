const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

let cachedAccessToken = null;
let cachedAccessTokenExpiry = 0;

async function getAccessToken() {
  if (cachedAccessToken && Date.now() < cachedAccessTokenExpiry) return cachedAccessToken;

  const clientId = process.env.GMAIL_CLIENT_ID;
  const clientSecret = process.env.GMAIL_CLIENT_SECRET;
  const refreshToken = process.env.GMAIL_REFRESH_TOKEN;
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error('GMAIL_CLIENT_ID / GMAIL_CLIENT_SECRET / GMAIL_REFRESH_TOKEN が設定されていません');
  }

  const res = await fetch(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  if (!res.ok) {
    throw new Error(`Google OAuthトークン取得エラー: ${res.status} - ${(await res.text()).slice(0, 300)}`);
  }
  const data = await res.json();
  cachedAccessToken = data.access_token;
  cachedAccessTokenExpiry = Date.now() + (data.expires_in - 60) * 1000;
  return cachedAccessToken;
}

function encodeSubject(subject) {
  return `=?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`;
}

function base64url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function buildRawMessage({ to, subject, bodyText, attachment }) {
  const boundary = `----stardust-${Date.now()}`;
  const headers = [
    `To: ${to.join(', ')}`,
    `Subject: ${encodeSubject(subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
  ].join('\r\n');

  const textPart = [
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(bodyText, 'utf8').toString('base64'),
    '',
  ].join('\r\n');

  const attachmentPart = [
    `--${boundary}`,
    `Content-Type: application/pdf; name="${attachment.filename}"`,
    `Content-Disposition: attachment; filename="${attachment.filename}"`,
    'Content-Transfer-Encoding: base64',
    '',
    attachment.content.toString('base64'),
    '',
  ].join('\r\n');

  const raw = `${headers}\r\n\r\n${textPart}${attachmentPart}--${boundary}--`;
  return base64url(Buffer.from(raw, 'utf8'));
}

// 同じPDFファイル名を添付した下書きが既にあるかをGmail検索(filename:演算子)で確認し、
// 重複実行（ポーリング間隔内の再実行や同じレコードへの再作成）を防ぐ。
async function findExistingDraftByFilename(filename) {
  const accessToken = await getAccessToken();
  const url = new URL(`${GMAIL_API_BASE}/drafts`);
  url.searchParams.set('q', `filename:${filename}`);
  const res = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) {
    throw new Error(`Gmail drafts検索エラー: ${res.status} - ${(await res.text()).slice(0, 300)}`);
  }
  const data = await res.json();
  return (data.drafts || []).length > 0;
}

async function createDraft({ to, subject, bodyText, attachment }) {
  const accessToken = await getAccessToken();
  const raw = buildRawMessage({ to, subject, bodyText, attachment });
  const res = await fetch(`${GMAIL_API_BASE}/drafts`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ message: { raw } }),
  });
  if (!res.ok) {
    throw new Error(`Gmail下書き作成エラー: ${res.status} - ${(await res.text()).slice(0, 300)}`);
  }
  return res.json();
}

module.exports = { findExistingDraftByFilename, createDraft };

/**
 * SN+ AI記事 記事タイプ別 週次モニタリング
 *
 * スクリプトプロパティ（要設定）:
 *   REDASH_API_KEY      : Redash APIキー
 *   MONITOR_SHEET_ID    : 1cYQiy8jLwzreQcDzQmZdcMUOsZbdtvCNynVLyBYi8BQ
 *   SLACK_BOT_TOKEN     : Slack Bot トークン
 *   SLACK_CHANNEL_ID    : C054B8B9YT1 (#jp-stardust-contents)
 *
 * 主要関数:
 *   runWeeklyReport()        - メイン処理（毎週月曜自動実行）
 *   testRun()                - 手動テスト実行
 *   testClassification()     - 分類ロジック単体テスト
 *   setupTrigger()           - 毎週月曜 午前10時トリガー設定
 */

// ─── 定数 ────────────────────────────────────────────────────────────────────

const REDASH_BASE_URL = 'https://query.smartnews.net';
const REDASH_QUERY_ID = 33199; // 記事別パフォーマンス

// 目標構成比（%）
const TARGET = { howto: 30, column: 40, news: 20 };
// アラート閾値（目標からの乖離pt）
const ALERT_THRESHOLD = 10;

// KPI目標（2026-09時点）
const KPI_TARGET = {
  howtoRatio: 30,
  newsRatio: 20,
  avgCvPerArticle: 3.0,
  zeroConversionRate: 40,
  weeklyTotalCv: 50, // 月間200+ を4週で割った目安
};

// ─── メイン処理 ──────────────────────────────────────────────────────────────

/**
 * 毎週月曜日に自動実行されるメイン処理
 * 先週月曜〜日曜のデータを集計する
 */
function runWeeklyReport() {
  const { startDate, endDate, weekLabel, isoWeek } = getLastWeekRange_();
  Logger.log(`集計期間: ${startDate} 〜 ${endDate} (${weekLabel})`);

  const articles = fetchArticles_(startDate, endDate);
  Logger.log(`取得記事数: ${articles.length}`);

  const classified = articles.map(a => ({ ...a, articleType: classifyArticleType(a.title, a.v2_sub_category, a.publisher) }));
  const aggregated = aggregateByType_(classified);

  writeToSheet_(startDate, endDate, weekLabel, isoWeek, classified, aggregated);
  postSlackSummary_(weekLabel, aggregated);

  Logger.log('週次レポート完了');
}

/**
 * 手動テスト実行（現在の週を対象）
 */
function testRun() {
  runWeeklyReport();
}

// ─── 日付ユーティリティ ───────────────────────────────────────────────────────

/**
 * 先週（月〜日）の日付範囲を返す
 * @returns {{ startDate: string, endDate: string, weekLabel: string, isoWeek: string }}
 */
function getLastWeekRange_() {
  const now = new Date();
  const jstOffset = 9 * 60 * 60 * 1000;
  const jstNow = new Date(now.getTime() + jstOffset);

  // 今週月曜（JST）
  const dayOfWeek = jstNow.getUTCDay(); // 0=Sun, 1=Mon...
  const daysFromMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const thisMonday = new Date(jstNow.getTime() - daysFromMonday * 86400000);

  // 先週月〜日
  const lastMonday = new Date(thisMonday.getTime() - 7 * 86400000);
  const lastSunday = new Date(thisMonday.getTime() - 1 * 86400000);

  const fmt = d => `${d.getUTCFullYear()}-${pad2_(d.getUTCMonth() + 1)}-${pad2_(d.getUTCDate())}`;
  const startDate = fmt(lastMonday);
  const endDate = fmt(lastSunday);

  const isoWeek = getIsoWeek_(lastMonday);
  const weekLabel = `${lastMonday.getUTCFullYear()}-W${pad2_(isoWeek)}`;

  return { startDate, endDate, weekLabel, isoWeek };
}

/**
 * ISO週番号を返す（月曜始まり）
 */
function getIsoWeek_(date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
}

function pad2_(n) { return String(n).padStart(2, '0'); }

// ─── データ取得 ───────────────────────────────────────────────────────────────

/**
 * Redash APIリクエスト共通ヘッダーを返す
 */
function redashHeaders_(apiKey) {
  return { 'Authorization': `Key ${apiKey}` };
}

/**
 * Redash Query 33199 から指定期間の記事データを取得する
 */
function fetchArticles_(startDate, endDate) {
  const apiKey = PropertiesService.getScriptProperties().getProperty('REDASH_API_KEY');
  if (!apiKey) throw new Error('REDASH_API_KEY が設定されていません');

  const params = { p_dt: `${startDate}--${endDate}` };
  refreshRedashQuery_(REDASH_QUERY_ID, apiKey, params);

  const url = `${REDASH_BASE_URL}/api/queries/${REDASH_QUERY_ID}/results.csv?p_dt=${encodeURIComponent(params.p_dt)}`;
  const res = UrlFetchApp.fetch(url, {
    headers: redashHeaders_(apiKey),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) {
    throw new Error(`Redash取得エラー: ${res.getResponseCode()} ${res.getContentText().substring(0, 200)}`);
  }

  return parseCsvToObjects_(res.getContentText());
}

function refreshRedashQuery_(queryId, apiKey, params) {
  const url = `${REDASH_BASE_URL}/api/queries/${queryId}/refresh`;
  const options = {
    method: 'post',
    contentType: 'application/json',
    headers: redashHeaders_(apiKey),
    muteHttpExceptions: true,
    payload: params ? JSON.stringify({ parameters: params }) : undefined,
  };
  UrlFetchApp.fetch(url, options);

  // 完了待機（最大120秒）
  for (let elapsed = 0; elapsed < 120; elapsed += 5) {
    Utilities.sleep(5000);
    const r = UrlFetchApp.fetch(`${REDASH_BASE_URL}/api/queries/${queryId}`, {
      headers: redashHeaders_(apiKey),
      muteHttpExceptions: true,
    });
    if (r.getResponseCode() === 200 && JSON.parse(r.getContentText()).latest_query_data_id) {
      Logger.log(`Query ${queryId} 完了 (${elapsed + 5}秒)`);
      return;
    }
  }
  Logger.log(`Query ${queryId}: タイムアウト。キャッシュ結果を使用`);
}

function parseCsvToObjects_(csv) {
  const rows = Utilities.parseCsv(csv);
  if (rows.length < 2) return [];
  const headers = rows[0];
  return rows.slice(1).map(row => {
    const obj = {};
    headers.forEach((h, i) => { obj[h] = row[i] || ''; });
    return obj;
  });
}

// ─── 記事タイプ分類 ──────────────────────────────────────────────────────────

/**
 * 記事タイトル・サブカテゴリ・媒体社名からノウハウ/コラム/ニュースに分類する
 * @param {string} title
 * @param {string} subCategory
 * @param {string} publisher
 * @returns {'howto'|'column'|'news'}
 */
function classifyArticleType(title, subCategory, publisher) {
  const t = (title || '').toLowerCase();
  const sc = (subCategory || '').toLowerCase();
  const pub = (publisher || '').toLowerCase();

  // 1. ノウハウ判定（最優先）
  const howtoKeywords = [
    '銘柄', '厳選', 'ランキング', '稼ぐ', '不労所得', '億り人', '大化け',
    '急騰', 'テンバガー', 'おすすめ', '方法', 'やり方', 'コツ', 'ポイント',
    'how to', 'howto', '始め方', '選び方', 'べき株', '注目株',
    '投資戦略', '資産形成', '節税', '副業', '稼げる',
  ];
  if (howtoKeywords.some(k => t.includes(k))) return 'howto';

  const howtoPublishers = ['みんかぶ', 'マネーポスト', '現代ビジネス', 'the gold online', 'gold online'];
  const investKeywords = ['投資', '株', 'etf', '配当', 'nisa', 'idc', 'ファンド', '金融'];
  if (howtoPublishers.some(p => pub.includes(p)) && investKeywords.some(k => t.includes(k))) return 'howto';

  // 2. ニュース判定
  const newsKeywords = [
    '発表', '敗訴', '契約', '量産', '最高益', 'リストラ', '買収', '閉鎖', '撤退',
    '参入', '合意', '締結', '開始', '決定', '判決', '訴訟', '認定', '承認',
    '決算', '上場', '倒産', '破綻', '解散', '公開', '任命', '辞任', '就任',
  ];
  if (newsKeywords.some(k => t.includes(k))) return 'news';

  const newsPublishers = ['wsj', 'bloomberg', 'reuters', 'ny times', 'nytimes', 'financial times', 'ft.com', 'ap ', 'afp'];
  if (newsPublishers.some(p => pub.includes(p))) return 'news';

  if (sc.includes('_news') || sc.includes('_market')) return 'news';

  // 3. コラム（上記非該当）
  return 'column';
}

// ─── 集計 ─────────────────────────────────────────────────────────────────────

/**
 * タイプ別に集計する
 * @returns {{ howto, column, news, total }} 各タイプの統計オブジェクト
 */
function aggregateByType_(classified) {
  const types = ['howto', 'column', 'news'];
  const result = {};

  types.forEach(type => {
    const articles = classified.filter(a => a.articleType === type);
    const cvValues = articles.map(a => parseFloat(a.cv || a.CV || 0));
    const totalCv = cvValues.reduce((s, v) => s + v, 0);
    const cvCountNonZero = cvValues.filter(v => v > 0).length;

    result[type] = {
      count: articles.length,
      totalCv: Math.round(totalCv * 100) / 100,
      avgCv: articles.length > 0 ? Math.round((totalCv / articles.length) * 100) / 100 : 0,
      cvRate: articles.length > 0 ? Math.round((cvCountNonZero / articles.length) * 1000) / 10 : 0,
    };
  });

  const allCvValues = classified.map(a => parseFloat(a.cv || a.CV || 0));
  const totalAllCv = allCvValues.reduce((s, v) => s + v, 0);
  const zeroConvRate = classified.length > 0
    ? Math.round(((allCvValues.filter(v => v === 0).length) / classified.length) * 1000) / 10
    : 0;

  result.total = {
    count: classified.length,
    totalCv: Math.round(totalAllCv * 100) / 100,
    avgCv: classified.length > 0 ? Math.round((totalAllCv / classified.length) * 100) / 100 : 0,
    zeroConvRate,
  };

  // 構成比（%）
  types.forEach(type => {
    result[type].ratio = result.total.count > 0
      ? Math.round((result[type].count / result.total.count) * 1000) / 10
      : 0;
  });

  return result;
}

// ─── スプレッドシート書き込み ─────────────────────────────────────────────────

/**
 * 3つのシートにデータを書き込む
 */
function writeToSheet_(startDate, endDate, weekLabel, isoWeek, classified, agg) {
  const sheetId = PropertiesService.getScriptProperties().getProperty('MONITOR_SHEET_ID');
  if (!sheetId) throw new Error('MONITOR_SHEET_ID が設定されていません');

  const ss = SpreadsheetApp.openById(sheetId);

  writeWeeklySummary_(ss, weekLabel, startDate, endDate, agg);
  writeWeeklyTrend_(ss, weekLabel, startDate, endDate, agg);
  writeDetailSheet_(ss, weekLabel, classified);
}

/**
 * シート1: 「サマリー_YYYY-WXX」（週ごとに新規作成）
 */
function writeWeeklySummary_(ss, weekLabel, startDate, endDate, agg) {
  const sheetName = `サマリー_${weekLabel}`;
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
  } else {
    sheet.clearContents();
  }

  sheet.appendRow(['週', '期間開始', '期間終了', 'タイプ', '記事数', '構成比(%)', 'CV合計', '平均CV', 'CV発生率(%)', '目標構成比(%)']);
  sheet.getRange(1, 1, 1, 10).setFontWeight('bold');

  const rows = [
    [weekLabel, startDate, endDate, 'ノウハウ', agg.howto.count, agg.howto.ratio, agg.howto.totalCv, agg.howto.avgCv, agg.howto.cvRate, TARGET.howto],
    [weekLabel, startDate, endDate, 'コラム',   agg.column.count, agg.column.ratio, agg.column.totalCv, agg.column.avgCv, agg.column.cvRate, TARGET.column],
    [weekLabel, startDate, endDate, 'ニュース', agg.news.count, agg.news.ratio, agg.news.totalCv, agg.news.avgCv, agg.news.cvRate, TARGET.news],
    [weekLabel, startDate, endDate, '合計',     agg.total.count, 100, agg.total.totalCv, agg.total.avgCv, '', ''],
  ];
  rows.forEach(row => sheet.appendRow(row));
}

/**
 * シート2: 「週次推移」（追記型）
 */
function writeWeeklyTrend_(ss, weekLabel, startDate, endDate, agg) {
  let sheet = ss.getSheetByName('週次推移');
  if (!sheet) {
    sheet = ss.insertSheet('週次推移');
  }
  if (sheet.getLastRow() === 0 || sheet.getRange(1, 1).getValue() !== '週') {
    sheet.clearContents();
    sheet.appendRow(['週', '期間開始', '期間終了', 'ノウハウ比率(%)', 'コラム比率(%)', 'ニュース比率(%)', '全体CV', '平均CV/記事', 'CV=0比率(%)']);
    sheet.getRange(1, 1, 1, 9).setFontWeight('bold');
  }

  // 同じ週のデータが既にある行を探して上書き、なければ追記
  const lastRow = sheet.getLastRow();
  let targetRow = -1;
  for (let i = 2; i <= lastRow; i++) {
    if (sheet.getRange(i, 1).getValue() === weekLabel) {
      targetRow = i;
      break;
    }
  }

  const rowData = [
    weekLabel, startDate, endDate,
    agg.howto.ratio, agg.column.ratio, agg.news.ratio,
    agg.total.totalCv, agg.total.avgCv, agg.total.zeroConvRate,
  ];

  if (targetRow > 0) {
    sheet.getRange(targetRow, 1, 1, rowData.length).setValues([rowData]);
    Logger.log(`週次推移: ${weekLabel} の行を上書きしました (行${targetRow})`);
  } else {
    sheet.appendRow(rowData);
  }
}

/**
 * シート3: 「詳細_YYYY-WXX」（週別新規作成 / 上書き）月次レポートと同じ書式
 */
function writeDetailSheet_(ss, weekLabel, classified) {
  const sheetName = `詳細_${weekLabel}`;
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
  } else {
    sheet.clear();
  }

  // CV降順ソート
  const sorted = [...classified].sort((a, b) =>
    parseFloat(b.cv || b.CV || 0) - parseFloat(a.cv || a.CV || 0)
  );
  const typeLabel = { howto: 'ノウハウ', column: 'コラム', news: 'ニュース' };

  // ヘッダー行
  sheet.appendRow(['公開日', '媒体社', 'タイトル', 'タイプ', 'CV', 'Imp']);

  // データ行
  sorted.forEach(a => {
    sheet.appendRow([
      a.since_dt || a.published_at || a.date || '',
      a.publisher || a.media_name || '',
      a.title || '',
      typeLabel[a.articleType] || a.articleType,
      parseFloat(a.cv || a.CV || 0),
      parseInt(a.imp || a.Imp || a.impression || 0, 10),
    ]);
  });

  // ── 書式設定（月次レポートに合わせる） ──
  const totalRows = sorted.length + 1;

  // ヘッダー背景色・文字色・太字
  const headerRange = sheet.getRange(1, 1, 1, 6);
  headerRange.setBackground('#1c3557');
  headerRange.setFontColor('#ffffff');
  headerRange.setFontWeight('bold');

  // 列幅
  sheet.setColumnWidth(1, 90);   // 公開日
  sheet.setColumnWidth(2, 180);  // 媒体社
  sheet.setColumnWidth(3, 500);  // タイトル
  sheet.setColumnWidth(4, 80);   // タイプ
  sheet.setColumnWidth(5, 60);   // CV
  sheet.setColumnWidth(6, 100);  // Imp

  // データ行の交互背景色
  for (let i = 2; i <= totalRows; i++) {
    sheet.getRange(i, 1, 1, 6).setBackground(i % 2 === 0 ? '#f8f9fa' : '#ffffff');
  }

  // 数値列を右寄せ
  sheet.getRange(2, 5, totalRows - 1, 2).setHorizontalAlignment('right');

  // 行の高さを統一
  sheet.setRowHeights(1, totalRows, 21);

  // 先頭行を固定
  sheet.setFrozenRows(1);
}

// ─── Slack通知 ────────────────────────────────────────────────────────────────

function postSlackSummary_(weekLabel, agg) {
  const token = PropertiesService.getScriptProperties().getProperty('SLACK_BOT_TOKEN');
  const channelId = PropertiesService.getScriptProperties().getProperty('SLACK_CHANNEL_ID');
  if (!token || !channelId) {
    Logger.log('Slack設定が未完了のため通知をスキップ');
    return;
  }

  const text = buildSlackMessage_(weekLabel, agg);

  const res = UrlFetchApp.fetch('https://slack.com/api/chat.postMessage', {
    method: 'post',
    contentType: 'application/json; charset=utf-8',
    headers: { Authorization: `Bearer ${token}` },
    payload: JSON.stringify({ channel: channelId, text }),
    muteHttpExceptions: true,
  });

  const json = JSON.parse(res.getContentText());
  if (!json.ok) Logger.log(`Slack通知エラー: ${json.error}`);
}

function buildSlackMessage_(weekLabel, agg) {
  const fmt = (ratio, target) => {
    const diff = ratio - target;
    const sign = diff >= 0 ? '+' : '';
    const alert = Math.abs(diff) >= ALERT_THRESHOLD ? ' ⚠️' : '';
    return `${ratio}% ← 目標比 ${sign}${diff.toFixed(1)}pt${alert}`;
  };

  const lines = [
    `📊 SN+ AI記事 週次タイプ別レポート（${weekLabel}）`,
    '',
    `■ 構成比（目標: ノウハウ${TARGET.howto}% / コラム${TARGET.column}% / ニュース${TARGET.news}%）`,
    `ノウハウ: ${agg.howto.count}本 (${fmt(agg.howto.ratio, TARGET.howto)})`,
    `コラム: ${agg.column.count}本 (${fmt(agg.column.ratio, TARGET.column)})`,
    `ニュース: ${agg.news.count}本 (${fmt(agg.news.ratio, TARGET.news)})`,
    '',
    '■ CV効率',
    `ノウハウ: 平均${agg.howto.avgCv}CV/本 (CV発生率${agg.howto.cvRate}%)`,
    `コラム: 平均${agg.column.avgCv}CV/本 (CV発生率${agg.column.cvRate}%)`,
    `ニュース: 平均${agg.news.avgCv}CV/本 (CV発生率${agg.news.cvRate}%)`,
    '',
    '■ 全体',
    `記事数: ${agg.total.count}本 / CV合計: ${agg.total.totalCv} / 平均CV: ${agg.total.avgCv} / CV=0比率: ${agg.total.zeroConvRate}%`,
    '',
    `■ アクション`,
    buildActionText_(agg),
  ];

  return lines.join('\n');
}

function buildActionText_(agg) {
  const actions = [];

  if (agg.howto.ratio < 20) {
    actions.push('→ ノウハウ記事が極めて少ない (20%未満)。調達強化を推奨');
  } else if (agg.howto.ratio < TARGET.howto - ALERT_THRESHOLD) {
    actions.push(`→ ノウハウ比率が目標(${TARGET.howto}%)を大幅に下回る。入稿ルールの見直しを検討`);
  }

  if (agg.news.ratio > 30) {
    actions.push('→ ニュース記事が過多 (30%超)。絞り込みを推奨');
  } else if (agg.news.ratio > TARGET.news + ALERT_THRESHOLD) {
    actions.push(`→ ニュース比率が目標(${TARGET.news}%)を大幅に上回る。構成の見直しを検討`);
  }

  if (actions.length === 0) {
    actions.push('→ 構成比は目標範囲内。引き続き品質維持を');
  }

  return actions.join('\n');
}

// ─── 分類ロジックテスト ────────────────────────────────────────────────────────

function testClassification() {
  const cases = [
    { title: '【厳選5銘柄】2026年注目のAI株ランキング',  pub: 'みんかぶ',             sc: '',          expected: 'howto' },
    { title: 'OpenAIが新モデル発表、GPT-5を正式公開',    pub: 'Bloomberg',            sc: '',          expected: 'news'  },
    { title: 'AIバブルの行方、専門家が分析',             pub: 'ダイヤモンド・オンライン', sc: '',         expected: 'column' },
    { title: '不労所得を得るためのAI活用術',             pub: 'THE GOLD ONLINE',       sc: '',          expected: 'howto' },
    { title: 'Microsoft、OpenAIへの追加投資を発表',      pub: 'WSJ',                  sc: '_NEWS',     expected: 'news'  },
    { title: 'AIで稼ぐ副業5選、初心者向け完全ガイド',   pub: '現代ビジネス',          sc: '',          expected: 'howto' },
  ];

  let pass = 0;
  cases.forEach(({ title, pub, sc, expected }) => {
    const result = classifyArticleType(title, sc, pub);
    const ok = result === expected;
    Logger.log(`[${ok ? 'OK' : 'NG'}] ${title.substring(0, 30)}... → ${result} (expected: ${expected})`);
    if (ok) pass++;
  });
  Logger.log(`テスト結果: ${pass}/${cases.length} 通過`);
}

// ─── 手動CSVインポート ────────────────────────────────────────────────────────

/**
 * スプレッドシートの「_CSVインポート」シートからデータを読み込んで週次レポートを作成する
 *
 * 使い方:
 *   1. モニタリング用スプレッドシートに「_CSVインポート」シートを手動で作成する
 *   2. RedashからダウンロードしたCSVを「_CSVインポート」シートのA1セルから貼り付ける
 *      （1行目はヘッダー行にすること）
 *   3. WEEK_START / WEEK_END / WEEK_LABEL を集計対象週に設定して実行する
 */
function runWeeklyReportFromSheet() {
  // 先週（月〜日）を自動計算
  const { startDate: WEEK_START, endDate: WEEK_END, weekLabel: WEEK_LABEL } = getLastWeekRange_();

  const sheetId = PropertiesService.getScriptProperties().getProperty('MONITOR_SHEET_ID')
    || '1PrSbEQh7r7wm8PXIeBAE-_-5tuN7UMHt97ATiDT2bOs';
  const ss = SpreadsheetApp.openById(sheetId);

  const importSheet = ss.getSheetByName('_CSVインポート');
  if (!importSheet) {
    throw new Error('「_CSVインポート」シートが見つかりません。スプレッドシートにシートを作成してCSVを貼り付けてください。');
  }

  // シートからデータ取得
  const data = importSheet.getDataRange().getValues();
  if (data.length < 2) throw new Error('「_CSVインポート」シートにデータがありません。');

  const headers = data[0].map(h => String(h).trim());
  const allArticles = data.slice(1).map(row => {
    const obj = {};
    headers.forEach((h, i) => {
      const v = row[i];
      // Date型はYYYY-MM-DD文字列に変換（スプレッドシートが自動変換する場合の対応）
      if (v instanceof Date && !isNaN(v)) {
        const y = v.getFullYear();
        const m = String(v.getMonth() + 1).padStart(2, '0');
        const d = String(v.getDate()).padStart(2, '0');
        obj[h] = `${y}-${m}-${d}`;
      } else {
        obj[h] = v !== undefined && v !== null ? String(v) : '';
      }
    });
    return obj;
  });
  Logger.log(`CSVインポートシート全件数: ${allArticles.length}`);
  if (allArticles.length > 0) {
    Logger.log(`since_dt サンプル: "${allArticles[0].since_dt}"`);
  }

  // 対象週でフィルタ
  const articles = allArticles.filter(a => {
    const dt = (a.since_dt || a.date || '').substring(0, 10);
    return dt >= WEEK_START && dt <= WEEK_END;
  });
  Logger.log(`対象週(${WEEK_START}〜${WEEK_END})記事数: ${articles.length}`);
  if (articles.length === 0) throw new Error(`対象週 ${WEEK_START}〜${WEEK_END} のデータが0件です。since_dt列の日付形式を確認してください。`);

  const classified = articles.map(a => ({
    ...a,
    articleType: classifyArticleType(a.title, a.v2_sub_category, a.publisher),
  }));
  const aggregated = aggregateByType_(classified);

  writeWeeklySummary_(ss, WEEK_LABEL, WEEK_START, WEEK_END, aggregated);
  writeWeeklyTrend_(ss, WEEK_LABEL, WEEK_START, WEEK_END, aggregated);
  writeDetailSheet_(ss, WEEK_LABEL, classified);
  Logger.log('シート書き込み完了');

  Logger.log('\n=== Slackメッセージプレビュー ===\n' + buildSlackMessage_(WEEK_LABEL, aggregated));
}

/**
 * 週次モニタリング用の新しいスプレッドシートを作成し、IDをScript Propertiesに保存する
 * 初回のみ実行する
 */
function createMonitoringSheet() {
  const ss = SpreadsheetApp.create('SN+ AI記事 記事タイプ別 週次モニタリング');

  // デフォルトシートをリネーム
  ss.getSheets()[0].setName('週次タイプ別サマリー');
  ss.insertSheet('週次推移');

  PropertiesService.getScriptProperties().setProperty('MONITOR_SHEET_ID', ss.getId());

  Logger.log('スプレッドシートを作成しました');
  Logger.log(`URL: ${ss.getUrl()}`);
  Logger.log(`ID: ${ss.getId()}`);
  Logger.log('Script Properties の MONITOR_SHEET_ID に保存しました');
}

/**
 * 2026-W25（2026-06-15〜2026-06-21）の集計済みデータをシートに直接書き込む
 * Redashにアクセスできない場合の手動実行用
 */
function writeW25ManualData() {
  const startDate = '2026-06-15';
  const endDate   = '2026-06-21';
  const weekLabel = '2026-W25';

  // 集計済みデータ（Redash CSV手動処理済み）
  const agg = {
    howto:  { count: 39,  ratio: 13.3, totalCv: 116.0, avgCv: 2.97, cvRate: 38.5 },
    column: { count: 235, ratio: 80.2, totalCv: 236.0, avgCv: 1.0,  cvRate: 34.5 },
    news:   { count: 19,  ratio: 6.5,  totalCv: 31.0,  avgCv: 1.63, cvRate: 42.1 },
    total:  { count: 293, totalCv: 383.0, avgCv: 1.31, zeroConvRate: 64.5 },
  };

  const sheetId = PropertiesService.getScriptProperties().getProperty('MONITOR_SHEET_ID')
    || '1PrSbEQh7r7wm8PXIeBAE-_-5tuN7UMHt97ATiDT2bOs';
  const ss = SpreadsheetApp.openById(sheetId);

  writeWeeklySummary_(ss, weekLabel, startDate, endDate, agg);
  writeWeeklyTrend_(ss, weekLabel, startDate, endDate, agg);

  // 詳細シートはCSVデータが必要なため writeW25ManualData では作成しない
  // 詳細シートも作成したい場合は runWeeklyReportFromCsv() を使用
  Logger.log('2026-W25 データをシートに書き込みました');
  Logger.log(`シートURL: ${ss.getUrl()}`);
  Logger.log('\n=== Slackメッセージプレビュー ===\n' + buildSlackMessage_(weekLabel, agg));
}

// ─── トリガー設定 ────────────────────────────────────────────────────────────

/**
 * 毎週月曜日 午前10時（JST）にトリガーを設定する
 * 一度だけ実行すればよい
 */
function setupTrigger() {
  // 既存の同名トリガーを削除して重複を防ぐ
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'runWeeklyReport')
    .forEach(t => ScriptApp.deleteTrigger(t));

  ScriptApp.newTrigger('runWeeklyReport')
    .timeBased()
    .onWeekDay(ScriptApp.WeekDay.MONDAY)
    .atHour(10)
    .create();

  Logger.log('トリガー設定完了: 毎週月曜日 午前10時に runWeeklyReport() が実行されます');
}

const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');
const os = require('os');
const config = require('../config');
const { fetchAll, uploadAttachment } = require('../lib/airtable');
const { getTargetPeriod } = require('../lib/period');

const SN_FOOTER = {
  companyName: 'スマートニュース株式会社',
  registrationNumber: 'T7011001090345',
  contactEmail: 'jp-media-support@smartnews.com',
};

function formatIssueDate(isoDate) {
  const [y, m, d] = isoDate.split('-').map(Number);
  return `${y}/${m}/${d}`;
}

function yen(n) {
  return Number(n).toLocaleString('ja-JP');
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function buildHtml(record, mediaRows) {
  const f = record.fields;
  const publisherName = f.publisher_name?.[0] || '';
  const invoiceNumber = f.invoice_number?.[0] || '';
  const accountName = (f['account_name (from company)']?.[0] || '').trim();
  const bankAccount = f.bank_account?.[0] || '';
  const monthRange = f['対象年月']?.[0] || '';
  const subtotal = f.total_amount_of_pay_tax_excluded ?? 0;
  const tax = f.tax_tmp ?? 0;
  const total = f.total_amount_of_pay_tax_included ?? 0;

  const rows = mediaRows
    .map(
      (m) => `
      <tr>
        <td>${escapeHtml(monthRange)}</td>
        <td>${escapeHtml(m.fields.media_name || '')}</td>
        <td class="num">${yen(m.fields.article_cnt ?? 0)}</td>
        <td class="num">${yen(m.fields.article_unit_price ?? 0)}</td>
        <td class="num">${yen(m.fields.total_payment ?? 0)}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  @page { size: A4; margin: 0; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body {
    font-family: "Hiragino Kaku Gothic ProN", "Hiragino Sans", "Yu Gothic", sans-serif;
    font-size: 11px;
    color: #111;
    padding: 48px 56px;
  }
  .header-row { display: flex; justify-content: space-between; align-items: flex-start; }
  .title { font-size: 20px; font-weight: bold; border-bottom: 2px solid #000; display: inline-block; padding-bottom: 6px; }
  .report-meta { text-align: right; font-size: 11px; line-height: 1.8; white-space: nowrap; }
  .company-block { margin-top: 18px; margin-bottom: 20px; }
  .company-name { font-size: 16px; font-weight: bold; margin-bottom: 8px; }
  .company-sub-row { display: flex; justify-content: space-between; align-items: baseline; }
  .invoice-number { font-size: 10px; }
  .onchu { font-size: 13px; }
  .amount-block {
    border-bottom: 1px solid #000; padding-bottom: 14px; margin-bottom: 20px;
    display: flex; align-items: baseline; gap: 24px;
  }
  .amount-label { font-size: 12px; }
  .amount-value { font-size: 24px; font-weight: bold; }
  .amount-note { font-size: 11px; }
  table.items { width: 100%; border-collapse: collapse; margin-bottom: 56px; font-size: 10px; }
  table.items th, table.items td { border: 1px solid #000; padding: 6px 10px; text-align: left; }
  table.items td.num, table.items th.num { text-align: right; }
  .mid-section { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px; }
  .bank-info { font-size: 10px; }
  table.summary { border-collapse: collapse; font-size: 10px; }
  table.summary td { border: 1px solid #000; padding: 4px 12px; }
  table.summary td.value { text-align: right; min-width: 80px; }
  .account-name { font-size: 10px; margin: 10px 0 22px; margin-left: 150px; }
  .notes { border-left: 2px solid #000; padding-left: 14px; font-size: 9.5px; line-height: 1.9; }
  .notes p { margin-bottom: 8px; }
  .deadline { margin-top: 18px; font-size: 10px; }
  .footer { text-align: right; font-size: 10px; margin-top: 36px; line-height: 1.7; }
</style>
</head>
<body>
  <div class="header-row">
    <div class="title">支払通知書</div>
    <div class="report-meta">
      <div>Report ID： ${escapeHtml(f.payment_report_id || '')}</div>
      <div>発行日： ${escapeHtml(formatIssueDate(f.issue_date))}</div>
    </div>
  </div>

  <div class="company-block">
    <div class="company-name">${escapeHtml(publisherName)}</div>
    <div class="company-sub-row">
      <div class="invoice-number">登録番号： ${escapeHtml(invoiceNumber)}</div>
      <div class="onchu">御中</div>
    </div>
  </div>

  <div class="amount-block">
    <div class="amount-label">コンテンツ掲載料</div>
    <div class="amount-value">${yen(total)}</div>
    <div class="amount-note">（税込）</div>
  </div>

  <table class="items">
    <thead>
      <tr>
        <th>対象年月</th>
        <th>サイト名</th>
        <th class="num">掲載数</th>
        <th class="num">単価</th>
        <th class="num">掲載料（税抜）</th>
      </tr>
    </thead>
    <tbody>
      ${rows}
    </tbody>
  </table>

  <div class="mid-section">
    <div class="bank-info">振込先口座情報： ${escapeHtml(bankAccount)}</div>
    <table class="summary">
      <tr><td>小計（税抜）</td><td class="value">${yen(subtotal)}</td></tr>
      <tr><td>消費税（10%）</td><td class="value">${yen(tax)}</td></tr>
      <tr><td>合計</td><td class="value">${yen(total)}</td></tr>
    </table>
  </div>
  <div class="account-name">口座名義：${escapeHtml(accountName)}</div>

  <div class="notes">
    <p>「SmartNews+」コンテンツ掲載料としてのお支払額をご報告申し上げます。</p>
    <p>※送付後1週間以内に記載内容に誤りのある旨のご連絡を頂かない場合には、記載内容の通りのご確認があったものとみなします。</p>
    <p>※なお、「SmartNews+」コンテンツ掲載料において、システム障害や不正行為等により費用の算定に修正が生じた場合には、その後のお支払いにおいて、当該修正を反映した調整後の金額をお支払いしております。</p>
    <p>※ 弊社システムの仕様上、記事の新規掲載日時はUTC（協定世界時）にて集計を行っております。JST（日本標準時）表記であるCMS上の記事公開日時と時差があるため、本数に一部齟齬が発生する場合がございます。</p>
  </div>

  <div class="deadline">支払期日： ${escapeHtml(f.payment_deadline || '')}</div>

  <div class="footer">
    <div>${SN_FOOTER.companyName}</div>
    <div>登録番号：${SN_FOOTER.registrationNumber}</div>
    <div>問合せ先：${SN_FOOTER.contactEmail}</div>
  </div>
</body>
</html>`;
}

async function generateOne(browser, record, mediaRows, outPath) {
  const page = await browser.newPage();
  try {
    const html = buildHtml(record, mediaRows);
    await page.setContent(html, { waitUntil: 'load' });
    await page.pdf({ path: outPath, format: 'A4', printBackground: true, margin: { top: 0, bottom: 0, left: 0, right: 0 } });
  } finally {
    await page.close();
  }
}

async function step5GenerateInvoicePdfs(targetMonth, { outDir, upload = false, uploadField = 'send_file' } = {}) {
  const period = getTargetPeriod(targetMonth);
  const month = `${period.year}-${String(period.month).padStart(2, '0')}`;
  console.log(`=== Step 5: 支払通知書PDFの直接生成 (${month}) ===`);

  const records = await fetchAll(config.AIRTABLE_TABLE_PAYMENT_BY_PUBLISHER, {
    filterByFormula: `{month} = '${month}'`,
  });
  console.log(`対象レコード数: ${records.length}`);

  const allMedia = await fetchAll(config.AIRTABLE_TABLE_PAYMENT_BY_MEDIA, {
    filterByFormula: `{MONTH} = '${month}'`,
  });
  const mediaByPublisherRecordId = new Map();
  for (const m of allMedia) {
    for (const pubId of m.fields.payment_by_publisher || []) {
      if (!mediaByPublisherRecordId.has(pubId)) mediaByPublisherRecordId.set(pubId, []);
      mediaByPublisherRecordId.get(pubId).push(m);
    }
  }

  const dir = outDir || fs.mkdtempSync(path.join(os.tmpdir(), 'invoice-pdf-'));
  fs.mkdirSync(dir, { recursive: true });

  const browser = await chromium.launch();
  const results = [];
  try {
    for (const record of records) {
      const paymentReportId = record.fields.payment_report_id;
      const mediaRows = mediaByPublisherRecordId.get(record.id) || [];
      if (mediaRows.length === 0) {
        console.error(`✗ ${paymentReportId || record.id}: payment_by_media の行が見つかりません`);
        continue;
      }
      const outPath = path.join(dir, `${paymentReportId}.pdf`);
      await generateOne(browser, record, mediaRows, outPath);
      console.log(`✓ ${paymentReportId} を生成しました (${outPath})`);

      if (upload) {
        const existing = record.fields[uploadField];
        if (existing && existing.length > 0) {
          console.log(`  - ${uploadField} は既に添付ファイルがあるためアップロードをスキップしました（重複防止）`);
        } else {
          const filename = `${paymentReportId}.pdf`;
          await uploadAttachment(record.id, uploadField, fs.readFileSync(outPath), filename, 'application/pdf');
          console.log(`  - ${uploadField} へアップロード完了`);
        }
      }

      results.push({ recordId: record.id, paymentReportId, outPath });
    }
  } finally {
    await browser.close();
  }

  console.log('');
  console.log(`=== Step 5 完了: ${results.length}/${records.length} 件生成 (出力先: ${dir}) ===`);
  return { results, dir };
}

if (require.main === module) {
  const args = process.argv.slice(2).filter((a) => a !== '--upload');
  const upload = process.argv.includes('--upload');
  const targetMonth = args[0];
  const outDir = args[1];
  step5GenerateInvoicePdfs(targetMonth, { outDir, upload }).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { step5GenerateInvoicePdfs, buildHtml };

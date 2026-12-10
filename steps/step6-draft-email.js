const config = require('../config');
const { fetchAll } = require('../lib/airtable');
const { findExistingDraftByFilename, createDraft } = require('../lib/gmail');
const { getTargetPeriod } = require('../lib/period');

function buildBody({ monthJapanese, totalAmount }) {
  return `ご担当者様

お世話になっております。スマートニュース　メディアリレーション事務局です。

${monthJapanese}分の「SmartNews+」コンテンツ掲載料についてご報告申し上げます。

================================

・総額（税込）： ${totalAmount} 円

================================

内訳等の詳細は添付レポート内でご参照ください。

▼コンテンツ掲載料のお支払についてのご案内
弊社からのコンテンツ掲載料のお支払につきましては、下記の流れとなります。

・毎月7日までに、従来の「コンテンツ掲載レポート」に代わり、記事本数および単価を記載した「支払通知書」を当社より貴社へ送付いたします。

・弊社側で通知書をベースにお支払処理を実施

※ 貴社においては、請求書をご発行いただく必要はございません。
※ 当社は、支払通知書に記載された金額に基づき、掲載料をお支払いいたします。
※ お支払タイミング（支払サイト）については変更なく、従来どおり 翌々月末払い とさせていただきます。（例）2月分の掲載料 → 4月末にお支払い
※ 万が一、支払通知書の内容に誤りやご不明点がございましたら、お手数ではございますが、その旨をご連絡ください。内容に修正が必要な場合は、翌月以降の支払にて調整を行わせていただきます。

今後、毎月のコンテンツ掲載料のご報告メールの送付先として
追加したい宛先があれば、本メール返信にてお知らせください。

どうぞよろしくお願い申し上げます。

スマートニュース株式会社
メディアリレーション事務局

▼お問い合わせフォーム
https://publishers.smartnews.com/hc/ja/requests/new

▼SmartNews媒体運営者向けサポートサイト
https://publishers.smartnews.com/

▼SmartNews
https://www.smartnews.com/
`;
}

async function step6DraftEmails(targetMonth) {
  const period = getTargetPeriod(targetMonth);
  const month = `${period.year}-${String(period.month).padStart(2, '0')}`;
  console.log(`=== Step 6: send_report = ready to send の支払通知書メール下書き作成 (${month}) ===`);

  // 対象月は限定する（send_reportは過去月の古い値がリセットされずに残っていることがあるため、
  // 直近以外の月を無差別に対象にすると過去分の下書きが誤って一括作成されてしまう）
  const records = await fetchAll(config.AIRTABLE_TABLE_PAYMENT_BY_PUBLISHER, {
    filterByFormula: `AND({send_report} = 'ready to send', {month} = '${month}')`,
  });
  console.log(`対象レコード数: ${records.length}`);

  let created = 0;
  let skipped = 0;

  for (const record of records) {
    const f = record.fields;
    const paymentReportId = f.payment_report_id;
    const to = [...new Set(f.for_contetns_report_email || [])];
    const attachments = f.send_file || f.send_file_auto || [];

    if (to.length === 0) {
      console.error(`✗ ${paymentReportId}: 送付先メールアドレスが見つかりません（for_contetns_report_email が空）`);
      continue;
    }
    if (attachments.length === 0) {
      console.error(`✗ ${paymentReportId}: send_file / send_file_auto にPDFがありません`);
      continue;
    }

    const filename = `${paymentReportId}.pdf`;
    const alreadyDrafted = await findExistingDraftByFilename(filename);
    if (alreadyDrafted) {
      console.log(`- ${paymentReportId}: 既に下書きがあるためスキップ（重複防止）`);
      skipped += 1;
      continue;
    }

    const pdfRes = await fetch(attachments[0].url);
    if (!pdfRes.ok) {
      console.error(`✗ ${paymentReportId}: PDF添付のダウンロードに失敗 (${pdfRes.status})`);
      continue;
    }
    const pdfBuffer = Buffer.from(await pdfRes.arrayBuffer());

    const monthJapanese = f.month_japanese || '';
    const totalAmount = f.total_amount_of_pay_tax_included ?? 0;
    const subject = `【スマートニュース】${monthJapanese}分「SmartNews+」コンテンツ掲載料のご報告`;
    const bodyText = buildBody({ monthJapanese, totalAmount });

    await createDraft({
      to,
      subject,
      bodyText,
      attachment: { filename, content: pdfBuffer },
    });
    console.log(`✓ ${paymentReportId}: 下書きを作成しました（宛先: ${to.join(', ')}）`);
    created += 1;
  }

  console.log('');
  console.log(`=== Step 6 完了: ${created}件作成 / ${skipped}件スキップ（対象 ${records.length}件） ===`);
  return { created, skipped, total: records.length };
}

if (require.main === module) {
  const targetMonth = process.argv[2];
  step6DraftEmails(targetMonth).catch((err) => {
    console.error(err);
    process.exit(1);
  });
}

module.exports = { step6DraftEmails, buildBody };

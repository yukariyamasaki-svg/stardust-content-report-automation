// targetMonth 省略時は前月を対象にする（GAS版 Step2/Step3 と同じ挙動）
function getTargetPeriod(targetMonth) {
  let year;
  let month;

  if (targetMonth) {
    [year, month] = targetMonth.split('-').map(Number);
  } else {
    const now = new Date();
    year = now.getFullYear();
    month = now.getMonth(); // 0-indexed なので前月になる
    if (month === 0) {
      year -= 1;
      month = 12;
    }
  }

  const start = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDay = new Date(year, month, 0).getDate();
  const end = `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;

  return { start, end, year, month };
}

module.exports = { getTargetPeriod };

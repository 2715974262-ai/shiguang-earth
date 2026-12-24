function travelYear(date) {
  return /^\d{4}-\d{2}/.test(date || '') ? date.slice(0,4) : '';
}

function isExactTravelDay(date) {
  if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date || '')) return false;
  const parsed = new Date(date + 'T00:00:00Z');
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0,10) === date;
}

function displayTravelDate(date) {
  if (!date) return '日期不详';
  if (isExactTravelDay(date)) return date.replaceAll('-',' / ');
  const [year,month] = date.split('-');
  return year + ' 年 ' + Number(month) + ' 月';
}

function compareTravelRecords(a,b,newestFirst = false) {
  if (!a.date || !b.date) return Number(Boolean(b.date)) - Number(Boolean(a.date));
  return newestFirst ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date);
}
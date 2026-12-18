// Xử lý ngày tháng: dữ liệu Excel hiện tại có nhiều định dạng
// (số serial Excel 46113, dd/mm/yyyy, d/m/yyyy, 22/011/2023, 22/09./2021 ...)

function pad(n) { return String(n).padStart(2, '0'); }

function isValidYMD(y, m, d) {
  if (!(y >= 1900 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function fromExcelSerial(n) {
  // Excel: 1 = 1900-01-01 (có lỗi năm nhuận 1900) -> mốc 1899-12-30
  const ms = Math.round((n - 25569) * 86400000);
  const dt = new Date(ms);
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/**
 * Chuẩn hoá ngày về yyyy-mm-dd.
 * Trả về { value, ok, fixed, raw }  - fixed=true nếu phải sửa định dạng (vd 22/011/2023)
 */
function parseDate(input) {
  if (input === null || input === undefined || input === '') return { value: null, ok: true, raw: '' };
  if (input instanceof Date && !isNaN(input)) {
    return { value: `${input.getUTCFullYear()}-${pad(input.getUTCMonth() + 1)}-${pad(input.getUTCDate())}`, ok: true, raw: input.toISOString() };
  }
  const raw = String(input).trim();
  if (/^\d{5}(\.\d+)?$/.test(raw)) {
    const n = parseFloat(raw);
    if (n > 1 && n < 80000) return { value: fromExcelSerial(Math.floor(n)), ok: true, raw, serial: true };
  }
  let m = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m && isValidYMD(+m[1], +m[2], +m[3])) return { value: `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`, ok: true, raw };
  // dd/mm/yyyy, d-m-yyyy, dd.mm.yyyy, có ký tự thừa
  m = raw.match(/^(\d{1,2})\D{1,3}(\d{1,3})\D{1,3}(\d{4})$/);
  if (m) {
    const d = +m[1], mo = +m[2], y = +m[3];
    if (isValidYMD(y, mo, d)) {
      const canonical = `${pad(d)}/${pad(mo)}/${y}`;
      return { value: `${y}-${pad(mo)}-${pad(d)}`, ok: true, raw, fixed: canonical !== raw };
    }
  }
  // ddmmyyyy (trong mã QR CCCD)
  m = raw.match(/^(\d{2})(\d{2})(\d{4})$/);
  if (m && isValidYMD(+m[3], +m[2], +m[1])) return { value: `${m[3]}-${m[2]}-${m[1]}`, ok: true, raw };
  // Chỉ có năm
  m = raw.match(/^(\d{4})$/);
  if (m && +m[1] > 1900 && +m[1] < 2100) return { value: null, ok: false, raw, yearOnly: +m[1] };
  return { value: null, ok: false, raw };
}

function toVN(ymd) {
  if (!ymd) return '';
  const m = String(ymd).match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(ymd);
}

function monthOf(ymd) { return ymd ? String(ymd).slice(0, 7) : null; }

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function addYears(ymd, years) {
  const [y, m, d] = ymd.split('-').map(Number);
  let ny = y + years, nd = d;
  // 29/02 -> 28/02 nếu năm đích không nhuận
  if (m === 2 && d === 29 && !isValidYMD(ny, 2, 29)) nd = 28;
  return `${ny}-${pad(m)}-${pad(nd)}`;
}
function addDays(ymd, days) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}
function diffDays(a, b) {
  const pa = a.split('-').map(Number), pb = b.split('-').map(Number);
  return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86400000);
}
// Tuổi tròn tại một ngày
function ageAt(dob, at) {
  const [y1, m1, d1] = dob.split('-').map(Number);
  const [y2, m2, d2] = at.split('-').map(Number);
  let age = y2 - y1;
  if (m2 < m1 || (m2 === m1 && d2 < d1)) age--;
  return age;
}
function monthEnd(ym) {
  const [y, m] = ym.split('-').map(Number);
  return `${ym}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
}

module.exports = { parseDate, toVN, monthOf, today, addYears, addDays, diffDays, ageAt, monthEnd, fromExcelSerial, isValidYMD, pad };

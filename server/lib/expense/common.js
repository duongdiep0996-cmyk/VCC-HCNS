// Tiện ích dùng chung của phân hệ chi phí hành chính: tiền tệ, mã phiếu, kỳ, lịch sử duyệt, nhật ký trước/sau
const db = require('../../db');
const D = require('../dates');
const { audit } = require('../auth');

class BizError extends Error { constructor(m, s = 400, extra) { super(m); this.status = s; Object.assign(this, extra); } }

// ---------- TIỀN TỆ: số nguyên đồng, không số thực ----------
// Nhận 1000000 | "1.000.000" | "1,000,000" | "1 000 000". Từ chối số lẻ, số âm, chữ.
function money(v, { label = 'Số tiền', allowZero = false, required = true } = {}) {
  if (v === null || v === undefined || v === '') {
    if (required) throw new BizError(`${label}: chưa nhập.`);
    return null;
  }
  let n;
  if (typeof v === 'number') n = v;
  else {
    const s = String(v).trim().replace(/[\s.,_](?=\d{3}(\D|$))/g, '').replace(/đ$/i, '').trim();
    if (!/^-?\d+$/.test(s)) throw new BizError(`${label} không hợp lệ: "${v}".`);
    n = Number(s);
  }
  if (!Number.isSafeInteger(n)) throw new BizError(`${label} phải là số nguyên đồng (không có phần lẻ): ${v}.`);
  if (n < 0) throw new BizError(`${label} không được âm.`);
  if (n === 0 && !allowZero) throw new BizError(`${label} phải lớn hơn 0.`);
  return n;
}
const sum = (arr, f = x => x) => arr.reduce((s, x) => s + (Number(f(x)) || 0), 0);
const fmt = n => Number(n || 0).toLocaleString('vi-VN');

function ymd(v, label, required = false) {
  if (v === null || v === undefined || v === '') {
    if (required) throw new BizError(`${label}: chưa nhập.`);
    return null;
  }
  const p = D.parseDate(v);
  if (!p.ok || !p.value) throw new BizError(`${label} không hợp lệ: ${v}.`);
  return p.value;
}

// ---------- MÃ PHIẾU (bộ đếm chỉ tăng, theo tiền tố) ----------
function nextCode(prefix, digits = 3) {
  const name = `exp:${prefix}`;
  db.run('INSERT OR IGNORE INTO sequences(name,value) VALUES(?,0)', [name]);
  for (;;) {
    db.run('UPDATE sequences SET value=value+1 WHERE name=?', [name]);
    const v = db.one('SELECT value FROM sequences WHERE name=?', [name]).value;
    const code = `${prefix}${String(v).padStart(digits, '0')}`;
    // Mã có thể đã được người dùng tự đặt trùng: bỏ qua số đó
    if (!db.one('SELECT 1 FROM advance_vouchers WHERE code=? UNION ALL SELECT 1 FROM settlement_vouchers WHERE code=? UNION ALL SELECT 1 FROM cash_fund_txns WHERE code=?', [code, code, code])) return code;
  }
}

// ---------- KỲ QUẢN LÝ ----------
const PERIOD_STATUS = { open: 'Đang lập', pending: 'Chờ duyệt', approved: 'Đã duyệt', locked: 'Đã khoá' };
function getPeriod(id) {
  const p = db.one('SELECT * FROM mgmt_periods WHERE id=?', [+id]);
  if (!p) throw new BizError('Không tìm thấy kỳ quản lý.', 404);
  return p;
}
// Kỳ còn cho phép lập / sửa phiếu: Đang lập hoặc Chờ duyệt. Đã duyệt / Đã khoá phải mở lại kỳ trước.
function assertPeriodWritable(periodOrId, what = 'ghi nhận nghiệp vụ') {
  const p = typeof periodOrId === 'object' ? periodOrId : getPeriod(periodOrId);
  if (p.status === 'locked') throw new BizError(`Kỳ ${p.name} đã khoá – không thể ${what}. Cần người có quyền mở khoá kỳ.`, 409);
  if (p.status === 'approved') throw new BizError(`Kỳ ${p.name} đã duyệt – không thể ${what}. Cần mở lại kỳ trước.`, 409);
  return p;
}
function periodOfDate(date) {
  return db.one('SELECT * FROM mgmt_periods WHERE start_date<=? AND end_date>=? ORDER BY start_date DESC LIMIT 1', [date, date]) || null;
}

// ---------- LỊCH SỬ PHÊ DUYỆT + NHẬT KÝ ----------
function history(req, entity, entityId, action, fromStatus, toStatus, note) {
  db.run('INSERT INTO approval_history(entity,entity_id,action,from_status,to_status,note,user_id,username) VALUES(?,?,?,?,?,?,?,?)',
    [entity, entityId, action, fromStatus ?? null, toStatus ?? null, note ?? null, req?.user?.id ?? null, req?.user?.username ?? null]);
}
function getHistory(entity, entityId) {
  return db.all('SELECT h.*, u.full_name user_name FROM approval_history h LEFT JOIN users u ON u.id=h.user_id WHERE h.entity=? AND h.entity_id=? ORDER BY h.id', [entity, entityId]);
}
// Nhật ký thao tác kèm nội dung trước / sau khi thay đổi
function auditChange(req, action, entity, id, before, after, extra) {
  audit(req, action, entity, id, JSON.stringify({ before: before ?? null, after: after ?? null, ...(extra || {}) }));
}
const now = () => new Date().toLocaleString('sv-SE').replace('T', ' ');

function requireReason(reason, what = 'thao tác') {
  const r = String(reason || '').trim();
  if (r.length < 3) throw new BizError(`Cần nhập lý do ${what}.`);
  return r;
}

module.exports = { BizError, money, sum, fmt, ymd, nextCode, PERIOD_STATUS, getPeriod, assertPeriodWritable, periodOfDate, history, getHistory, auditChange, now, requireReason };

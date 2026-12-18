// QUỸ TIỀN MẶT: ghi sổ thu – chi, số dư theo ngày / kỳ, chuyển quỹ, kiểm soát số dư âm.
// Số dư KHÔNG lưu sẵn: luôn tính = số dư ban đầu + Σ(thu) − Σ(chi) của các giao dịch còn hiệu lực
// → số dư cuối kỳ này tự động là số dư đầu kỳ sau, không thể lệch.
const crypto = require('node:crypto');
const db = require('../../db');
const { BizError, money, ymd, nextCode, assertPeriodWritable, periodOfDate, history, auditChange, requireReason, fmt } = require('./common');

// group: deposit (tạm ứng / nạp quỹ) | in (thu khác) | out (chi) | transfer_out (chuyển ra) | transfer_in (chuyển vào)
const KINDS = {
  deposit: { name: 'Nạp quỹ / tạm ứng vào quỹ', dir: 1, group: 'deposit', manual: true },
  receipt: { name: 'Thu khác', dir: 1, group: 'in', manual: true },
  expense: { name: 'Chi từ quỹ', dir: -1, group: 'out', manual: true },
  adjust_in: { name: 'Điều chỉnh tăng', dir: 1, group: 'in', manual: true, reason: true },
  adjust_out: { name: 'Điều chỉnh giảm', dir: -1, group: 'out', manual: true, reason: true },
  advance_out: { name: 'Xuất tiền tạm ứng', dir: -1, group: 'out' },
  advance_return: { name: 'Thu hồi tiền tạm ứng thừa', dir: 1, group: 'in' },
  advance_topup: { name: 'Chi bổ sung (chi vượt tạm ứng)', dir: -1, group: 'out' },
  reimburse: { name: 'Chi hoàn lại người thanh toán', dir: -1, group: 'out' },
  transfer_out: { name: 'Chuyển sang quỹ khác', dir: -1, group: 'transfer_out' },
  transfer_in: { name: 'Nhận từ quỹ khác', dir: 1, group: 'transfer_in' },
};

function getFund(id) {
  const f = db.one('SELECT * FROM cash_funds WHERE id=?', [+id]);
  if (!f) throw new BizError('Không tìm thấy quỹ.', 404);
  return f;
}

// Số dư cuối ngày `date` (gồm giao dịch của ngày đó). date = null → số dư hiện tại.
function balanceAt(fundId, date) {
  const f = getFund(fundId);
  const r = db.one(`SELECT COALESCE(SUM(direction*amount),0) s FROM cash_fund_txns WHERE fund_id=? AND status='active'${date ? ' AND txn_date<=?' : ''}`, date ? [f.id, date] : [f.id]);
  return f.opening_balance + r.s;
}

// Số dư thấp nhất từ ngày `date` trở đi nếu thêm một khoản `delta` vào ngày đó (để phát hiện quỹ âm cả ở các ngày sau)
function minBalanceFrom(fundId, date, delta) {
  let bal = balanceAt(fundId, date) + delta;
  let min = bal;
  for (const t of db.all("SELECT txn_date, SUM(direction*amount) s FROM cash_fund_txns WHERE fund_id=? AND status='active' AND txn_date>? GROUP BY txn_date ORDER BY txn_date", [fundId, date])) {
    bal += t.s; if (bal < min) min = bal;
  }
  return min;
}

/**
 * Ghi một giao dịch quỹ. Dùng cho mọi nghiệp vụ (tạm ứng, hoàn ứng, nhập tay) để quy tắc chỉ nằm một chỗ.
 * confirmNegative: người dùng đã xác nhận vẫn ghi khi quỹ bị âm (ghi nhật ký cảnh báo).
 */
function postTxn(req, { fund_id, txn_date, kind, amount, description, counterparty, advance_id, settlement_id, settlement_line_id, counter_fund_id, transfer_group, confirmNegative }) {
  const k = KINDS[kind];
  if (!k) throw new BizError('Loại giao dịch quỹ không hợp lệ.');
  const f = getFund(fund_id);
  if (!f.active) throw new BizError(`Quỹ ${f.code} đã ngừng hoạt động.`);
  const date = ymd(txn_date, 'Ngày giao dịch', true);
  if (date < f.opening_date) throw new BizError(`Ngày giao dịch trước ngày số dư ban đầu của quỹ ${f.code} (${f.opening_date}).`);
  const amt = money(amount, { label: 'Số tiền giao dịch' });
  const period = periodOfDate(date);
  if (period) assertPeriodWritable(period, 'ghi sổ quỹ');
  let warning = null;
  if (k.dir < 0) {
    const min = minBalanceFrom(f.id, date, -amt);
    if (min < 0) {
      const msg = `Quỹ ${f.code} sẽ bị âm ${fmt(-min)} đ sau giao dịch này (số dư tại ngày ${date}: ${fmt(balanceAt(f.id, date))} đ).`;
      if (!confirmNegative) throw new BizError(msg + ' Xác nhận nếu vẫn ghi nhận.', 409, { code: 'NEGATIVE_FUND', negative: -min });
      warning = msg;
    }
  }
  const code = nextCode(`${k.dir > 0 ? 'PT' : 'PC'}-${f.code}-${date.slice(0, 4)}-`, 4);
  const id = db.insert('cash_fund_txns', {
    code, fund_id: f.id, txn_date: date, period_id: period?.id ?? null, kind, direction: k.dir, amount: amt,
    description: description || k.name, counterparty, advance_id, settlement_id, settlement_line_id, counter_fund_id, transfer_group,
    created_by: req?.user?.id,
  });
  history(req, 'fund_txn', id, 'create', null, 'active', warning);
  auditChange(req, 'FUND_TXN', 'cash_fund_txns', id, null, { code, fund: f.code, kind, amount: amt, date }, warning ? { warning } : undefined);
  return { id, code, warning };
}

// Huỷ giao dịch (không xoá): trạng thái cancelled + lý do. Giao dịch sinh từ phiếu chỉ huỷ qua phiếu (system=true).
function cancelTxn(req, id, reason, { system = false } = {}) {
  const t = db.one('SELECT * FROM cash_fund_txns WHERE id=?', [+id]);
  if (!t) throw new BizError('Không tìm thấy giao dịch quỹ.', 404);
  if (t.status !== 'active') throw new BizError('Giao dịch đã huỷ trước đó.');
  if (!system && (t.advance_id || t.settlement_id || t.settlement_line_id)) {
    throw new BizError('Giao dịch này sinh từ phiếu tạm ứng / hoàn ứng – hãy huỷ hoặc mở khoá trên phiếu đó.', 409);
  }
  const why = requireReason(reason, 'huỷ giao dịch quỹ');
  if (t.period_id) assertPeriodWritable(t.period_id, 'huỷ giao dịch quỹ');
  const run = () => {
    db.run("UPDATE cash_fund_txns SET status='cancelled', cancel_reason=?, cancelled_at=datetime('now','localtime'), cancelled_by=? WHERE id=?", [why, req?.user?.id, t.id]);
    history(req, 'fund_txn', t.id, 'cancel', 'active', 'cancelled', why);
    auditChange(req, 'FUND_TXN_CANCEL', 'cash_fund_txns', t.id, { status: 'active', amount: t.amount }, { status: 'cancelled' }, { reason: why });
    // Chuyển quỹ: huỷ cả vế còn lại
    if (t.transfer_group && !system) {
      for (const o of db.all("SELECT id FROM cash_fund_txns WHERE transfer_group=? AND id<>? AND status='active'", [t.transfer_group, t.id])) {
        db.run("UPDATE cash_fund_txns SET status='cancelled', cancel_reason=?, cancelled_at=datetime('now','localtime'), cancelled_by=? WHERE id=?", [why, req?.user?.id, o.id]);
        history(req, 'fund_txn', o.id, 'cancel', 'active', 'cancelled', why);
      }
    }
  };
  db.tx(run);
}

// Giao dịch nhập tay (nạp quỹ, thu khác, chi khác, điều chỉnh)
function manualTxn(req, b) {
  const k = KINDS[b.kind];
  if (!k || !k.manual) throw new BizError('Loại giao dịch không được nhập tay (giao dịch tạm ứng / hoàn ứng sinh từ phiếu).');
  if (k.reason) requireReason(b.description, 'điều chỉnh');
  return db.tx(() => postTxn(req, b));
}

// Chuyển tiền giữa hai quỹ: 2 vế cùng transfer_group, tổng tiền toàn bộ các quỹ không đổi
function transfer(req, { from_fund_id, to_fund_id, txn_date, amount, description, confirmNegative }) {
  if (+from_fund_id === +to_fund_id) throw new BizError('Quỹ chuyển và quỹ nhận phải khác nhau.');
  const a = getFund(from_fund_id), b = getFund(to_fund_id);
  const group = crypto.randomBytes(6).toString('hex');
  return db.tx(() => {
    const out = postTxn(req, { fund_id: a.id, txn_date, kind: 'transfer_out', amount, description: description || `Chuyển sang quỹ ${b.code}`, counter_fund_id: b.id, transfer_group: group, confirmNegative });
    const inn = postTxn(req, { fund_id: b.id, txn_date, kind: 'transfer_in', amount, description: description || `Nhận từ quỹ ${a.code}`, counter_fund_id: a.id, transfer_group: group });
    return { out, in: inn, warning: out.warning };
  });
}

/** Tổng hợp một quỹ trong khoảng ngày [from, to]: đầu kỳ, nạp, thu, chi, chuyển ra/vào, cuối kỳ. */
function summary(fundId, from, to) {
  const f = getFund(fundId);
  const opening = from ? balanceAt(f.id, prevDay(from)) : f.opening_balance;
  const where = ["fund_id=?", "status='active'"], p = [f.id];
  if (from) { where.push('txn_date>=?'); p.push(from); }
  if (to) { where.push('txn_date<=?'); p.push(to); }
  const g = { deposit: 0, in: 0, out: 0, transfer_out: 0, transfer_in: 0 };
  for (const r of db.all(`SELECT kind, SUM(amount) s FROM cash_fund_txns WHERE ${where.join(' AND ')} GROUP BY kind`, p)) g[KINDS[r.kind].group] += r.s;
  // Số dư cuối kỳ = Đầu kỳ + Tạm ứng/nạp quỹ + Các khoản thu quỹ − Các khoản chi quỹ − Các khoản chuyển ra
  const closing = opening + g.deposit + g.in + g.transfer_in - g.out - g.transfer_out;
  return { fund_id: f.id, code: f.code, name: f.name, opening, deposit: g.deposit, receipts: g.in + g.transfer_in, transfer_in: g.transfer_in, expenses: g.out, transfer_out: g.transfer_out, closing };
}
function prevDay(d) { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10); }

/** Sổ quỹ chi tiết: dòng số dư đầu, từng giao dịch (thu / chi / số dư luỹ kế), dòng cuối kỳ. */
function ledger(fundId, from, to, { includeCancelled = false } = {}) {
  const s = summary(fundId, from, to);
  const where = ['t.fund_id=?'], p = [fundId];
  if (!includeCancelled) where.push("t.status='active'");
  if (from) { where.push('t.txn_date>=?'); p.push(from); }
  if (to) { where.push('t.txn_date<=?'); p.push(to); }
  let bal = s.opening;
  const rows = db.all(`SELECT t.*, av.code advance_code, sv.code settlement_code, cf.code counter_fund_code, u.full_name created_by_name
    FROM cash_fund_txns t LEFT JOIN advance_vouchers av ON av.id=t.advance_id LEFT JOIN settlement_vouchers sv ON sv.id=t.settlement_id
    LEFT JOIN cash_funds cf ON cf.id=t.counter_fund_id LEFT JOIN users u ON u.id=t.created_by
    WHERE ${where.join(' AND ')} ORDER BY t.txn_date, t.id`, p).map(t => {
    if (t.status === 'active') bal += t.direction * t.amount;
    return { ...t, kind_name: KINDS[t.kind]?.name, receipt: t.direction > 0 ? t.amount : null, payment: t.direction < 0 ? t.amount : null, balance: t.status === 'active' ? bal : null };
  });
  return { summary: s, rows };
}

module.exports = { KINDS, getFund, balanceAt, postTxn, cancelTxn, manualTxn, transfer, summary, ledger, prevDay };

// ĐỐI CHIẾU VÀ CÂN ĐỐI TẠM ỨNG – HOÀN ỨNG (theo từng phiếu tạm ứng)
//
// Với mỗi mã chi phí:
//   Tạm ứng ban đầu (A)         – từ dòng phiếu tạm ứng (không bao giờ bị sửa để "ép" cân)
//   Chi thực tế (R)             – từ dòng phiếu hoàn ứng còn hiệu lực (nháp / chờ duyệt / đã duyệt)
//   Điều chuyển vào / ra        – từ reconciliation_transfers còn hiệu lực (KHÔNG phải dòng tiền)
//   Ngân sách sau điều chuyển B = A + vào − ra
//   Chênh lệch ban đầu         = R − A   (+ vượt / − còn dư)
//   Chênh lệch cuối F          = R − B   (> 0: còn thiếu, chưa được bù; < 0: còn thừa)
// Tổng điều chuyển vào = tổng điều chuyển ra → điều chuyển không làm đổi tổng tạm ứng, tổng chi, tổng tiền.
//
// Dòng tiền với người nhận tạm ứng (tách riêng khỏi cân đối chi phí):
//   Số dư tiền = Đã xuất tạm ứng − Đã chi từ tiền tạm ứng − Đã thu hồi + Đã chi bổ sung
//   > 0: người nhận phải hoàn trả; < 0: công ty phải chi bổ sung.
const db = require('../../db');
const C = require('./common');
const F = require('./funds');
const V = require('./vouchers');
const { BizError, money, sum } = C;

function compute(advanceId) {
  const adv = V.getAdvance(advanceId);
  const cats = new Map();
  const row = (id, code, name) => {
    if (!cats.has(id)) {
      const c = db.one('SELECT code, name, is_reserve FROM cost_categories WHERE id=?', [id]);
      cats.set(id, { category_id: id, code: code || c.code, name: name || c.name, is_reserve: c.is_reserve, advance: 0, actual: 0, actual_approved: 0, transfer_in: 0, transfer_out: 0 });
    }
    return cats.get(id);
  };
  for (const l of db.all('SELECT category_id, MIN(category_code) code, MIN(category_name) name, SUM(amount) s FROM advance_lines WHERE voucher_id=? GROUP BY category_id', [adv.id])) row(l.category_id, l.code, l.name).advance = l.s;
  for (const l of db.all(`SELECT l.category_id, MIN(l.category_code) code, MIN(l.category_name) name, SUM(l.amount) s, SUM(CASE WHEN v.status='approved' THEN l.amount ELSE 0 END) ap
      FROM settlement_lines l JOIN settlement_vouchers v ON v.id=l.voucher_id WHERE v.advance_id=? AND v.status<>'cancelled' GROUP BY l.category_id`, [adv.id])) {
    const r = row(l.category_id, l.code, l.name); r.actual = l.s; r.actual_approved = l.ap;
  }
  const transfers = db.all(`SELECT t.*, fc.code from_code, fc.name from_name, tc.code to_code, tc.name to_name, u.full_name created_by_name, cu.full_name cancelled_by_name
    FROM reconciliation_transfers t JOIN cost_categories fc ON fc.id=t.from_category_id JOIN cost_categories tc ON tc.id=t.to_category_id
    LEFT JOIN users u ON u.id=t.created_by LEFT JOIN users cu ON cu.id=t.cancelled_by WHERE t.advance_id=? ORDER BY t.id`, [adv.id]);
  for (const t of transfers.filter(x => x.status === 'active')) { row(t.from_category_id).transfer_out += t.amount; row(t.to_category_id).transfer_in += t.amount; }
  const rows = [...cats.values()].map(r => {
    const budget = r.advance + r.transfer_in - r.transfer_out;
    const final = r.actual - budget;
    return { ...r, budget, diff: r.actual - r.advance, net_transfer: r.transfer_in - r.transfer_out, final, surplus: final < 0 ? -final : 0, shortage: final > 0 ? final : 0 };
  }).sort((a, b) => a.is_reserve - b.is_reserve || a.code.localeCompare(b.code));

  const settlements = db.all(`SELECT v.id, v.code, v.status, v.settle_date, (SELECT COALESCE(SUM(amount),0) FROM settlement_lines WHERE voucher_id=v.id) total
    FROM settlement_vouchers v WHERE v.advance_id=? ORDER BY v.id`, [adv.id]);
  const paid = ['paid', 'settling', 'settled'].includes(adv.status) ? V.advTotal(adv.id) : 0;
  const cashLines = db.one(`SELECT COALESCE(SUM(l.amount),0) s FROM settlement_lines l JOIN settlement_vouchers v ON v.id=l.voucher_id
    WHERE v.advance_id=? AND v.status<>'cancelled' AND l.pay_method='advance'`, [adv.id]).s;
  const txSum = kind => db.one("SELECT COALESCE(SUM(amount),0) s FROM cash_fund_txns WHERE advance_id=? AND kind=? AND status='active'", [adv.id, kind]).s;
  const returned = txSum('advance_return'), topup = txSum('advance_topup');
  const cashBalance = paid - cashLines - returned + topup;

  const totals = {
    advance: sum(rows, r => r.advance), actual: sum(rows, r => r.actual), actual_approved: sum(rows, r => r.actual_approved),
    transfer: sum(transfers.filter(t => t.status === 'active'), t => t.amount),
    reserve_used: sum(transfers.filter(t => t.status === 'active' && t.source === 'reserve'), t => t.amount),
    surplus: sum(rows, r => r.surplus), shortage: sum(rows, r => r.shortage),
  };
  totals.diff = totals.actual - totals.advance;
  // balanced: đã cân đối, không chênh lệch | surplus: còn thừa (chờ hoàn trả) |
  // needs_transfer: còn mã thiếu nhưng có phần dư để bù | uncovered: vượt mà không còn nguồn bù
  const state = totals.shortage > 0 ? (suggest(rows).length ? 'needs_transfer' : 'uncovered') : totals.surplus > 0 ? 'surplus' : 'balanced';
  const closed = db.one("SELECT * FROM expense_reconciliations WHERE advance_id=? AND status='closed' ORDER BY id DESC LIMIT 1", [adv.id]) || null;
  return {
    advance: { ...adv, total: V.advTotal(adv.id) }, rows, totals, transfers, settlements, state, suggestions: suggest(rows), closed,
    cash: { paid, spent_from_advance: cashLines, returned, topup, balance: cashBalance, to_return: cashBalance > 0 ? cashBalance : 0, to_topup: cashBalance < 0 ? -cashBalance : 0 },
    pending_settlements: settlements.filter(s => ['draft', 'pending'].includes(s.status)).length,
  };
}

/**
 * Đề xuất điều chuyển để bù các mã còn thiếu:
 *  1) Lấy phần dư của các mã chi phí thông thường (dư nhiều trước);
 *  2) Sau đó mới dùng phần dư của chi phí dự phòng.
 * Không đề xuất vượt quá phần dư thực có → phần thiếu còn lại hiển thị là "vượt chưa được cấp bù".
 */
function suggest(rows) {
  const need = rows.filter(r => r.shortage > 0).map(r => ({ id: r.category_id, left: r.shortage })).sort((a, b) => b.left - a.left);
  const normal = rows.filter(r => r.surplus > 0 && !r.is_reserve).map(r => ({ id: r.category_id, left: r.surplus, source: 'normal' })).sort((a, b) => b.left - a.left);
  const reserve = rows.filter(r => r.surplus > 0 && r.is_reserve).map(r => ({ id: r.category_id, left: r.surplus, source: 'reserve' }));
  const out = [];
  for (const n of need) {
    for (const s of [...normal, ...reserve]) {
      if (!n.left) break;
      if (!s.left) continue;
      const amt = Math.min(n.left, s.left);
      out.push({ from_category_id: s.id, to_category_id: n.id, amount: amt, source: s.source });
      n.left -= amt; s.left -= amt;
    }
  }
  return out;
}

function assertOpen(adv) {
  if (adv.status === 'settled') throw new BizError(`Phiếu tạm ứng ${adv.code} đã chốt quyết toán – cần mở lại để điều chuyển.`, 409);
  if (!['paid', 'settling'].includes(adv.status)) throw new BizError(`Phiếu tạm ứng ${adv.code} đang "${V.ADV_STATUS[adv.status]}" – chưa thể đối chiếu.`, 409);
  C.assertPeriodWritable(adv.period_id, 'điều chuyển chi phí');
}

function insertTransfer(req, adv, t, reason, auto) {
  const id = db.insert('reconciliation_transfers', { advance_id: adv.id, period_id: adv.period_id, from_category_id: t.from_category_id, to_category_id: t.to_category_id, amount: t.amount, source: t.source, reason, auto: auto ? 1 : 0, created_by: req.user.id });
  C.history(req, 'reconciliation', adv.id, 'transfer', null, null, `#${id}: ${t.amount} từ ${t.from_category_id} sang ${t.to_category_id}`);
  C.auditChange(req, 'RECON_TRANSFER', 'reconciliation_transfers', id, null, { advance: adv.code, ...t, reason });
  return id;
}

/** Điều chuyển thủ công: chỉ lấy từ phần còn dư, chỉ bù cho phần còn thiếu; ưu tiên mã thường trước dự phòng. */
function addTransfer(req, advanceId, b) {
  return db.tx(() => {
    const adv = V.getAdvance(advanceId); assertOpen(adv);
    const reason = C.requireReason(b.reason, 'điều chuyển');
    const amount = money(b.amount, { label: 'Số tiền điều chuyển' });
    const { rows } = compute(adv.id);
    const from = rows.find(r => r.category_id === +b.from_category_id), to = rows.find(r => r.category_id === +b.to_category_id);
    if (!from || !to) throw new BizError('Mã chi phí chuyển / nhận không thuộc phiếu tạm ứng này.');
    if (from.category_id === to.category_id) throw new BizError('Mã chuyển và mã nhận phải khác nhau.');
    if (amount > from.surplus) throw new BizError(`Mã ${from.code} chỉ còn dư ${C.fmt(from.surplus)} đ.`, 409);
    if (amount > to.shortage) throw new BizError(`Mã ${to.code} chỉ còn thiếu ${C.fmt(to.shortage)} đ.`, 409);
    if (from.is_reserve && !b.allowReserveFirst) {
      const normal = rows.filter(r => !r.is_reserve && r.surplus > 0 && r.category_id !== to.category_id);
      if (normal.length) throw new BizError(`Còn phần dư ở mã chi phí thông thường (${normal.map(r => `${r.code}: ${C.fmt(r.surplus)} đ`).join(', ')}) – theo quy tắc phải dùng trước chi phí dự phòng.`, 409, { code: 'PRIORITY' });
    }
    const id = insertTransfer(req, adv, { from_category_id: from.category_id, to_category_id: to.category_id, amount, source: from.is_reserve ? 'reserve' : 'normal' }, reason + (from.is_reserve && b.allowReserveFirst ? ' [dùng dự phòng trước theo xác nhận]' : ''), false);
    return { id };
  });
}

/** Cân đối tự động theo thứ tự ưu tiên; ghi từng điều chuyển có lý do. */
function autoBalance(req, advanceId, reason) {
  return db.tx(() => {
    const adv = V.getAdvance(advanceId); assertOpen(adv);
    const why = String(reason || '').trim() || 'Cân đối tự động theo thứ tự ưu tiên (mã thường trước, dự phòng sau)';
    const list = compute(adv.id).suggestions;
    if (!list.length) throw new BizError('Không có mã chi phí nào cần và có thể bù trừ.', 409);
    return list.map(t => ({ id: insertTransfer(req, adv, t, why, true), ...t }));
  });
}

function cancelTransfer(req, transferId, reason) {
  return db.tx(() => {
    const t = db.one('SELECT * FROM reconciliation_transfers WHERE id=?', [+transferId]);
    if (!t) throw new BizError('Không tìm thấy điều chuyển.', 404);
    if (t.status !== 'active') throw new BizError('Điều chuyển đã huỷ trước đó.');
    const adv = V.getAdvance(t.advance_id); assertOpen(adv);
    const why = C.requireReason(reason, 'huỷ điều chuyển');
    db.run("UPDATE reconciliation_transfers SET status='cancelled', cancel_reason=?, cancelled_at=datetime('now','localtime'), cancelled_by=? WHERE id=?", [why, req.user.id, t.id]);
    C.history(req, 'reconciliation', adv.id, 'transfer_cancel', null, null, `#${t.id}: ${why}`);
    C.auditChange(req, 'RECON_TRANSFER_CANCEL', 'reconciliation_transfers', t.id, { status: 'active' }, { status: 'cancelled' }, { reason: why });
  });
}

/** Chốt quyết toán: mọi phiếu hoàn ứng đã duyệt; lưu ảnh chụp kết quả; phiếu tạm ứng → Đã hoàn ứng. */
function close(req, advanceId, note) {
  return db.tx(() => {
    const adv = V.getAdvance(advanceId);
    if (adv.status !== 'settling') throw new BizError(adv.status === 'paid' ? 'Phiếu tạm ứng chưa có phiếu hoàn ứng nào.' : `Phiếu tạm ứng đang "${V.ADV_STATUS[adv.status]}".`, 409);
    C.assertPeriodWritable(adv.period_id, 'chốt quyết toán');
    const r = compute(adv.id);
    if (r.pending_settlements) throw new BizError(`Còn ${r.pending_settlements} phiếu hoàn ứng chưa duyệt – duyệt hoặc huỷ trước khi chốt.`, 409);
    if (!r.settlements.some(s => s.status === 'approved')) throw new BizError('Chưa có phiếu hoàn ứng nào được duyệt.', 409);
    const id = db.insert('expense_reconciliations', {
      advance_id: adv.id, period_id: adv.period_id, total_advance: r.totals.advance, total_actual: r.totals.actual, total_transfer: r.totals.transfer,
      reserve_used: r.totals.reserve_used, surplus: r.totals.surplus, uncovered: r.totals.shortage, cash_balance: r.cash.balance,
      snapshot: JSON.stringify({ rows: r.rows, cash: r.cash, note }), closed_by: req.user.id,
    });
    db.update('advance_vouchers', adv.id, { status: 'settled', updated_by: req.user.id, updated_at: C.now() });
    C.history(req, 'advance', adv.id, 'close', 'settling', 'settled', note || `Chốt quyết toán #${id}`);
    C.auditChange(req, 'RECON_CLOSE', 'expense_reconciliations', id, null, { advance: adv.code, ...r.totals, cash: r.cash.balance });
    return { id, totals: r.totals, cash: r.cash };
  });
}

function reopen(req, advanceId, reason) {
  return db.tx(() => {
    const adv = V.getAdvance(advanceId);
    if (adv.status !== 'settled') throw new BizError('Phiếu tạm ứng chưa chốt quyết toán.', 409);
    C.assertPeriodWritable(adv.period_id, 'mở lại quyết toán');
    const why = C.requireReason(reason, 'mở lại quyết toán');
    db.run("UPDATE expense_reconciliations SET status='reopened', reopened_at=datetime('now','localtime'), reopened_by=?, reopen_reason=? WHERE advance_id=? AND status='closed'", [req.user.id, why, adv.id]);
    db.update('advance_vouchers', adv.id, { status: 'settling', updated_by: req.user.id, updated_at: C.now() });
    C.history(req, 'advance', adv.id, 'reopen', 'settled', 'settling', why);
    C.auditChange(req, 'RECON_REOPEN', 'advance_vouchers', adv.id, { status: 'settled' }, { status: 'settling' }, { reason: why });
  });
}

/** Thu hồi tiền thừa (return) hoặc chi bổ sung (topup) sau khi chốt – dòng tiền thật, ghi sổ quỹ. */
function cashSettle(req, advanceId, b) {
  return db.tx(() => {
    const adv = V.getAdvance(advanceId);
    if (adv.status !== 'settled') throw new BizError('Cần chốt quyết toán trước khi thu hồi / chi bổ sung.', 409);
    const r = compute(adv.id);
    const type = b.type;
    const limit = type === 'return' ? r.cash.to_return : type === 'topup' ? r.cash.to_topup : -1;
    if (limit < 0) throw new BizError('Loại xử lý không hợp lệ.');
    if (!limit) throw new BizError(type === 'return' ? 'Không còn tiền thừa phải thu hồi.' : 'Không còn khoản phải chi bổ sung.', 409);
    const amount = b.amount ? money(b.amount) : limit;
    if (amount > limit) throw new BizError(`Số tiền vượt mức phải ${type === 'return' ? 'thu hồi' : 'chi bổ sung'} (${C.fmt(limit)} đ).`, 409);
    if (!b.fund_id) throw new BizError('Chọn quỹ.');
    const recv = adv.receiver_staff_id && db.one('SELECT full_name FROM staff WHERE id=?', [adv.receiver_staff_id])?.full_name;
    const txn = F.postTxn(req, {
      fund_id: b.fund_id, txn_date: b.txn_date || C.now().slice(0, 10), kind: type === 'return' ? 'advance_return' : 'advance_topup', amount,
      description: `${type === 'return' ? 'Thu hồi tạm ứng thừa' : 'Chi bổ sung tạm ứng'} ${adv.code}`, counterparty: recv, advance_id: adv.id, confirmNegative: b.confirmNegative,
    });
    C.history(req, 'advance', adv.id, type, adv.status, adv.status, `${txn.code}: ${C.fmt(amount)} đ`);
    return { txn };
  });
}

module.exports = { compute, suggest, addTransfer, autoBalance, cancelTransfer, close, reopen, cashSettle };

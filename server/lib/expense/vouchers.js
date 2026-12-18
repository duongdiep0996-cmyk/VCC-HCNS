// PHIẾU TẠM ỨNG – PHIẾU HOÀN ỨNG – PHÂN BỔ PHÒNG BAN
//
// Dòng tiền (chỉ ghi MỘT lần vào sổ quỹ):
//  * Tạm ứng: xuất quỹ khi "Thanh toán" phiếu (advance_out). Hoàn ứng các dòng "Từ tiền tạm ứng" KHÔNG trừ quỹ nữa.
//  * Hoàn ứng dòng "Quỹ chi trực tiếp": ghi chi quỹ khi duyệt phiếu, gắn settlement_line_id (chỉ mục duy nhất chống trùng).
//  * Dòng "Người thanh toán tự chi" (phiếu không qua tạm ứng): quỹ chi khi "Hoàn tiền cho người thanh toán".
//  * Thừa / thiếu so với tạm ứng: thu hồi (advance_return) / chi bổ sung (advance_topup) – xem reconcile.js.
const db = require('../../db');
const C = require('./common');
const F = require('./funds');
const { BizError, money, sum, ymd } = C;

const ADV_STATUS = { draft: 'Nháp', pending: 'Chờ duyệt', approved: 'Đã duyệt', paid: 'Đã thanh toán', settling: 'Đang hoàn ứng', settled: 'Đã hoàn ứng', cancelled: 'Đã huỷ' };
const STL_STATUS = { draft: 'Nháp', pending: 'Chờ duyệt', approved: 'Đã duyệt', cancelled: 'Đã huỷ' };
const PAY_METHODS = { advance: 'Từ tiền tạm ứng', fund: 'Quỹ chi trực tiếp', bank: 'Chuyển khoản / nguồn khác', personal: 'Người thanh toán tự chi (chờ hoàn lại)' };

const staffId = (v, label) => {
  if (!v) return null;
  const s = db.one('SELECT id FROM staff WHERE id=?', [+v]);
  if (!s) throw new BizError(`${label}: không tìm thấy nhân sự.`);
  return s.id;
};
function companyId(v) {
  const c = db.one('SELECT id, active FROM companies WHERE id=?', [+v || 0]);
  if (!c) throw new BizError('Chưa chọn công ty hoặc công ty không tồn tại.');
  return c.id;
}
function category(id, { allowInactive = false } = {}) {
  const c = db.one('SELECT * FROM cost_categories WHERE id=?', [+id || 0]);
  if (!c) throw new BizError('Mã chi phí không tồn tại.');
  if (!c.active && !allowInactive) throw new BizError(`Mã chi phí ${c.code} đã ngừng sử dụng.`);
  return c;
}

// ======================= TẠM ỨNG =======================
function getAdvance(id) {
  const v = db.one('SELECT * FROM advance_vouchers WHERE id=?', [+id]);
  if (!v) throw new BizError('Không tìm thấy phiếu tạm ứng.', 404);
  return v;
}
const advTotal = id => db.one('SELECT COALESCE(SUM(amount),0) s FROM advance_lines WHERE voucher_id=?', [id]).s;

function normAdvanceLines(lines, prevCats = new Set()) {
  if (!Array.isArray(lines) || !lines.length) throw new BizError('Phiếu tạm ứng phải có ít nhất một dòng chi phí.');
  return lines.map((l, i) => {
    // Dòng giữ nguyên mã chi phí cũ (đã ngừng sử dụng sau khi lập) vẫn sửa được số tiền
    const c = category(l.category_id, { allowInactive: prevCats.has(+l.category_id) });
    return { line_no: i + 1, category_id: c.id, category_code: c.code, category_name: c.name, amount: money(l.amount, { label: `Dòng ${i + 1} – số tiền tạm ứng` }), description: l.description || null, note: l.note || null };
  });
}

function advanceHeader(b, cur = {}) {
  const period = C.getPeriod(b.period_id ?? cur.period_id);
  C.assertPeriodWritable(period, 'lập / sửa phiếu tạm ứng');
  return {
    company_id: companyId(b.company_id ?? cur.company_id),
    period_id: period.id,
    requester_staff_id: staffId(b.requester_staff_id !== undefined ? b.requester_staff_id : cur.requester_staff_id, 'Người đề nghị'),
    receiver_staff_id: staffId(b.receiver_staff_id !== undefined ? b.receiver_staff_id : cur.receiver_staff_id, 'Người nhận tiền'),
    voucher_date: ymd(b.voucher_date ?? cur.voucher_date ?? period.start_date, 'Ngày lập', true),
    pay_request_date: ymd(b.pay_request_date !== undefined ? b.pay_request_date : cur.pay_request_date, 'Ngày đề nghị thanh toán'),
    content: b.content !== undefined ? b.content : cur.content,
    note: b.note !== undefined ? b.note : cur.note,
  };
}

function assertCode(code, table, exceptId) {
  if (!code) return null;
  const c = String(code).trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9._/-]{1,39}$/.test(c)) throw new BizError('Mã phiếu chỉ gồm chữ, số và . _ / -');
  const dup = db.one(`SELECT id FROM ${table} WHERE code=? AND id<>?`, [c, exceptId || 0]);
  if (dup) throw new BizError(`Mã phiếu ${c} đã tồn tại.`, 409);
  return c;
}

function createAdvance(req, b) {
  return db.tx(() => {
    const head = advanceHeader(b);
    const lines = normAdvanceLines(b.lines);
    const p = C.getPeriod(head.period_id);
    const code = assertCode(b.code, 'advance_vouchers') || C.nextCode(`TU-${p.year}${String(p.month).padStart(2, '0')}-`);
    const id = db.insert('advance_vouchers', { ...head, code, status: 'draft', copied_from_id: b.copied_from_id || null, created_by: req.user.id });
    for (const l of lines) db.insert('advance_lines', { ...l, voucher_id: id });
    C.history(req, 'advance', id, 'create', null, 'draft', b.copied_from_id ? `Sao chép từ phiếu #${b.copied_from_id}` : null);
    C.auditChange(req, 'ADVANCE_CREATE', 'advance_vouchers', id, null, { code, ...head, lines });
    return { id, code };
  });
}

function updateAdvance(req, id, b) {
  return db.tx(() => {
    const v = getAdvance(id);
    if (v.status !== 'draft') throw new BizError(`Phiếu đang ở trạng thái "${ADV_STATUS[v.status]}" – chỉ sửa được phiếu nháp. Phiếu đã duyệt phải mở khoá trước.`, 409);
    C.assertPeriodWritable(v.period_id, 'sửa phiếu tạm ứng');
    const head = advanceHeader(b, v);
    const before = { ...v, lines: db.all('SELECT category_code, amount, description FROM advance_lines WHERE voucher_id=? ORDER BY line_no', [v.id]) };
    const prevCats = new Set(db.all('SELECT category_id FROM advance_lines WHERE voucher_id=?', [v.id]).map(x => x.category_id));
    const code = b.code && String(b.code).toUpperCase() !== v.code ? assertCode(b.code, 'advance_vouchers', v.id) : v.code;
    db.update('advance_vouchers', v.id, { ...head, code, updated_by: req.user.id, updated_at: C.now() });
    if (b.lines) {
      const lines = normAdvanceLines(b.lines, prevCats);
      db.run('DELETE FROM advance_lines WHERE voucher_id=?', [v.id]); // phiếu nháp chưa từng được duyệt / hoàn ứng
      for (const l of lines) db.insert('advance_lines', { ...l, voucher_id: v.id });
    }
    C.auditChange(req, 'ADVANCE_UPDATE', 'advance_vouchers', v.id, before, { ...head, code, lines: b.lines ? db.all('SELECT category_code, amount, description FROM advance_lines WHERE voucher_id=? ORDER BY line_no', [v.id]) : undefined });
    return { id: v.id };
  });
}

function setAdvStatus(req, v, to, action, note, extra = {}) {
  db.update('advance_vouchers', v.id, { status: to, updated_by: req.user.id, updated_at: C.now(), ...extra });
  C.history(req, 'advance', v.id, action, v.status, to, note);
  C.auditChange(req, 'ADVANCE_' + action.toUpperCase(), 'advance_vouchers', v.id, { status: v.status }, { status: to, ...extra }, note ? { note } : undefined);
}

/** Chuyển trạng thái phiếu tạm ứng. Quyền kiểm tra ở route; ở đây kiểm tra trạng thái hợp lệ. */
function advanceAction(req, id, action, b = {}) {
  return db.tx(() => {
    const v = getAdvance(id);
    const period = C.getPeriod(v.period_id);
    const need = (...st) => { if (!st.includes(v.status)) throw new BizError(`Không thể thực hiện khi phiếu đang "${ADV_STATUS[v.status]}".`, 409); };
    switch (action) {
      case 'submit':
        need('draft'); C.assertPeriodWritable(period, 'trình duyệt phiếu');
        if (!advTotal(v.id)) throw new BizError('Phiếu chưa có dòng chi phí.');
        return setAdvStatus(req, v, 'pending', 'submit', b.note);
      case 'check':
        need('pending');
        db.update('advance_vouchers', v.id, { checked_by: req.user.id, checked_at: C.now() });
        return C.history(req, 'advance', v.id, 'check', v.status, v.status, b.note || 'Đã kiểm tra');
      case 'approve':
        need('pending'); C.assertPeriodWritable(period, 'duyệt phiếu');
        return setAdvStatus(req, v, 'approved', 'approve', b.note, { approved_by: req.user.id, approved_at: C.now() });
      case 'reject':
        need('pending');
        return setAdvStatus(req, v, 'draft', 'reject', C.requireReason(b.reason, 'từ chối'));
      case 'unlock': // Đã duyệt (chưa chi tiền) → Nháp để sửa
        need('approved'); C.assertPeriodWritable(period, 'mở khoá phiếu');
        return setAdvStatus(req, v, 'draft', 'unlock', C.requireReason(b.reason, 'mở khoá'), { approved_by: null, approved_at: null });
      case 'cancel': {
        need('draft', 'pending', 'approved');
        return setAdvStatus(req, v, 'cancelled', 'cancel', C.requireReason(b.reason, 'huỷ phiếu'), { cancel_reason: b.reason });
      }
      case 'pay': { // Xuất tiền tạm ứng
        need('approved'); C.assertPeriodWritable(period, 'thanh toán tạm ứng');
        const method = b.pay_method || (b.fund_id ? 'fund' : 'bank');
        const date = ymd(b.paid_date || C.now().slice(0, 10), 'Ngày chi', true);
        let txn = null;
        if (method === 'fund') {
          if (!b.fund_id) throw new BizError('Chọn quỹ xuất tiền tạm ứng.');
          const recv = v.receiver_staff_id && db.one('SELECT full_name FROM staff WHERE id=?', [v.receiver_staff_id])?.full_name;
          txn = F.postTxn(req, { fund_id: b.fund_id, txn_date: date, kind: 'advance_out', amount: advTotal(v.id), description: `Tạm ứng ${v.code}${v.content ? ' – ' + v.content : ''}`, counterparty: recv, advance_id: v.id, confirmNegative: b.confirmNegative });
        } else if (method !== 'bank') throw new BizError('Hình thức chi tạm ứng không hợp lệ.');
        setAdvStatus(req, v, 'paid', 'pay', txn ? `Xuất quỹ ${txn.code}` : 'Chuyển khoản / nguồn khác', { pay_method: method, fund_id: method === 'fund' ? +b.fund_id : null, paid_date: date });
        return { txn };
      }
      case 'unpay': { // Huỷ ghi nhận đã chi (chỉ khi chưa có phiếu hoàn ứng)
        need('paid'); C.assertPeriodWritable(period, 'huỷ thanh toán');
        const reason = C.requireReason(b.reason, 'huỷ thanh toán');
        if (db.one("SELECT 1 FROM settlement_vouchers WHERE advance_id=? AND status<>'cancelled'", [v.id])) throw new BizError('Phiếu đã có hoàn ứng – không thể huỷ thanh toán.', 409);
        for (const t of db.all("SELECT id FROM cash_fund_txns WHERE advance_id=? AND kind='advance_out' AND status='active'", [v.id])) F.cancelTxn(req, t.id, reason, { system: true });
        return setAdvStatus(req, v, 'approved', 'unpay', reason, { pay_method: null, fund_id: null, paid_date: null });
      }
      default: throw new BizError('Thao tác không hợp lệ.');
    }
  });
}

/** Sao chép phiếu (thường từ kỳ trước) thành phiếu nháp mới ở kỳ đích. */
function copyAdvance(req, id, periodId) {
  const v = getAdvance(id);
  const p = C.getPeriod(periodId || v.period_id);
  const lines = db.all('SELECT l.category_id, l.amount, l.description, l.note FROM advance_lines l JOIN cost_categories c ON c.id=l.category_id WHERE l.voucher_id=? AND c.active=1 ORDER BY l.line_no', [v.id]);
  return createAdvance(req, { company_id: v.company_id, period_id: p.id, requester_staff_id: v.requester_staff_id, receiver_staff_id: v.receiver_staff_id, voucher_date: p.start_date, content: v.content, note: v.note, lines, copied_from_id: v.id });
}
function copyPeriod(req, fromPeriodId, toPeriodId, companyIdFilter) {
  if (+fromPeriodId === +toPeriodId) throw new BizError('Kỳ nguồn và kỳ đích phải khác nhau.');
  const src = db.all(`SELECT id FROM advance_vouchers WHERE period_id=? AND status<>'cancelled'${companyIdFilter ? ' AND company_id=?' : ''} ORDER BY id`, companyIdFilter ? [+fromPeriodId, +companyIdFilter] : [+fromPeriodId]);
  if (!src.length) throw new BizError('Kỳ nguồn không có phiếu tạm ứng để sao chép.');
  return db.tx(() => src.map(s => copyAdvance(req, s.id, toPeriodId)));
}

// Tình hình hoàn ứng của từng mã chi phí trong một phiếu tạm ứng (cho màn hình lập hoàn ứng)
function advanceProgress(advanceId, excludeSettlementId) {
  const adv = db.all('SELECT category_id, MIN(category_code) code, MIN(category_name) name, SUM(amount) advance FROM advance_lines WHERE voucher_id=? GROUP BY category_id', [advanceId]);
  const act = db.all(`SELECT l.category_id, MIN(l.category_code) code, MIN(l.category_name) name,
      SUM(CASE WHEN v.status='approved' THEN l.amount ELSE 0 END) approved, SUM(CASE WHEN v.status IN ('draft','pending') THEN l.amount ELSE 0 END) pending
    FROM settlement_lines l JOIN settlement_vouchers v ON v.id=l.voucher_id
    WHERE v.advance_id=? AND v.status<>'cancelled' AND v.id<>? GROUP BY l.category_id`, [advanceId, excludeSettlementId || 0]);
  const map = new Map();
  for (const a of adv) map.set(a.category_id, { category_id: a.category_id, code: a.code, name: a.name, advance: a.advance, settled: 0, pending: 0 });
  for (const a of act) {
    const m = map.get(a.category_id) || { category_id: a.category_id, code: a.code, name: a.name, advance: 0, settled: 0, pending: 0, extra: true };
    m.settled = a.approved; m.pending = a.pending; map.set(a.category_id, m);
  }
  return [...map.values()].map(m => ({ ...m, remaining: m.advance - m.settled - m.pending }));
}

// ======================= HOÀN ỨNG =======================
function getSettlement(id) {
  const v = db.one('SELECT * FROM settlement_vouchers WHERE id=?', [+id]);
  if (!v) throw new BizError('Không tìm thấy phiếu hoàn ứng.', 404);
  return v;
}

/**
 * Phân bổ phòng ban của một dòng. Nhập theo số tiền (mọi dòng có amount) hoặc theo tỷ lệ % (mọi dòng có percent).
 * Tổng phân bổ phải bằng đúng số tiền dòng; theo % thì phần lẻ dồn vào phòng cuối, tổng % phải = 100.
 */
function normAllocations(list, amount, label) {
  if (!Array.isArray(list) || !list.length) throw new BizError(`${label}: chưa chọn phòng ban sử dụng chi phí.`);
  const seen = new Set();
  const depts = list.map((a, i) => {
    const d = db.one('SELECT id, code, active FROM departments WHERE id=?', [+a.department_id || 0]);
    if (!d) throw new BizError(`${label}: phòng ban phân bổ dòng ${i + 1} không tồn tại.`);
    if (seen.has(d.id)) throw new BizError(`${label}: phòng ban ${d.code} bị chọn hai lần.`);
    seen.add(d.id);
    return d;
  });
  const byPercent = list.every(a => (a.amount === undefined || a.amount === null || a.amount === '') && a.percent !== undefined && a.percent !== null && a.percent !== '');
  if (byPercent) {
    const bps = list.map(a => {
      const p = Number(String(a.percent).replace(',', '.'));
      if (!(p > 0 && p <= 100) || Math.round(p * 100) !== +(p * 100).toFixed(6)) throw new BizError(`${label}: tỷ lệ phân bổ không hợp lệ (${a.percent}).`);
      return Math.round(p * 100);
    });
    if (sum(bps) !== 10000) throw new BizError(`${label}: tổng tỷ lệ phân bổ là ${sum(bps) / 100}% – phải bằng 100%.`, 400, { code: 'ALLOC_MISMATCH' });
    let used = 0;
    return list.map((a, i) => {
      const amt = i === list.length - 1 ? amount - used : Math.floor(amount * bps[i] / 10000);
      used += amt;
      if (amt <= 0) throw new BizError(`${label}: số tiền phân bổ cho ${depts[i].code} bằng 0.`);
      return { department_id: depts[i].id, amount: amt, percent_bp: bps[i], note: a.note || null };
    });
  }
  const out = list.map((a, i) => ({ department_id: depts[i].id, amount: money(a.amount, { label: `${label} – phân bổ ${depts[i].code}` }), percent_bp: null, note: a.note || null }));
  const total = sum(out, x => x.amount);
  if (total !== amount) throw new BizError(`${label}: tổng phân bổ ${C.fmt(total)} đ không khớp số tiền chi phí ${C.fmt(amount)} đ.`, 400, { code: 'ALLOC_MISMATCH' });
  return out;
}

function normSettlementLines(lines, advance, prevCats = new Set()) {
  if (!Array.isArray(lines) || !lines.length) throw new BizError('Phiếu hoàn ứng phải có ít nhất một dòng chi phí.');
  const advLines = advance ? db.all('SELECT * FROM advance_lines WHERE voucher_id=? ORDER BY line_no', [advance.id]) : [];
  return lines.map((l, i) => {
    const label = `Dòng ${i + 1}`;
    const c = category(l.category_id, { allowInactive: prevCats.has(+l.category_id) });
    const amount = money(l.amount, { label: `${label} – số tiền thực tế` });
    const method = l.pay_method || (advance ? 'advance' : 'fund');
    if (!PAY_METHODS[method]) throw new BizError(`${label}: hình thức thanh toán không hợp lệ.`);
    if (method === 'advance' && !advance) throw new BizError(`${label}: "Từ tiền tạm ứng" chỉ dùng khi phiếu gắn với phiếu tạm ứng.`);
    if (method === 'personal' && advance) throw new BizError(`${label}: phiếu có tạm ứng thì phần chi vượt xử lý bằng "chi bổ sung" sau khi chốt quyết toán, không dùng "Người thanh toán tự chi".`);
    let fundId = null;
    if (method === 'fund') {
      if (!l.fund_id) throw new BizError(`${label}: chọn quỹ đã chi.`);
      const f = F.getFund(l.fund_id); if (!f.active) throw new BizError(`${label}: quỹ ${f.code} đã ngừng hoạt động.`);
      fundId = f.id;
    }
    // Liên kết dòng tạm ứng: lấy theo id hoặc tự nhận theo mã chi phí
    let advLineId = null;
    if (advance) {
      if (l.advance_line_id) {
        const al = advLines.find(x => x.id === +l.advance_line_id);
        if (!al) throw new BizError(`${label}: dòng tạm ứng liên kết không thuộc phiếu ${advance.code}.`);
        if (al.category_id !== c.id) throw new BizError(`${label}: mã chi phí khác mã của dòng tạm ứng liên kết.`);
        advLineId = al.id;
      } else advLineId = advLines.find(x => x.category_id === c.id)?.id ?? null;
    }
    return {
      line_no: i + 1, category_id: c.id, category_code: c.code, category_name: c.name, advance_line_id: advLineId,
      description: l.description || null, amount, incurred_date: ymd(l.incurred_date, `${label} – ngày phát sinh`), pay_method: method, fund_id: fundId,
      invoice_no: l.invoice_no || null, staff_id: staffId(l.staff_id, `${label} – nhân sự liên quan`), note: l.note || null,
      allocations: normAllocations(l.allocations, amount, label),
    };
  });
}

function settlementHeader(b, cur = {}) {
  const advanceId = b.advance_id !== undefined ? (b.advance_id || null) : cur.advance_id;
  const advance = advanceId ? getAdvance(advanceId) : null;
  if (advance) {
    if (!['paid', 'settling'].includes(advance.status)) {
      throw new BizError(advance.status === 'settled'
        ? `Phiếu tạm ứng ${advance.code} đã chốt quyết toán – cần mở lại quyết toán trước khi thêm / sửa hoàn ứng.`
        : `Phiếu tạm ứng ${advance.code} đang "${ADV_STATUS[advance.status]}" – chỉ hoàn ứng cho tạm ứng đã thanh toán.`, 409);
    }
  }
  const periodId = advance ? advance.period_id : (b.period_id ?? cur.period_id);
  if (advance && b.period_id && +b.period_id !== advance.period_id) throw new BizError('Hoàn ứng phải cùng kỳ với phiếu tạm ứng liên quan.');
  const period = C.getPeriod(periodId);
  C.assertPeriodWritable(period, 'lập / sửa phiếu hoàn ứng');
  return {
    advance,
    head: {
      advance_id: advance?.id ?? null,
      company_id: advance ? advance.company_id : companyId(b.company_id ?? cur.company_id),
      period_id: period.id,
      payer_staff_id: staffId(b.payer_staff_id !== undefined ? b.payer_staff_id : (cur.payer_staff_id ?? advance?.receiver_staff_id), 'Người thực hiện thanh toán'),
      settle_date: ymd(b.settle_date ?? cur.settle_date ?? C.now().slice(0, 10), 'Ngày hoàn ứng', true),
      content: b.content !== undefined ? b.content : cur.content,
      note: b.note !== undefined ? b.note : cur.note,
    },
  };
}

function insertSettlementLines(voucherId, lines) {
  for (const l of lines) {
    const { allocations, ...row } = l;
    const lineId = db.insert('settlement_lines', { ...row, voucher_id: voucherId });
    for (const a of allocations) db.insert('expense_allocations', { ...a, line_id: lineId });
  }
}
function settlementLinesOf(id) {
  const lines = db.all(`SELECT l.*, f.code fund_code, s.full_name staff_name FROM settlement_lines l
    LEFT JOIN cash_funds f ON f.id=l.fund_id LEFT JOIN staff s ON s.id=l.staff_id WHERE l.voucher_id=? ORDER BY l.line_no`, [id]);
  const allocs = db.all(`SELECT a.*, d.code department_code, d.name department_name, d.is_common FROM expense_allocations a
    JOIN departments d ON d.id=a.department_id WHERE a.line_id IN (SELECT id FROM settlement_lines WHERE voucher_id=?) ORDER BY a.id`, [id]);
  return lines.map(l => ({ ...l, allocations: allocs.filter(a => a.line_id === l.id), percent: undefined }));
}

function markAdvanceSettling(req, advance) {
  if (advance && advance.status === 'paid') {
    db.update('advance_vouchers', advance.id, { status: 'settling' });
    C.history(req, 'advance', advance.id, 'settling', 'paid', 'settling', 'Bắt đầu hoàn ứng');
  }
}
function revertAdvanceIfNoSettlement(req, advanceId) {
  if (!advanceId) return;
  const a = getAdvance(advanceId);
  if (a.status === 'settling' && !db.one("SELECT 1 FROM settlement_vouchers WHERE advance_id=? AND status<>'cancelled'", [a.id])) {
    db.update('advance_vouchers', a.id, { status: 'paid' });
    C.history(req, 'advance', a.id, 'revert', 'settling', 'paid', 'Không còn phiếu hoàn ứng');
  }
}

function createSettlement(req, b) {
  return db.tx(() => {
    const { advance, head } = settlementHeader(b);
    const lines = normSettlementLines(b.lines, advance);
    const p = C.getPeriod(head.period_id);
    const code = assertCode(b.code, 'settlement_vouchers') || C.nextCode(`HU-${p.year}${String(p.month).padStart(2, '0')}-`);
    const id = db.insert('settlement_vouchers', { ...head, code, status: 'draft', created_by: req.user.id });
    insertSettlementLines(id, lines);
    markAdvanceSettling(req, advance);
    C.history(req, 'settlement', id, 'create', null, 'draft');
    C.auditChange(req, 'SETTLEMENT_CREATE', 'settlement_vouchers', id, null, { code, ...head, lines });
    return { id, code, warnings: settlementWarnings(id) };
  });
}

function updateSettlement(req, id, b) {
  return db.tx(() => {
    const v = getSettlement(id);
    if (v.status !== 'draft') throw new BizError(`Phiếu đang "${STL_STATUS[v.status]}" – chỉ sửa được phiếu nháp. Phiếu đã duyệt phải mở khoá trước.`, 409);
    const { advance, head } = settlementHeader(b, v);
    const before = { ...v, lines: settlementLinesOf(v.id) };
    const prevCats = new Set(before.lines.map(l => l.category_id));
    const code = b.code && String(b.code).toUpperCase() !== v.code ? assertCode(b.code, 'settlement_vouchers', v.id) : v.code;
    db.update('settlement_vouchers', v.id, { ...head, code, updated_by: req.user.id, updated_at: C.now() });
    if (b.lines) {
      const lines = normSettlementLines(b.lines, advance, prevCats);
      // Phiếu nháp: chưa có giao dịch quỹ còn hiệu lực gắn với dòng (đã huỷ khi mở khoá) → thay toàn bộ dòng.
      // Giao dịch quỹ đã huỷ vẫn giữ để truy vết, chỉ bỏ liên kết tới dòng cũ.
      db.run('UPDATE cash_fund_txns SET settlement_line_id=NULL WHERE settlement_line_id IN (SELECT id FROM settlement_lines WHERE voucher_id=?) AND status<>?', [v.id, 'active']);
      db.run('DELETE FROM expense_allocations WHERE line_id IN (SELECT id FROM settlement_lines WHERE voucher_id=?)', [v.id]);
      db.run("UPDATE attachments SET entity='settlement', entity_id=? WHERE entity='settlement_line' AND entity_id IN (SELECT id FROM settlement_lines WHERE voucher_id=?)", [v.id, v.id]);
      db.run('DELETE FROM settlement_lines WHERE voucher_id=?', [v.id]);
      insertSettlementLines(v.id, lines);
    }
    if (v.advance_id !== head.advance_id) { markAdvanceSettling(req, advance); revertAdvanceIfNoSettlement(req, v.advance_id); }
    C.auditChange(req, 'SETTLEMENT_UPDATE', 'settlement_vouchers', v.id, before, { ...head, code, lines: b.lines ? settlementLinesOf(v.id) : undefined });
    return { id: v.id, warnings: settlementWarnings(v.id) };
  });
}

/** Cảnh báo (không chặn): chi vượt tạm ứng theo mã và tổng, khoản chi ngoài danh sách tạm ứng. */
function settlementWarnings(id) {
  const v = getSettlement(id);
  if (!v.advance_id) return [];
  const out = [];
  const prog = advanceProgress(v.advance_id, v.id);
  const mine = db.all('SELECT category_id, MIN(category_code) code, SUM(amount) s FROM settlement_lines WHERE voucher_id=? GROUP BY category_id', [v.id]);
  for (const m of mine) {
    const p = prog.find(x => x.category_id === m.category_id);
    const avail = p ? p.advance - p.settled - p.pending : 0;
    if (!p || !p.advance) out.push({ level: 'info', code: 'EXTRA', text: `Mã ${m.code}: khoản chi ngoài danh sách tạm ứng (${C.fmt(m.s)} đ) – cần bù từ mã khác / dự phòng khi đối chiếu.` });
    else if (m.s > avail) out.push({ level: 'warning', code: 'OVER', text: `Mã ${m.code}: chi ${C.fmt(m.s)} đ, tạm ứng còn lại ${C.fmt(avail)} đ – vượt ${C.fmt(m.s - avail)} đ.` });
  }
  const adv = advTotal(v.advance_id);
  const all = sum(prog, x => x.settled + x.pending) + sum(mine, x => x.s);
  if (all > adv) out.push({ level: 'warning', code: 'OVER_TOTAL', text: `Tổng chi thực tế ${C.fmt(all)} đ vượt tổng tạm ứng ${C.fmt(adv)} đ: ${C.fmt(all - adv)} đ.` });
  return out;
}

function setStlStatus(req, v, to, action, note, extra = {}) {
  db.update('settlement_vouchers', v.id, { status: to, updated_by: req.user.id, updated_at: C.now(), ...extra });
  C.history(req, 'settlement', v.id, action, v.status, to, note);
  C.auditChange(req, 'SETTLEMENT_' + action.toUpperCase(), 'settlement_vouchers', v.id, { status: v.status }, { status: to, ...extra }, note ? { note } : undefined);
}
function assertAdvanceOpen(v) {
  if (!v.advance_id) return;
  const a = getAdvance(v.advance_id);
  if (a.status === 'settled') throw new BizError(`Phiếu tạm ứng ${a.code} đã chốt quyết toán – cần mở lại quyết toán trước.`, 409);
}

function settlementAction(req, id, action, b = {}) {
  return db.tx(() => {
    const v = getSettlement(id);
    const period = C.getPeriod(v.period_id);
    const need = (...st) => { if (!st.includes(v.status)) throw new BizError(`Không thể thực hiện khi phiếu đang "${STL_STATUS[v.status]}".`, 409); };
    switch (action) {
      case 'submit': need('draft'); C.assertPeriodWritable(period, 'trình duyệt phiếu'); assertAdvanceOpen(v);
        return setStlStatus(req, v, 'pending', 'submit', b.note);
      case 'check': need('pending');
        db.update('settlement_vouchers', v.id, { checked_by: req.user.id, checked_at: C.now() });
        return C.history(req, 'settlement', v.id, 'check', v.status, v.status, b.note || 'Đã kiểm tra');
      case 'reject': need('pending');
        return setStlStatus(req, v, 'draft', 'reject', C.requireReason(b.reason, 'từ chối'));
      case 'approve': {
        need('pending'); C.assertPeriodWritable(period, 'duyệt phiếu'); assertAdvanceOpen(v);
        const lines = settlementLinesOf(v.id);
        // Kiểm tra lại phân bổ (an toàn khi dữ liệu bị sửa ngoài luồng)
        for (const l of lines) if (sum(l.allocations, a => a.amount) !== l.amount) throw new BizError(`Dòng ${l.line_no}: phân bổ phòng ban không khớp số tiền.`, 409);
        const txns = [];
        const warnings = settlementWarnings(v.id);
        for (const l of lines.filter(x => x.pay_method === 'fund')) {
          // Chỉ mục duy nhất ux_cft_line chặn ghi trùng; kiểm tra trước để báo lỗi dễ hiểu
          if (db.one("SELECT 1 FROM cash_fund_txns WHERE settlement_line_id=? AND status='active'", [l.id])) continue;
          const t = F.postTxn(req, { fund_id: l.fund_id, txn_date: l.incurred_date || v.settle_date, kind: 'expense', amount: l.amount, description: `Hoàn ứng ${v.code} – ${l.category_code}${l.description ? ': ' + l.description : ''}`, settlement_id: v.id, settlement_line_id: l.id, confirmNegative: b.confirmNegative });
          txns.push(t); if (t.warning) warnings.push({ level: 'warning', code: 'NEGATIVE_FUND', text: t.warning });
        }
        setStlStatus(req, v, 'approved', 'approve', b.note, { approved_by: req.user.id, approved_at: C.now() });
        return { txns, warnings };
      }
      case 'unlock': { // Đã duyệt → Nháp: huỷ giao dịch quỹ chi trực tiếp đã sinh (có lưu vết)
        need('approved'); C.assertPeriodWritable(period, 'mở khoá phiếu'); assertAdvanceOpen(v);
        const reason = C.requireReason(b.reason, 'mở khoá');
        if (v.reimburse_txn_id && db.one("SELECT 1 FROM cash_fund_txns WHERE id=? AND status='active'", [v.reimburse_txn_id])) throw new BizError('Phiếu đã hoàn tiền cho người thanh toán – huỷ giao dịch hoàn tiền trước.', 409);
        for (const t of db.all("SELECT id FROM cash_fund_txns WHERE settlement_id=? AND status='active'", [v.id])) F.cancelTxn(req, t.id, 'Mở khoá phiếu hoàn ứng: ' + reason, { system: true });
        return setStlStatus(req, v, 'draft', 'unlock', reason, { approved_by: null, approved_at: null });
      }
      case 'cancel': {
        need('draft', 'pending'); C.assertPeriodWritable(period, 'huỷ phiếu');
        setStlStatus(req, v, 'cancelled', 'cancel', C.requireReason(b.reason, 'huỷ phiếu'), { cancel_reason: b.reason });
        return revertAdvanceIfNoSettlement(req, v.advance_id);
      }
      case 'reimburse': { // Hoàn tiền cho người thanh toán đã tự chi (phiếu không qua tạm ứng)
        need('approved'); C.assertPeriodWritable(period, 'hoàn tiền');
        if (v.reimburse_txn_id && db.one("SELECT 1 FROM cash_fund_txns WHERE id=? AND status='active'", [v.reimburse_txn_id])) throw new BizError('Phiếu đã được hoàn tiền.', 409);
        const amt = db.one("SELECT COALESCE(SUM(amount),0) s FROM settlement_lines WHERE voucher_id=? AND pay_method='personal'", [v.id]).s;
        if (!amt) throw new BizError('Phiếu không có dòng "Người thanh toán tự chi".');
        if (!b.fund_id) throw new BizError('Chọn quỹ chi hoàn tiền.');
        const payer = v.payer_staff_id && db.one('SELECT full_name FROM staff WHERE id=?', [v.payer_staff_id])?.full_name;
        const t = F.postTxn(req, { fund_id: b.fund_id, txn_date: b.txn_date || C.now().slice(0, 10), kind: 'reimburse', amount: amt, description: `Hoàn tiền cho người thanh toán – ${v.code}`, counterparty: payer, settlement_id: v.id, confirmNegative: b.confirmNegative });
        db.update('settlement_vouchers', v.id, { reimburse_txn_id: t.id });
        C.history(req, 'settlement', v.id, 'reimburse', v.status, v.status, `Quỹ chi ${t.code}`);
        return { txn: t };
      }
      default: throw new BizError('Thao tác không hợp lệ.');
    }
  });
}

module.exports = {
  ADV_STATUS, STL_STATUS, PAY_METHODS, getAdvance, advTotal, createAdvance, updateAdvance, advanceAction, copyAdvance, copyPeriod, advanceProgress,
  getSettlement, createSettlement, updateSettlement, settlementAction, settlementLinesOf, settlementWarnings, normAllocations,
};

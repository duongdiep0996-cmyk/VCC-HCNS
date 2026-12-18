// DANH MỤC phân hệ chi phí: nhóm & mã chi phí, phòng ban, nhân sự văn phòng (có lịch sử phòng ban), quỹ, kỳ quản lý
const db = require('../../db');
const D = require('../dates');
const C = require('./common');
const { BizError, money, ymd } = C;

const normCode = (v, label) => {
  const c = String(v ?? '').trim().toUpperCase();
  if (!c) throw new BizError(`Thiếu mã ${label}.`);
  if (!/^[A-Z0-9][A-Z0-9._/-]{0,29}$/.test(c)) throw new BizError(`Mã ${label} "${v}" chỉ gồm chữ không dấu, số và . _ / -`);
  return c;
};
const text = v => (v === undefined ? undefined : v === null || String(v).trim() === '' ? null : String(v).trim());
const flag = v => (v === undefined ? undefined : v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0);
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
const refId = (table, v, label) => {
  if (v === undefined) return undefined;
  if (v === null || v === '') return null;
  const r = db.one(`SELECT id FROM ${table} WHERE id=?`, [+v]);
  if (!r) throw new BizError(`${label} không tồn tại.`);
  return r.id;
};
const stamp = (req, creating) => (creating ? { created_by: req.user.id } : { updated_by: req.user.id, updated_at: C.now() });

// ---------- NHÓM CHI PHÍ ----------
function saveGroup(req, id, b) {
  const row = { name: text(b.name), sort: b.sort === undefined ? undefined : +b.sort || 0, active: flag(b.active) };
  if (!id) {
    const code = normCode(b.code, 'nhóm chi phí');
    if (!row.name) throw new BizError('Thiếu tên nhóm chi phí.');
    if (db.one('SELECT 1 FROM cost_groups WHERE code=?', [code])) throw new BizError(`Mã nhóm ${code} đã tồn tại.`, 409);
    const nid = db.insert('cost_groups', { ...pick(row, ['name', 'sort', 'active']), code });
    C.auditChange(req, 'COST_GROUP_CREATE', 'cost_groups', nid, null, { code, ...row });
    return { id: nid };
  }
  const cur = db.one('SELECT * FROM cost_groups WHERE id=?', [+id]);
  if (!cur) throw new BizError('Không tìm thấy nhóm chi phí.', 404);
  db.update('cost_groups', cur.id, pick(row, ['name', 'sort', 'active']));
  C.auditChange(req, 'COST_GROUP_UPDATE', 'cost_groups', cur.id, cur, row);
  return { id: cur.id };
}

// ---------- MÃ CHI PHÍ ----------
function categoryUsage(id) {
  const q = sql => db.one(sql, [id]).c;
  return {
    advance_lines: q('SELECT COUNT(*) c FROM advance_lines WHERE category_id=?'),
    settlement_lines: q('SELECT COUNT(*) c FROM settlement_lines WHERE category_id=?'),
    transfers: db.one('SELECT COUNT(*) c FROM reconciliation_transfers WHERE from_category_id=? OR to_category_id=?', [id, id]).c,
  };
}
function saveCategory(req, id, b) {
  const row = {
    name: text(b.name), group_id: refId('cost_groups', b.group_id, 'Nhóm chi phí'), description: text(b.description), unit: text(b.unit),
    is_reserve: flag(b.is_reserve), active: flag(b.active),
  };
  if (!id) {
    const code = normCode(b.code, 'chi phí');
    if (!row.name) throw new BizError('Thiếu tên chi phí.');
    if (db.one('SELECT 1 FROM cost_categories WHERE code=?', [code])) throw new BizError(`Mã chi phí ${code} đã tồn tại.`, 409);
    const nid = db.insert('cost_categories', { ...pick(row, Object.keys(row)), code, ...stamp(req, true) });
    C.auditChange(req, 'COST_CATEGORY_CREATE', 'cost_categories', nid, null, { code, ...row });
    return { id: nid };
  }
  const cur = db.one('SELECT * FROM cost_categories WHERE id=?', [+id]);
  if (!cur) throw new BizError('Không tìm thấy mã chi phí.', 404);
  const upd = pick(row, Object.keys(row));
  if (upd.name === null) throw new BizError('Thiếu tên chi phí.');
  // Đổi mã: chỉ khi mã chưa phát sinh giao dịch. Đã phát sinh thì tạo mã mới và ngừng sử dụng mã cũ.
  if (b.code !== undefined && normCode(b.code, 'chi phí') !== cur.code.toUpperCase()) {
    const code = normCode(b.code, 'chi phí');
    const u = categoryUsage(cur.id);
    if (u.advance_lines + u.settlement_lines + u.transfers) {
      throw new BizError(`Mã ${cur.code} đã phát sinh ${u.advance_lines} dòng tạm ứng, ${u.settlement_lines} dòng hoàn ứng – không đổi mã để giữ đúng lịch sử. Hãy tạo mã mới và ngừng sử dụng mã cũ.`, 409);
    }
    if (db.one('SELECT 1 FROM cost_categories WHERE code=? AND id<>?', [code, cur.id])) throw new BizError(`Mã chi phí ${code} đã tồn tại.`, 409);
    upd.code = code;
  }
  db.update('cost_categories', cur.id, { ...upd, ...stamp(req) });
  C.auditChange(req, 'COST_CATEGORY_UPDATE', 'cost_categories', cur.id, cur, upd);
  return { id: cur.id };
}

// ---------- PHÒNG BAN ----------
function saveDepartment(req, id, b) {
  const row = {
    name: text(b.name), company_id: refId('companies', b.company_id, 'Công ty'), manager_staff_id: refId('staff', b.manager_staff_id, 'Người phụ trách'),
    is_common: flag(b.is_common), active: flag(b.active), note: text(b.note),
  };
  if (!id) {
    const code = normCode(b.code, 'phòng ban');
    if (!row.name) throw new BizError('Thiếu tên phòng ban.');
    if (db.one('SELECT 1 FROM departments WHERE code=?', [code])) throw new BizError(`Mã phòng ban ${code} đã tồn tại.`, 409);
    const nid = db.insert('departments', { ...pick(row, Object.keys(row)), code, ...stamp(req, true) });
    C.auditChange(req, 'DEPARTMENT_CREATE', 'departments', nid, null, { code, ...row });
    return { id: nid };
  }
  const cur = db.one('SELECT * FROM departments WHERE id=?', [+id]);
  if (!cur) throw new BizError('Không tìm thấy phòng ban.', 404);
  const upd = pick(row, Object.keys(row));
  if (upd.name === null) throw new BizError('Thiếu tên phòng ban.');
  if (upd.active === 0 && db.one("SELECT 1 FROM staff WHERE department_id=? AND status='working'", [cur.id])) {
    throw new BizError('Phòng ban còn nhân sự đang làm việc – chuyển nhân sự sang phòng khác trước khi ngừng sử dụng.', 409);
  }
  db.update('departments', cur.id, { ...upd, ...stamp(req) });
  C.auditChange(req, 'DEPARTMENT_UPDATE', 'departments', cur.id, cur, upd);
  return { id: cur.id };
}

// ---------- NHÂN SỰ VĂN PHÒNG ----------
const STAFF_STATUS = { working: 'Đang làm việc', left: 'Đã nghỉ việc' };
function saveStaff(req, id, b) {
  const row = {
    full_name: text(b.full_name), company_id: refId('companies', b.company_id, 'Công ty'), department_id: refId('departments', b.department_id, 'Phòng ban'),
    title: text(b.title), join_date: b.join_date === undefined ? undefined : ymd(b.join_date, 'Ngày vào làm'),
    leave_date: b.leave_date === undefined ? undefined : ymd(b.leave_date, 'Ngày nghỉ việc'), phone: text(b.phone), email: text(b.email), note: text(b.note),
  };
  if (b.status !== undefined) {
    if (!STAFF_STATUS[b.status]) throw new BizError('Trạng thái làm việc không hợp lệ.');
    row.status = b.status;
  }
  if (row.leave_date && row.status === undefined) row.status = 'left';
  if (row.join_date && row.leave_date && row.leave_date < row.join_date) throw new BizError('Ngày nghỉ việc trước ngày vào làm.');
  return db.tx(() => {
    if (!id) {
      const code = normCode(b.code, 'nhân viên');
      if (!row.full_name) throw new BizError('Thiếu họ và tên.');
      if (db.one('SELECT 1 FROM staff WHERE code=?', [code])) throw new BizError(`Mã nhân viên ${code} đã tồn tại.`, 409);
      const nid = db.insert('staff', { ...pick(row, Object.keys(row)), code, ...stamp(req, true) });
      if (row.department_id || row.company_id) {
        db.insert('staff_department_history', { staff_id: nid, company_id: row.company_id, department_id: row.department_id, title: row.title, from_date: row.join_date || D.today(), reason: 'Khởi tạo', created_by: req.user.id });
      }
      C.auditChange(req, 'STAFF_CREATE', 'staff', nid, null, { code, ...row });
      return { id: nid };
    }
    const cur = db.one('SELECT * FROM staff WHERE id=?', [+id]);
    if (!cur) throw new BizError('Không tìm thấy nhân sự.', 404);
    const upd = pick(row, Object.keys(row));
    if (upd.full_name === null) throw new BizError('Thiếu họ và tên.');
    if (b.code !== undefined && normCode(b.code, 'nhân viên') !== cur.code.toUpperCase()) throw new BizError('Mã nhân viên là mã nhận diện – không đổi được.', 409);
    // Đổi công ty / phòng ban / chức danh: đóng dòng lịch sử hiện tại, mở dòng mới từ ngày hiệu lực
    const moved = ['company_id', 'department_id', 'title'].some(k => upd[k] !== undefined && (upd[k] ?? null) !== (cur[k] ?? null));
    if (moved) {
      const eff = ymd(b.effective_date, 'Ngày hiệu lực chuyển phòng ban') || D.today();
      const open = db.one('SELECT * FROM staff_department_history WHERE staff_id=? AND to_date IS NULL ORDER BY id DESC LIMIT 1', [cur.id]);
      if (open) {
        if (open.from_date && eff < open.from_date) throw new BizError(`Ngày hiệu lực phải từ ${open.from_date} trở đi.`);
        db.update('staff_department_history', open.id, { to_date: D.addDays(eff, -1) });
      }
      db.insert('staff_department_history', {
        staff_id: cur.id, company_id: upd.company_id !== undefined ? upd.company_id : cur.company_id, department_id: upd.department_id !== undefined ? upd.department_id : cur.department_id,
        title: upd.title !== undefined ? upd.title : cur.title, from_date: eff, reason: text(b.reason) || 'Cập nhật thông tin', created_by: req.user.id,
      });
    }
    db.update('staff', cur.id, { ...upd, ...stamp(req) });
    C.auditChange(req, 'STAFF_UPDATE', 'staff', cur.id, cur, upd);
    return { id: cur.id };
  });
}
// Phòng ban của nhân sự tại một ngày (theo lịch sử) – dùng gợi ý phòng ban khi lập hoàn ứng cho kỳ cũ
function staffDepartmentAt(staffId, date) {
  const h = db.one('SELECT department_id FROM staff_department_history WHERE staff_id=? AND (from_date IS NULL OR from_date<=?) AND (to_date IS NULL OR to_date>=?) ORDER BY from_date DESC, id DESC LIMIT 1', [staffId, date, date]);
  return h ? h.department_id : db.one('SELECT department_id FROM staff WHERE id=?', [staffId])?.department_id ?? null;
}

// ---------- QUỸ ----------
function saveFund(req, id, b) {
  const row = {
    name: text(b.name), company_id: refId('companies', b.company_id, 'Công ty'), keeper_staff_id: refId('staff', b.keeper_staff_id, 'Người phụ trách quỹ'),
    opening_balance: b.opening_balance === undefined ? undefined : money(b.opening_balance, { label: 'Số dư đầu kỳ', allowZero: true }),
    opening_date: b.opening_date === undefined ? undefined : ymd(b.opening_date, 'Ngày số dư đầu kỳ', true), active: flag(b.active), note: text(b.note),
  };
  if (!id) {
    const code = normCode(b.code, 'quỹ');
    if (!row.name) throw new BizError('Thiếu tên quỹ.');
    if (db.one('SELECT 1 FROM cash_funds WHERE code=?', [code])) throw new BizError(`Mã quỹ ${code} đã tồn tại.`, 409);
    const nid = db.insert('cash_funds', { ...pick(row, Object.keys(row)), opening_balance: row.opening_balance ?? 0, opening_date: row.opening_date || D.today(), code, ...stamp(req, true) });
    C.auditChange(req, 'FUND_CREATE', 'cash_funds', nid, null, { code, ...row });
    return { id: nid };
  }
  const cur = db.one('SELECT * FROM cash_funds WHERE id=?', [+id]);
  if (!cur) throw new BizError('Không tìm thấy quỹ.', 404);
  const upd = pick(row, Object.keys(row));
  const hasTxn = db.one('SELECT 1 FROM cash_fund_txns WHERE fund_id=? LIMIT 1', [cur.id]);
  if (hasTxn && ((upd.opening_balance !== undefined && upd.opening_balance !== cur.opening_balance) || (upd.opening_date !== undefined && upd.opening_date !== cur.opening_date))) {
    throw new BizError('Quỹ đã có giao dịch – không sửa số dư / ngày đầu kỳ. Dùng "Điều chỉnh tăng/giảm" có lý do.', 409);
  }
  db.update('cash_funds', cur.id, { ...upd, ...stamp(req) });
  C.auditChange(req, 'FUND_UPDATE', 'cash_funds', cur.id, cur, upd);
  return { id: cur.id };
}

// ---------- KỲ QUẢN LÝ ----------
function savePeriod(req, id, b) {
  return db.tx(() => {
    const cur = id ? C.getPeriod(id) : null;
    if (cur && !['open', 'pending'].includes(cur.status)) throw new BizError(`Kỳ đang "${C.PERIOD_STATUS[cur.status]}" – mở lại kỳ trước khi sửa.`, 409);
    const year = +(b.year ?? cur?.year), month = +(b.month ?? cur?.month), seq = +(b.seq ?? cur?.seq ?? 1);
    if (!(year >= 2000 && year <= 2100) || !(month >= 1 && month <= 12) || !(seq >= 1 && seq <= 31)) throw new BizError('Năm / tháng / số kỳ không hợp lệ.');
    const mm = String(month).padStart(2, '0');
    const start = ymd(b.start_date ?? cur?.start_date, 'Ngày bắt đầu', true), end = ymd(b.end_date ?? cur?.end_date, 'Ngày kết thúc', true);
    if (start > end) throw new BizError('Ngày bắt đầu sau ngày kết thúc.');
    const overlap = db.one('SELECT code, name FROM mgmt_periods WHERE id<>? AND start_date<=? AND end_date>=?', [cur?.id || 0, end, start]);
    if (overlap) throw new BizError(`Khoảng ngày trùng với kỳ ${overlap.name} (${overlap.code}).`, 409);
    const code = b.code ? normCode(b.code, 'kỳ') : cur?.code || `${year}-${mm}-K${seq}`;
    if (db.one('SELECT 1 FROM mgmt_periods WHERE code=? AND id<>?', [code, cur?.id || 0])) throw new BizError(`Mã kỳ ${code} đã tồn tại.`, 409);
    const row = { code, year, month, seq, name: text(b.name) || cur?.name || `Tháng ${mm}/${year} – Kỳ ${seq}`, start_date: start, end_date: end, note: b.note !== undefined ? text(b.note) : cur?.note };
    if (cur) {
      // Không cho thu hẹp kỳ làm giao dịch quỹ đã ghi nằm ngoài kỳ
      const out = db.one("SELECT COUNT(*) c FROM cash_fund_txns WHERE period_id=? AND status='active' AND (txn_date<? OR txn_date>?)", [cur.id, start, end]).c;
      if (out) throw new BizError(`Có ${out} giao dịch quỹ của kỳ nằm ngoài khoảng ngày mới.`, 409);
      db.update('mgmt_periods', cur.id, row);
      C.auditChange(req, 'PERIOD_UPDATE', 'mgmt_periods', cur.id, cur, row);
      relinkFundTxns();
      return { id: cur.id };
    }
    const nid = db.insert('mgmt_periods', { ...row, status: 'open', created_by: req.user.id });
    C.history(req, 'period', nid, 'create', null, 'open');
    C.auditChange(req, 'PERIOD_CREATE', 'mgmt_periods', nid, null, row);
    relinkFundTxns();
    return { id: nid, code };
  });
}
// Giao dịch quỹ ghi trước khi tạo kỳ: gắn vào kỳ chứa ngày giao dịch
function relinkFundTxns() {
  db.run('UPDATE cash_fund_txns SET period_id=(SELECT p.id FROM mgmt_periods p WHERE p.start_date<=cash_fund_txns.txn_date AND p.end_date>=cash_fund_txns.txn_date ORDER BY p.start_date DESC LIMIT 1)');
}

/** Nghiệp vụ còn tồn của kỳ (chưa xử lý xong) – chặn khoá kỳ. */
function periodOutstanding(periodId) {
  const adv = db.all("SELECT id, code, status FROM advance_vouchers WHERE period_id=? AND status IN ('draft','pending','approved','paid','settling') ORDER BY code", [periodId]);
  const stl = db.all("SELECT id, code, status FROM settlement_vouchers WHERE period_id=? AND status IN ('draft','pending') ORDER BY code", [periodId]);
  const V = require('./vouchers');
  return [
    ...adv.map(a => ({ type: 'advance', id: a.id, code: a.code, status: a.status, text: `Phiếu tạm ứng ${a.code}: ${V.ADV_STATUS[a.status]}` })),
    ...stl.map(s => ({ type: 'settlement', id: s.id, code: s.code, status: s.status, text: `Phiếu hoàn ứng ${s.code}: ${V.STL_STATUS[s.status]}` })),
  ];
}

/**
 * Chuyển trạng thái kỳ. Quyền: submit (expense.catalog), approve/reject/lock (expense.approve),
 * reopen + lock khi còn tồn (expense.unlock, bắt buộc lý do – ghi nhận lịch sử).
 */
function periodAction(req, id, action, b = {}, can = () => false) {
  return db.tx(() => {
    const p = C.getPeriod(id);
    const set = (to, note, extra = {}) => {
      db.update('mgmt_periods', p.id, { status: to, ...extra });
      C.history(req, 'period', p.id, action, p.status, to, note);
      C.auditChange(req, 'PERIOD_' + action.toUpperCase(), 'mgmt_periods', p.id, { status: p.status }, { status: to }, note ? { note } : undefined);
      return { status: to };
    };
    const need = (...st) => { if (!st.includes(p.status)) throw new BizError(`Kỳ đang "${C.PERIOD_STATUS[p.status]}".`, 409); };
    const perm = x => { if (!can(x)) throw new BizError('Bạn không có quyền thực hiện thao tác này với kỳ.', 403); };
    switch (action) {
      case 'submit': perm('expense.catalog'); need('open'); return set('pending', b.note);
      case 'reject': perm('expense.approve'); need('pending'); return set('open', C.requireReason(b.reason, 'trả lại kỳ'));
      case 'approve': perm('expense.approve'); need('pending'); return set('approved', b.note, { approved_by: req.user.id, approved_at: C.now() });
      case 'lock': {
        perm('expense.approve'); need('open', 'pending', 'approved');
        const items = periodOutstanding(p.id);
        let note = b.note || null;
        if (items.length) {
          if (!b.force) throw new BizError(`Kỳ còn ${items.length} nghiệp vụ chưa xử lý xong – không thể khoá.`, 409, { code: 'PERIOD_OUTSTANDING', issues: items });
          perm('expense.unlock');
          note = `Khoá khi còn ${items.length} nghiệp vụ tồn (${items.map(i => i.code).join(', ')}). Lý do: ${C.requireReason(b.reason, 'khoá kỳ khi còn nghiệp vụ tồn')}`;
        }
        return set('locked', note, { locked_by: req.user.id, locked_at: C.now(), lock_reason: note });
      }
      case 'reopen': perm('expense.unlock'); need('pending', 'approved', 'locked'); return set('open', C.requireReason(b.reason, 'mở lại kỳ'), { locked_by: null, locked_at: null });
      default: throw new BizError('Thao tác không hợp lệ.');
    }
  });
}

module.exports = { saveGroup, saveCategory, categoryUsage, saveDepartment, saveStaff, staffDepartmentAt, STAFF_STATUS, saveFund, savePeriod, periodOutstanding, periodAction, normCode };

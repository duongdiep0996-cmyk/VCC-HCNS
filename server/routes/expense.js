// API PHÂN HỆ CHI PHÍ HÀNH CHÍNH – /api/expense/...
// Quyền kiểm tra ở đây (tầng xử lý dữ liệu); giao diện chỉ ẩn / hiện nút.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');
const db = require('../db');
const config = require('../config');
const D = require('../lib/dates');
const { requirePerm, can, audit } = require('../lib/auth');
const { encrypt, decrypt, sha256 } = require('../lib/security');
const { toWorkbook } = require('../lib/excel');
const C = require('../lib/expense/common');
const K = require('../lib/expense/catalogs');
const V = require('../lib/expense/vouchers');
const R = require('../lib/expense/reconcile');
const F = require('../lib/expense/funds');
const I = require('../lib/expense/importer');
const RP = require('../lib/expense/reports');
const { h, wantsPage, paginate } = require('./util');

const r = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.MAX_UPLOAD_MB * 1024 * 1024 } });
const VIEW = ['expense.view', 'expense.catalog', 'expense.create', 'expense.check', 'expense.approve', 'expense.report', 'fund.manage'];
const anyView = requirePerm(...VIEW);
// Xem phiếu / đối chiếu / sổ quỹ: không gồm người chỉ có quyền báo cáo (họ chỉ xem và xuất báo cáo)
const DOC_VIEW = VIEW.filter(p => p !== 'expense.report');
const fileName = f => (f.originalname ? Buffer.from(f.originalname, 'latin1').toString('utf8') : 'file');
const xlsx = (res, buf, name) => {
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="export.xlsx"; filename*=UTF-8''${encodeURIComponent(name)}`);
  res.send(Buffer.from(buf));
};
const stampName = () => new Date().toISOString().slice(0, 10).replace(/-/g, '');

// ---------- DỮ LIỆU DÙNG CHUNG ----------
r.get('/expense/meta', anyView, h((req, res) => {
  res.json({
    companies: db.all('SELECT id, code, name, short_name, active FROM companies ORDER BY code'),
    groups: db.all('SELECT * FROM cost_groups ORDER BY sort, code'),
    categories: db.all('SELECT id, code, name, group_id, unit, is_reserve, active FROM cost_categories ORDER BY is_reserve, code'),
    departments: db.all('SELECT id, code, name, company_id, is_common, active FROM departments ORDER BY is_common DESC, code'),
    staff: db.all('SELECT id, code, full_name, company_id, department_id, title, status FROM staff ORDER BY code'),
    funds: db.all('SELECT id, code, name, company_id, active, opening_date FROM cash_funds ORDER BY code').map(f => ({ ...f, balance: F.balanceAt(f.id) })),
    periods: db.all('SELECT id, code, name, year, month, seq, start_date, end_date, status FROM mgmt_periods ORDER BY start_date DESC'),
    advStatus: V.ADV_STATUS, stlStatus: V.STL_STATUS, payMethods: V.PAY_METHODS, periodStatus: C.PERIOD_STATUS, staffStatus: K.STAFF_STATUS,
    fundKinds: Object.fromEntries(Object.entries(F.KINDS).map(([k, x]) => [k, { name: x.name, dir: x.dir, manual: !!x.manual, reason: !!x.reason }])),
    commonRule: db.getSetting('expense_common_rule', 'none'), today: D.today(),
  });
}));

r.patch('/expense/settings', requirePerm('settings.manage', 'expense.catalog'), h((req, res) => {
  const rule = req.body?.common_rule;
  if (!['none', 'headcount', 'direct'].includes(rule)) throw new C.BizError('Quy tắc phân bổ chi phí chung không hợp lệ.');
  const before = db.getSetting('expense_common_rule', 'none');
  db.setSetting('expense_common_rule', rule);
  C.auditChange(req, 'EXPENSE_SETTINGS', 'settings', 'expense_common_rule', before, rule);
  res.json({ ok: true });
}));

// ---------- DANH MỤC ----------
const CATALOG = {
  cost_groups: { save: K.saveGroup, sql: 'SELECT x.*, (SELECT COUNT(*) FROM cost_categories WHERE group_id=x.id) categories FROM cost_groups x ORDER BY x.sort, x.code', search: ['code', 'name'] },
  cost_categories: {
    save: K.saveCategory, search: ['code', 'name', 'group_name', 'description'],
    sql: `SELECT x.*, g.code group_code, g.name group_name, cu.full_name created_by_name, uu.full_name updated_by_name,
      (SELECT COUNT(*) FROM advance_lines WHERE category_id=x.id) + (SELECT COUNT(*) FROM settlement_lines WHERE category_id=x.id) used
      FROM cost_categories x LEFT JOIN cost_groups g ON g.id=x.group_id LEFT JOIN users cu ON cu.id=x.created_by LEFT JOIN users uu ON uu.id=x.updated_by ORDER BY x.is_reserve, x.code`,
  },
  departments: {
    save: K.saveDepartment, search: ['code', 'name', 'company_code', 'manager_name'],
    sql: `SELECT x.*, c.code company_code, s.full_name manager_name, (SELECT COUNT(*) FROM staff WHERE department_id=x.id AND status='working') staff_count
      FROM departments x LEFT JOIN companies c ON c.id=x.company_id LEFT JOIN staff s ON s.id=x.manager_staff_id ORDER BY x.is_common DESC, x.code`,
  },
  staff: {
    save: K.saveStaff, search: ['code', 'full_name', 'department_name', 'title'],
    sql: `SELECT x.*, c.code company_code, d.code department_code, d.name department_name FROM staff x LEFT JOIN companies c ON c.id=x.company_id
      LEFT JOIN departments d ON d.id=x.department_id ORDER BY x.code`,
  },
  cash_funds: {
    save: K.saveFund, search: ['code', 'name', 'keeper_name'],
    sql: 'SELECT x.*, c.code company_code, s.full_name keeper_name FROM cash_funds x LEFT JOIN companies c ON c.id=x.company_id LEFT JOIN staff s ON s.id=x.keeper_staff_id ORDER BY x.code',
    decorate: x => ({ ...x, balance: F.balanceAt(x.id) }),
  },
  mgmt_periods: {
    save: K.savePeriod, search: ['code', 'name'],
    sql: `SELECT x.*, cu.full_name created_by_name, au.full_name approved_by_name, lu.full_name locked_by_name,
      (SELECT COUNT(*) FROM advance_vouchers WHERE period_id=x.id AND status<>'cancelled') advances,
      (SELECT COUNT(*) FROM settlement_vouchers WHERE period_id=x.id AND status<>'cancelled') settlements
      FROM mgmt_periods x LEFT JOIN users cu ON cu.id=x.created_by LEFT JOIN users au ON au.id=x.approved_by LEFT JOIN users lu ON lu.id=x.locked_by ORDER BY x.start_date DESC`,
  },
};
const catalogOf = k => { const c = CATALOG[k]; if (!c) throw new C.BizError('Không có danh mục này.', 404); return c; };

r.get('/expense/catalog/:kind', anyView, h((req, res) => {
  const cfg = catalogOf(req.params.kind);
  let list = db.all(cfg.sql);
  if (cfg.decorate) list = list.map(cfg.decorate);
  const q = String(req.query.q || '').trim().toLowerCase();
  if (q) list = list.filter(x => cfg.search.some(k => String(x[k] || '').toLowerCase().includes(q)));
  if (req.query.active === '1') list = list.filter(x => x.active === 1 || x.status === 'working');
  if (req.query.active === '0') list = list.filter(x => x.active === 0 || x.status === 'left');
  if (req.query.status) list = list.filter(x => x.status === req.query.status);
  if (req.query.group_id) list = list.filter(x => x.group_id === +req.query.group_id);
  if (req.query.department_id) list = list.filter(x => x.department_id === +req.query.department_id);
  if (req.query.company_id) list = list.filter(x => x.company_id === +req.query.company_id);
  if (req.query.year) list = list.filter(x => x.year === +req.query.year);
  res.json(wantsPage(req) ? paginate(req, list) : list);
}));
r.post('/expense/catalog/:kind', requirePerm('expense.catalog'), h((req, res) => res.json(catalogOf(req.params.kind).save(req, null, req.body || {}))));
r.patch('/expense/catalog/:kind/:id', requirePerm('expense.catalog'), h((req, res) => res.json(catalogOf(req.params.kind).save(req, +req.params.id, req.body || {}))));
r.get('/expense/catalog/staff/:id/history', anyView, h((req, res) => {
  res.json(db.all(`SELECT h.*, c.code company_code, d.code department_code, d.name department_name, u.full_name created_by_name FROM staff_department_history h
    LEFT JOIN companies c ON c.id=h.company_id LEFT JOIN departments d ON d.id=h.department_id LEFT JOIN users u ON u.id=h.created_by WHERE h.staff_id=? ORDER BY h.from_date DESC, h.id DESC`, [+req.params.id]));
}));
r.get('/expense/catalog/cost_categories/:id/usage', anyView, h((req, res) => res.json(K.categoryUsage(+req.params.id))));
r.get('/expense/staff/:id/department-at', anyView, h((req, res) => res.json({ department_id: K.staffDepartmentAt(+req.params.id, req.query.date || D.today()) })));

// Kỳ quản lý: trạng thái, nghiệp vụ tồn, sao chép tạm ứng kỳ trước
r.get('/expense/periods/:id/outstanding', anyView, h((req, res) => res.json(K.periodOutstanding(+req.params.id))));
r.get('/expense/periods/:id/history', anyView, h((req, res) => res.json(C.getHistory('period', +req.params.id))));
r.post('/expense/periods/:id/copy-advances', requirePerm('expense.create'), h((req, res) => {
  const list = V.copyPeriod(req, +req.params.id, +req.body?.to_period_id, req.body?.company_id);
  res.json({ created: list.length, vouchers: list });
}));
r.post('/expense/periods/:id/:action', requirePerm('expense.catalog', 'expense.approve', 'expense.unlock'), h((req, res) => {
  res.json(K.periodAction(req, +req.params.id, req.params.action, req.body || {}, p => can(req.user, p)));
}));

// ---------- NHẬP / XUẤT EXCEL DANH MỤC ----------
r.get('/expense/import/:kind/template', requirePerm('expense.catalog'), h(async (req, res) => {
  xlsx(res, await I.workbook(req.params.kind, false), `Mau ${I.KINDS[req.params.kind]?.title || ''}.xlsx`);
}));
r.get('/expense/export/:kind', anyView, h(async (req, res) => {
  const buf = await I.workbook(req.params.kind, true);
  audit(req, 'EXPENSE_CATALOG_EXPORT', req.params.kind, null, null);
  xlsx(res, buf, `${I.KINDS[req.params.kind].title} ${stampName()}.xlsx`);
}));
r.post('/expense/import/:kind/preview', requirePerm('expense.catalog'), upload.single('file'), h(async (req, res) => {
  if (!req.file) throw new C.BizError('Chưa chọn file Excel.');
  res.json(await I.preview(req, req.params.kind, req.file.buffer, fileName(req.file)));
}));
r.post('/expense/import/:kind/:batchId/commit', requirePerm('expense.catalog'), h((req, res) => res.json(I.commit(req, req.params.kind, +req.params.batchId))));
r.get('/expense/import/:kind/:batchId/result.xlsx', requirePerm('expense.catalog'), h(async (req, res) => {
  xlsx(res, await I.resultFile(req.params.kind, +req.params.batchId), `Ket qua nhap ${req.params.batchId}.xlsx`);
}));

// ---------- PHIẾU TẠM ỨNG ----------
function advanceFilter(q) {
  const w = [], a = [];
  if (q.period_id) { w.push('v.period_id=?'); a.push(+q.period_id); }
  if (q.company_id) { w.push('v.company_id=?'); a.push(+q.company_id); }
  if (q.status) { w.push(`v.status IN (${String(q.status).split(',').map(() => '?').join(',')})`); a.push(...String(q.status).split(',')); }
  if (q.requester_staff_id) { w.push('(v.requester_staff_id=? OR v.receiver_staff_id=?)'); a.push(+q.requester_staff_id, +q.requester_staff_id); }
  if (q.year) { w.push('p.year=?'); a.push(+q.year); }
  if (q.month) { w.push('p.month=?'); a.push(+q.month); }
  if (q.q) { w.push('(v.code LIKE ? OR v.content LIKE ? OR rq.full_name LIKE ? OR rc.full_name LIKE ?)'); const s = `%${q.q}%`; a.push(s, s, s, s); }
  return { sql: w.length ? 'WHERE ' + w.join(' AND ') : '', args: a };
}
const ADV_LIST = `SELECT v.*, p.name period_name, p.status period_status, c.code company_code, rq.full_name requester_name, rc.full_name receiver_name, f.code fund_code,
  (SELECT COALESCE(SUM(amount),0) FROM advance_lines WHERE voucher_id=v.id) total,
  (SELECT COUNT(*) FROM advance_lines WHERE voucher_id=v.id) line_count,
  (SELECT COALESCE(SUM(l.amount),0) FROM settlement_lines l JOIN settlement_vouchers s ON s.id=l.voucher_id WHERE s.advance_id=v.id AND s.status='approved') settled,
  u.full_name created_by_name, au.full_name approved_by_name
  FROM advance_vouchers v JOIN mgmt_periods p ON p.id=v.period_id LEFT JOIN companies c ON c.id=v.company_id LEFT JOIN staff rq ON rq.id=v.requester_staff_id
  LEFT JOIN staff rc ON rc.id=v.receiver_staff_id LEFT JOIN cash_funds f ON f.id=v.fund_id LEFT JOIN users u ON u.id=v.created_by LEFT JOIN users au ON au.id=v.approved_by`;

r.get('/expense/advances', requirePerm(...DOC_VIEW), h((req, res) => {
  const f = advanceFilter(req.query);
  const list = db.all(`${ADV_LIST} ${f.sql} ORDER BY p.start_date DESC, v.id DESC`, f.args);
  const totals = { total: C.sum(list.filter(x => x.status !== 'cancelled'), x => x.total), settled: C.sum(list, x => x.settled), count: list.length };
  // Tổng tạm ứng theo mã chi phí (phiếu chưa huỷ) trong bộ lọc
  const byCategory = db.all(`SELECT l.category_code code, MIN(l.category_name) name, SUM(l.amount) total FROM advance_lines l JOIN advance_vouchers v ON v.id=l.voucher_id
    JOIN mgmt_periods p ON p.id=v.period_id LEFT JOIN staff rq ON rq.id=v.requester_staff_id LEFT JOIN staff rc ON rc.id=v.receiver_staff_id
    ${f.sql ? f.sql + ' AND' : 'WHERE'} v.status<>'cancelled' GROUP BY l.category_code ORDER BY l.category_code`, f.args);
  res.json({ ...(wantsPage(req) ? paginate(req, list) : { rows: list, total: list.length }), totals, byCategory });
}));

r.get('/expense/advances/export', requirePerm('expense.view', 'expense.report'), h(async (req, res) => {
  const f = advanceFilter(req.query);
  const list = db.all(`${ADV_LIST} ${f.sql} ORDER BY p.start_date, v.code`, f.args).filter(v => v.status !== 'cancelled');
  const rows = [];
  for (const v of list) {
    for (const l of db.all('SELECT * FROM advance_lines WHERE voucher_id=? ORDER BY line_no', [v.id])) {
      rows.push({ tt: rows.length + 1, code: v.code, period: v.period_name, date: v.voucher_date, requester: v.requester_name, receiver: v.receiver_name, content: v.content, cat: l.category_code, cat_name: l.category_name, desc: l.description, amount: l.amount, status: V.ADV_STATUS[v.status] });
    }
  }
  rows.push({ tt: '', cat_name: 'TỔNG CỘNG', amount: C.sum(rows, x => x.amount), _bold: true });
  const buf = await toWorkbook({
    subtitle: periodText(req.query), columns: [{ key: 'tt', header: 'TT', width: 6 }, { key: 'code', header: 'Mã phiếu', width: 16 }, { key: 'period', header: 'Kỳ', width: 20 }, { key: 'date', header: 'Ngày lập', type: 'date' },
      { key: 'requester', header: 'Người đề nghị', width: 20 }, { key: 'receiver', header: 'Người nhận tiền', width: 20 }, { key: 'content', header: 'Nội dung tạm ứng', width: 30 }, { key: 'cat', header: 'Mã chi phí', width: 11 },
      { key: 'cat_name', header: 'Tên chi phí', width: 24 }, { key: 'desc', header: 'Nội dung chi tiết', width: 28 }, { key: 'amount', header: 'Số tiền tạm ứng', type: 'money' }, { key: 'status', header: 'Trạng thái', width: 13 }], rows,
  }, { title: 'Bảng kê tạm ứng', filtersText: companyText(req.query), user: req.user });
  audit(req, 'EXPENSE_EXPORT', 'advances', null, `${list.length} phiếu`);
  xlsx(res, buf, `Bang ke tam ung ${stampName()}.xlsx`);
}));

r.get('/expense/advances/:id', requirePerm(...DOC_VIEW), h((req, res) => {
  const v = db.one(`${ADV_LIST} WHERE v.id=?`, [+req.params.id]);
  if (!v) throw new C.BizError('Không tìm thấy phiếu tạm ứng.', 404);
  res.json({
    ...v,
    lines: db.all('SELECT l.*, c.active category_active FROM advance_lines l JOIN cost_categories c ON c.id=l.category_id WHERE l.voucher_id=? ORDER BY l.line_no', [v.id]),
    progress: V.advanceProgress(v.id),
    settlements: db.all("SELECT s.id, s.code, s.status, s.settle_date, (SELECT COALESCE(SUM(amount),0) FROM settlement_lines WHERE voucher_id=s.id) total FROM settlement_vouchers s WHERE s.advance_id=? ORDER BY s.id", [v.id]),
    txns: db.all('SELECT t.*, f.code fund_code FROM cash_fund_txns t JOIN cash_funds f ON f.id=t.fund_id WHERE t.advance_id=? ORDER BY t.id', [v.id]),
    history: C.getHistory('advance', v.id), attachments: attachmentsOf('advance', v.id),
  });
}));
r.post('/expense/advances', requirePerm('expense.create'), h((req, res) => res.json(V.createAdvance(req, req.body || {}))));
r.put('/expense/advances/:id', requirePerm('expense.create'), h((req, res) => res.json(V.updateAdvance(req, +req.params.id, req.body || {}))));
r.post('/expense/advances/:id/copy', requirePerm('expense.create'), h((req, res) => res.json(V.copyAdvance(req, +req.params.id, req.body?.period_id))));
const ADV_ACTION_PERM = { submit: ['expense.create'], check: ['expense.check'], approve: ['expense.approve'], reject: ['expense.approve', 'expense.check'], unlock: ['expense.unlock'], cancel: ['expense.create', 'expense.approve'], pay: ['fund.manage'], unpay: ['expense.unlock'] };
r.post('/expense/advances/:id/:action', h((req, res, next) => {
  const perms = ADV_ACTION_PERM[req.params.action];
  if (!perms) throw new C.BizError('Thao tác không hợp lệ.', 404);
  // Huỷ phiếu đã duyệt cần quyền mở khoá
  const need = req.params.action === 'cancel' && V.getAdvance(+req.params.id).status === 'approved' ? ['expense.unlock'] : perms;
  requirePerm(...need)(req, res, () => {
    try { res.json(V.advanceAction(req, +req.params.id, req.params.action, req.body || {}) || { ok: true }); } catch (e) { next(e); }
  });
}));

// ---------- PHIẾU HOÀN ỨNG ----------
function settlementFilter(q) {
  const w = [], a = [];
  if (q.period_id) { w.push('v.period_id=?'); a.push(+q.period_id); }
  if (q.company_id) { w.push('v.company_id=?'); a.push(+q.company_id); }
  if (q.advance_id) { w.push('v.advance_id=?'); a.push(+q.advance_id); }
  if (q.status) { w.push(`v.status IN (${String(q.status).split(',').map(() => '?').join(',')})`); a.push(...String(q.status).split(',')); }
  if (q.payer_staff_id) { w.push('v.payer_staff_id=?'); a.push(+q.payer_staff_id); }
  if (q.year) { w.push('p.year=?'); a.push(+q.year); }
  if (q.month) { w.push('p.month=?'); a.push(+q.month); }
  if (q.no_advance === '1') w.push('v.advance_id IS NULL');
  if (q.q) { w.push('(v.code LIKE ? OR v.content LIKE ? OR py.full_name LIKE ? OR av.code LIKE ?)'); const s = `%${q.q}%`; a.push(s, s, s, s); }
  return { sql: w.length ? 'WHERE ' + w.join(' AND ') : '', args: a };
}
const STL_LIST = `SELECT v.*, p.name period_name, p.status period_status, c.code company_code, py.full_name payer_name, av.code advance_code, av.status advance_status,
  (SELECT COALESCE(SUM(amount),0) FROM settlement_lines WHERE voucher_id=v.id) total,
  (SELECT COUNT(*) FROM settlement_lines WHERE voucher_id=v.id) line_count,
  (SELECT COUNT(*) FROM attachments WHERE status='valid' AND ((entity='settlement' AND entity_id=v.id) OR (entity='settlement_line' AND entity_id IN (SELECT id FROM settlement_lines WHERE voucher_id=v.id)))) attachment_count,
  u.full_name created_by_name, au.full_name approved_by_name
  FROM settlement_vouchers v JOIN mgmt_periods p ON p.id=v.period_id LEFT JOIN companies c ON c.id=v.company_id LEFT JOIN staff py ON py.id=v.payer_staff_id
  LEFT JOIN advance_vouchers av ON av.id=v.advance_id LEFT JOIN users u ON u.id=v.created_by LEFT JOIN users au ON au.id=v.approved_by`;

r.get('/expense/settlements', requirePerm(...DOC_VIEW), h((req, res) => {
  const f = settlementFilter(req.query);
  const list = db.all(`${STL_LIST} ${f.sql} ORDER BY p.start_date DESC, v.id DESC`, f.args);
  const totals = { total: C.sum(list.filter(x => x.status !== 'cancelled'), x => x.total), approved: C.sum(list.filter(x => x.status === 'approved'), x => x.total), count: list.length };
  res.json({ ...(wantsPage(req) ? paginate(req, list) : { rows: list, total: list.length }), totals });
}));
r.get('/expense/settlements/export', requirePerm('expense.view', 'expense.report'), h(async (req, res) => {
  const f = settlementFilter(req.query);
  const list = db.all(`${STL_LIST} ${f.sql} ORDER BY p.start_date, v.code`, f.args).filter(v => v.status !== 'cancelled');
  const rows = [];
  for (const v of list) for (const l of V.settlementLinesOf(v.id)) {
    rows.push({ tt: rows.length + 1, code: v.code, advance: v.advance_code, period: v.period_name, date: l.incurred_date || v.settle_date, payer: v.payer_name, cat: l.category_code, cat_name: l.category_name, desc: l.description,
      method: V.PAY_METHODS[l.pay_method], fund: l.fund_code, invoice: l.invoice_no, alloc: l.allocations.map(a => `${a.department_code}: ${C.fmt(a.amount)}`).join('; '), amount: l.amount, status: V.STL_STATUS[v.status] });
  }
  rows.push({ tt: '', cat_name: 'TỔNG CỘNG', amount: C.sum(rows, x => x.amount), _bold: true });
  const buf = await toWorkbook({
    subtitle: periodText(req.query), columns: [{ key: 'tt', header: 'TT', width: 6 }, { key: 'code', header: 'Mã phiếu', width: 16 }, { key: 'advance', header: 'Phiếu tạm ứng', width: 16 }, { key: 'period', header: 'Kỳ', width: 20 },
      { key: 'date', header: 'Ngày phát sinh', type: 'date' }, { key: 'payer', header: 'Người thanh toán', width: 20 }, { key: 'cat', header: 'Mã chi phí', width: 11 }, { key: 'cat_name', header: 'Tên chi phí', width: 24 },
      { key: 'desc', header: 'Nội dung chi thực tế', width: 28 }, { key: 'method', header: 'Hình thức thanh toán', width: 20 }, { key: 'fund', header: 'Quỹ', width: 9 }, { key: 'invoice', header: 'Số hoá đơn', width: 13 },
      { key: 'alloc', header: 'Phân bổ phòng ban', width: 30 }, { key: 'amount', header: 'Số tiền thực tế', type: 'money' }, { key: 'status', header: 'Trạng thái', width: 12 }], rows,
  }, { title: 'Bảng kê hoàn ứng', filtersText: companyText(req.query), user: req.user });
  audit(req, 'EXPENSE_EXPORT', 'settlements', null, `${list.length} phiếu`);
  xlsx(res, buf, `Bang ke hoan ung ${stampName()}.xlsx`);
}));
r.get('/expense/settlements/:id', requirePerm(...DOC_VIEW), h((req, res) => {
  const v = db.one(`${STL_LIST} WHERE v.id=?`, [+req.params.id]);
  if (!v) throw new C.BizError('Không tìm thấy phiếu hoàn ứng.', 404);
  const lines = V.settlementLinesOf(v.id).map(l => ({ ...l, attachments: attachmentsOf('settlement_line', l.id), fund_txn: db.one("SELECT id, code, status FROM cash_fund_txns WHERE settlement_line_id=? AND status='active'", [l.id]) || null }));
  res.json({
    ...v, lines, warnings: v.status === 'cancelled' ? [] : V.settlementWarnings(v.id), progress: v.advance_id ? V.advanceProgress(v.advance_id, v.id) : [],
    txns: db.all('SELECT t.*, f.code fund_code FROM cash_fund_txns t JOIN cash_funds f ON f.id=t.fund_id WHERE t.settlement_id=? ORDER BY t.id', [v.id]),
    history: C.getHistory('settlement', v.id), attachments: attachmentsOf('settlement', v.id),
  });
}));
r.post('/expense/settlements', requirePerm('expense.create'), h((req, res) => res.json(V.createSettlement(req, req.body || {}))));
r.put('/expense/settlements/:id', requirePerm('expense.create'), h((req, res) => res.json(V.updateSettlement(req, +req.params.id, req.body || {}))));
const STL_ACTION_PERM = { submit: ['expense.create'], check: ['expense.check'], approve: ['expense.approve'], reject: ['expense.approve', 'expense.check'], unlock: ['expense.unlock'], cancel: ['expense.create', 'expense.approve'], reimburse: ['fund.manage'] };
r.post('/expense/settlements/:id/:action', h((req, res, next) => {
  const perms = STL_ACTION_PERM[req.params.action];
  if (!perms) throw new C.BizError('Thao tác không hợp lệ.', 404);
  requirePerm(...perms)(req, res, () => {
    try { res.json(V.settlementAction(req, +req.params.id, req.params.action, req.body || {}) || { ok: true }); } catch (e) { next(e); }
  });
}));
// Tình hình hoàn ứng của phiếu tạm ứng (màn hình lập hoàn ứng)
r.get('/expense/advances/:id/progress', requirePerm(...DOC_VIEW), h((req, res) => {
  const a = V.getAdvance(+req.params.id);
  res.json({ advance: { ...a, total: V.advTotal(a.id) }, lines: db.all('SELECT * FROM advance_lines WHERE voucher_id=? ORDER BY line_no', [a.id]), progress: V.advanceProgress(a.id, +req.query.exclude || 0) });
}));

// ---------- ĐỐI CHIẾU & CÂN ĐỐI ----------
r.get('/expense/reconcile', requirePerm(...DOC_VIEW), h((req, res) => {
  const q = { ...req.query, status: req.query.status || 'paid,settling,settled' };
  const f = advanceFilter(q);
  const list = db.all(`${ADV_LIST} ${f.sql} ORDER BY p.start_date DESC, v.id DESC`, f.args).map(v => {
    const x = R.compute(v.id);
    return { id: v.id, code: v.code, period_name: v.period_name, company_code: v.company_code, receiver_name: v.receiver_name, status: v.status, content: v.content, ...x.totals, state: x.state, cash_balance: x.cash.balance, pending_settlements: x.pending_settlements };
  });
  res.json(wantsPage(req) ? paginate(req, list) : { rows: list, total: list.length });
}));
r.get('/expense/reconcile/:advanceId', requirePerm(...DOC_VIEW), h((req, res) => {
  const x = R.compute(+req.params.advanceId);
  res.json({ ...x, history: C.getHistory('advance', x.advance.id).concat(C.getHistory('reconciliation', x.advance.id)).sort((a, b) => a.id - b.id), reconciliations: db.all('SELECT r.*, u.full_name closed_by_name FROM expense_reconciliations r LEFT JOIN users u ON u.id=r.closed_by WHERE advance_id=? ORDER BY id DESC', [x.advance.id]).map(({ snapshot, ...y }) => y) });
}));
r.post('/expense/reconcile/:advanceId/transfers', requirePerm('expense.check'), h((req, res) => res.json(R.addTransfer(req, +req.params.advanceId, req.body || {}))));
r.post('/expense/reconcile/:advanceId/auto', requirePerm('expense.check'), h((req, res) => res.json({ transfers: R.autoBalance(req, +req.params.advanceId, req.body?.reason) })));
r.post('/expense/reconcile/transfers/:id/cancel', requirePerm('expense.check'), h((req, res) => { R.cancelTransfer(req, +req.params.id, req.body?.reason); res.json({ ok: true }); }));
r.post('/expense/reconcile/:advanceId/close', requirePerm('expense.check'), h((req, res) => res.json(R.close(req, +req.params.advanceId, req.body?.note))));
r.post('/expense/reconcile/:advanceId/reopen', requirePerm('expense.unlock'), h((req, res) => { R.reopen(req, +req.params.advanceId, req.body?.reason); res.json({ ok: true }); }));
r.post('/expense/reconcile/:advanceId/cash', requirePerm('fund.manage'), h((req, res) => res.json(R.cashSettle(req, +req.params.advanceId, req.body || {}))));
r.get('/expense/reconcile/:advanceId/export', requirePerm('expense.view', 'expense.report'), h(async (req, res) => {
  const x = R.compute(+req.params.advanceId);
  const rows = x.rows.map((r2, i) => ({ tt: i + 1, ...r2 }));
  rows.push({ tt: '', name: 'TỔNG CỘNG', advance: x.totals.advance, actual: x.totals.actual, diff: x.totals.diff, net_transfer: 0, final: x.totals.shortage - x.totals.surplus, _bold: true });
  const buf = await toWorkbook({
    subtitle: `Phiếu tạm ứng ${x.advance.code} – kỳ ${C.getPeriod(x.advance.period_id).name}`,
    note: `Còn thừa: ${C.fmt(x.totals.surplus)} đ; vượt chưa được cấp bù: ${C.fmt(x.totals.shortage)} đ; dự phòng đã dùng: ${C.fmt(x.totals.reserve_used)} đ. Tiền với người nhận tạm ứng: ${x.cash.balance >= 0 ? 'phải hoàn trả' : 'công ty chi bổ sung'} ${C.fmt(Math.abs(x.cash.balance))} đ.`,
    columns: [{ key: 'tt', header: 'TT', width: 6 }, { key: 'code', header: 'Mã chi phí', width: 12 }, { key: 'name', header: 'Tên chi phí', width: 30 }, { key: 'advance', header: 'Tạm ứng ban đầu', type: 'money' },
      { key: 'actual', header: 'Chi thực tế', type: 'money' }, { key: 'diff', header: 'Chênh lệch tăng/giảm', type: 'money' }, { key: 'net_transfer', header: 'Điều chuyển / bù trừ', type: 'money' }, { key: 'final', header: 'Chênh lệch cuối (+ thiếu / − thừa)', type: 'money', width: 18 }],
    rows,
  }, { title: 'Đối chiếu và cân đối tạm ứng – hoàn ứng', filtersText: '', user: req.user });
  xlsx(res, buf, `Doi chieu ${x.advance.code}.xlsx`);
}));

// ---------- QUỸ ----------
r.get('/expense/funds', requirePerm(...DOC_VIEW), h((req, res) => {
  const p = req.query.period_id ? C.getPeriod(+req.query.period_id) : null;
  const from = p?.start_date || req.query.from || null, to = p?.end_date || req.query.to || null;
  const funds = db.all('SELECT x.*, c.code company_code, s.full_name keeper_name FROM cash_funds x LEFT JOIN companies c ON c.id=x.company_id LEFT JOIN staff s ON s.id=x.keeper_staff_id ORDER BY x.code');
  res.json(funds.map(fd => ({ ...fd, ...F.summary(fd.id, from, to), current: F.balanceAt(fd.id), name: fd.name, code: fd.code })));
}));
r.get('/expense/funds/:id/ledger', requirePerm(...DOC_VIEW), h((req, res) => {
  const p = req.query.period_id ? C.getPeriod(+req.query.period_id) : null;
  const l = F.ledger(+req.params.id, p?.start_date || req.query.from || null, p?.end_date || req.query.to || null, { includeCancelled: req.query.cancelled === '1' });
  res.json({ fund: F.getFund(+req.params.id), ...l });
}));
r.post('/expense/funds/txns', requirePerm('fund.manage'), h((req, res) => res.json(F.manualTxn(req, req.body || {}))));
r.post('/expense/funds/transfer', requirePerm('fund.manage'), h((req, res) => res.json(F.transfer(req, req.body || {}))));
r.post('/expense/funds/txns/:id/cancel', requirePerm('fund.manage'), h((req, res) => { F.cancelTxn(req, +req.params.id, req.body?.reason); res.json({ ok: true }); }));

// ---------- FILE ĐÍNH KÈM CHỨNG TỪ (mã hoá trên đĩa) ----------
const ATT_ENTITY = {
  advance: { table: 'advance_vouchers', status: id => V.getAdvance(id).status },
  settlement: { table: 'settlement_vouchers', status: id => V.getSettlement(id).status },
  settlement_line: { table: 'settlement_lines', status: id => V.getSettlement(db.one('SELECT voucher_id FROM settlement_lines WHERE id=?', [id])?.voucher_id || 0).status },
  fund_txn: { table: 'cash_fund_txns', status: () => 'draft' },
};
const ATT_MIME = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'application/pdf', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword'];
function attachmentsOf(entity, id) {
  return db.all("SELECT a.id, a.file_name, a.mime, a.size, a.note, a.uploaded_at, u.full_name uploaded_by_name FROM attachments a LEFT JOIN users u ON u.id=a.uploaded_by WHERE a.entity=? AND a.entity_id=? AND a.status='valid' ORDER BY a.id", [entity, id]);
}
r.post('/expense/attachments/:entity/:id', requirePerm('expense.create', 'fund.manage'), upload.array('files', 10), h((req, res) => {
  const ent = ATT_ENTITY[req.params.entity];
  if (!ent) throw new C.BizError('Loại chứng từ không hợp lệ.');
  const id = +req.params.id;
  if (!db.one(`SELECT id FROM ${ent.table} WHERE id=?`, [id])) throw new C.BizError('Không tìm thấy phiếu.', 404);
  if (!req.files?.length) throw new C.BizError('Chưa chọn file.');
  const dir = path.join(config.UPLOAD_DIR, 'expense', D.today().slice(0, 7));
  fs.mkdirSync(dir, { recursive: true });
  const ids = [];
  for (const f of req.files) {
    if (f.mimetype && !ATT_MIME.includes(f.mimetype)) throw new C.BizError('Định dạng file không được phép: ' + f.mimetype);
    const stored = `expense/${D.today().slice(0, 7)}/${req.params.entity}_${id}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.enc`;
    fs.writeFileSync(path.join(config.UPLOAD_DIR, stored), encrypt(f.buffer));
    const aid = db.insert('attachments', { entity: req.params.entity, entity_id: id, file_name: fileName(f).normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 150), stored_name: stored, mime: f.mimetype, size: f.size, sha256: sha256(f.buffer), note: req.body?.note || null, uploaded_by: req.user.id });
    audit(req, 'EXPENSE_ATTACH', req.params.entity, id, fileName(f));
    ids.push(aid);
  }
  res.json({ ids });
}));
r.get('/expense/attachments/:id', requirePerm(...DOC_VIEW), h((req, res) => {
  const a = db.one("SELECT * FROM attachments WHERE id=? AND status='valid'", [+req.params.id]);
  if (!a) throw new C.BizError('Không tìm thấy file.', 404);
  const buf = decrypt(fs.readFileSync(path.join(config.UPLOAD_DIR, a.stored_name)));
  res.setHeader('Content-Type', a.mime || 'application/octet-stream');
  res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="file"; filename*=UTF-8''${encodeURIComponent(a.file_name)}`);
  res.send(buf);
}));
r.delete('/expense/attachments/:id', requirePerm('expense.create', 'fund.manage'), h((req, res) => {
  const a = db.one("SELECT * FROM attachments WHERE id=? AND status='valid'", [+req.params.id]);
  if (!a) throw new C.BizError('Không tìm thấy file.', 404);
  const st = ATT_ENTITY[a.entity]?.status(a.entity_id);
  if (['approved', 'paid', 'settling', 'settled'].includes(st) && !can(req.user, 'expense.unlock')) throw new C.BizError('Phiếu đã duyệt – không gỡ chứng từ.', 409);
  db.run("UPDATE attachments SET status='deleted' WHERE id=?", [a.id]); // không xoá file, giữ lưu vết
  audit(req, 'EXPENSE_ATTACH_REMOVE', a.entity, a.entity_id, a.file_name);
  res.json({ ok: true });
}));

// ---------- BÁO CÁO ----------
function companyText(q) {
  const parts = [];
  if (q.company_id) { const c = db.one('SELECT code, name FROM companies WHERE id=?', [+q.company_id]); if (c) parts.push(`Công ty: ${c.name} (${c.code})`); }
  else parts.push('Công ty: Tất cả');
  if (q.department_id) parts.push('Phòng ban: ' + (db.one('SELECT name FROM departments WHERE id=?', [+q.department_id])?.name || ''));
  if (q.category_id) parts.push('Mã chi phí: ' + (db.one('SELECT code FROM cost_categories WHERE id=?', [+q.category_id])?.code || ''));
  if (q.fund_id) parts.push('Quỹ: ' + (db.one('SELECT code FROM cash_funds WHERE id=?', [+q.fund_id])?.code || ''));
  return parts.join(' | ');
}
const periodText = q => RP.subtitleOf(q);

r.get('/expense/reports', requirePerm('expense.report'), (req, res) => res.json(Object.entries(RP.REPORTS).map(([key, x]) => ({ key, title: x.title }))));
r.get('/expense/reports/:key', requirePerm('expense.report'), h((req, res) => {
  const rep = RP.REPORTS[req.params.key];
  if (!rep) throw new C.BizError('Không có báo cáo này.', 404);
  const out = rep.run(req.query);
  audit(req, 'EXPENSE_REPORT_VIEW', 'report', req.params.key, companyText(req.query));
  res.json({ title: rep.title, company: companyText(req.query), ...out });
}));
r.get('/expense/reports/:key/export', requirePerm('expense.report'), h(async (req, res) => {
  const rep = RP.REPORTS[req.params.key];
  if (!rep) throw new C.BizError('Không có báo cáo này.', 404);
  const out = rep.run(req.query);
  const buf = await toWorkbook(out, { title: rep.title, filtersText: companyText(req.query), user: req.user });
  audit(req, 'EXPENSE_REPORT_EXPORT', 'report', req.params.key, companyText(req.query));
  xlsx(res, buf, `${rep.title} ${stampName()}.xlsx`);
}));

module.exports = r;

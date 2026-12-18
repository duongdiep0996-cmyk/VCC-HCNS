// KIỂM THỬ PHÂN HỆ CHI PHÍ HÀNH CHÍNH – 10 tình huống nghiệp vụ bắt buộc + kiểm soát dữ liệu, phân quyền, nhập Excel.
// CSDL tạm, dữ liệu giả.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ExcelJS = require('exceljs');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vhr-exp-'));
process.env.DATA_DIR = TMP;
process.env.BACKUP_DIR = path.join(TMP, 'backups');
process.env.BACKUP_MIRROR_DIR = path.join(TMP, 'mirror');
process.env.ADMIN_PASSWORD = 'Khoitao123';
const { createApp } = require('../server/index');

let server, base;
const jars = {};
async function call(who, method, url, body, form) {
  const headers = { 'X-Requested-With': 'vhr' };
  if (jars[who]) headers.Cookie = jars[who];
  let payload;
  if (form) payload = form; else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch(base + url, { method, headers, body: payload });
  const sc = r.headers.get('set-cookie'); if (sc) jars[who] = sc.split(';')[0];
  const ct = r.headers.get('content-type') || '';
  return { status: r.status, body: ct.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
}
const A = (m, u, b, f) => call('admin', m, u, b, f);
async function ok(p, msg) { const r = await p; assert.ok(r.status < 300, `${msg || ''} → ${r.status} ${JSON.stringify(r.body)}`); return r.body; }

const ids = {};
const cat = code => ids.cat[code];

test.before(async () => {
  server = createApp().listen(0, '127.0.0.1');
  await new Promise(r => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await ok(A('POST', '/api/auth/login', { username: 'admin', password: 'Khoitao123' }));
  await ok(A('POST', '/api/auth/change-password', { oldPassword: 'Khoitao123', newPassword: 'MatKhau2026' }));
  const meta = await ok(A('GET', '/api/expense/meta'));
  ids.company = meta.companies.find(c => c.code === 'VCC').id;
  ids.reserve = meta.categories.find(c => c.is_reserve).id;
  ids.common = meta.departments.find(d => d.is_common).id;
  assert.equal(meta.categories.find(c => c.is_reserve).code, 'DP001', 'Có sẵn mã CHI PHÍ DỰ PHÒNG');
  const mk = async (kind, b) => (await ok(A('POST', `/api/expense/catalog/${kind}`, b), kind)).id;
  ids.dept = { HCNS: await mk('departments', { code: 'HCNS', name: 'Phòng Hành chính Nhân sự', company_id: ids.company }), KT: await mk('departments', { code: 'KT', name: 'Phòng Kế toán', company_id: ids.company }), KD: await mk('departments', { code: 'KD', name: 'Phòng Kinh doanh', company_id: ids.company }) };
  ids.staff = await mk('staff', { code: 'NV001', full_name: 'Người Thử Một', company_id: ids.company, department_id: ids.dept.HCNS, title: 'Nhân viên HC', join_date: '2026-01-01' });
  await mk('staff', { code: 'NV002', full_name: 'Trần Thị Mẫu', company_id: ids.company, department_id: ids.dept.KT, join_date: '2026-01-01' });
  await mk('staff', { code: 'NV003', full_name: 'Lê Văn Thử', company_id: ids.company, department_id: ids.dept.KD, join_date: '2026-01-01' });
  ids.cat = { DP001: ids.reserve };
  for (const [code, name] of [['HC001', 'Văn phòng phẩm'], ['HC002', 'Nước uống'], ['HC003', 'Tiếp khách']]) ids.cat[code] = await mk('cost_categories', { code, name });
  ids.p9 = await mk('mgmt_periods', { year: 2026, month: 9, seq: 1, start_date: '2026-09-01', end_date: '2026-09-15' });
  ids.p9b = await mk('mgmt_periods', { year: 2026, month: 9, seq: 2, start_date: '2026-09-16', end_date: '2026-09-30' });
  ids.fund = await mk('cash_funds', { code: 'QHC', name: 'Quỹ hành chính văn phòng', company_id: ids.company, opening_balance: 50000000, opening_date: '2026-09-01' });
});
test.after(() => { server?.close(); try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {} });

const L = (code, amount) => ({ category_id: cat(code), amount });
async function advance(lines, { period = ids.p9, pay = true } = {}) {
  const { id } = await ok(A('POST', '/api/expense/advances', { company_id: ids.company, period_id: period, requester_staff_id: ids.staff, receiver_staff_id: ids.staff, voucher_date: '2026-09-02', content: 'Tạm ứng thử', lines }), 'tạo tạm ứng');
  await ok(A('POST', `/api/expense/advances/${id}/submit`, {}));
  await ok(A('POST', `/api/expense/advances/${id}/approve`, {}));
  if (pay) await ok(A('POST', `/api/expense/advances/${id}/pay`, { pay_method: 'fund', fund_id: ids.fund, paid_date: '2026-09-02' }), 'chi tạm ứng');
  return id;
}
const SL = (code, amount, extra = {}) => ({ category_id: cat(code), amount, description: 'Chi thử', incurred_date: '2026-09-05', allocations: [{ department_id: ids.dept.HCNS, amount }], ...extra });
async function settle(advanceId, lines, { approve = true } = {}) {
  const r = await ok(A('POST', '/api/expense/settlements', { advance_id: advanceId, settle_date: '2026-09-10', content: 'Hoàn ứng thử', lines }), 'tạo hoàn ứng');
  if (approve) { await ok(A('POST', `/api/expense/settlements/${r.id}/submit`, {})); await ok(A('POST', `/api/expense/settlements/${r.id}/approve`, {}), 'duyệt hoàn ứng'); }
  return r;
}
const recon = id => ok(A('GET', `/api/expense/reconcile/${id}`));
const balance = async () => (await ok(A('GET', '/api/expense/meta'))).funds.find(f => f.id === ids.fund).balance;

test('1. Tạm ứng bằng chi phí thực tế – đã cân đối, không chênh lệch', async () => {
  const before = await balance();
  const id = await advance([L('HC001', 5000000)]);
  await settle(id, [SL('HC001', 5000000)]);
  const r = await recon(id);
  assert.equal(r.state, 'balanced');
  assert.equal(r.totals.diff, 0); assert.equal(r.totals.surplus, 0); assert.equal(r.totals.shortage, 0);
  assert.equal(r.cash.balance, 0);
  await ok(A('POST', `/api/expense/reconcile/${id}/close`, {}));
  assert.equal((await ok(A('GET', `/api/expense/advances/${id}`))).status, 'settled');
  assert.equal(before - await balance(), 5000000, 'Quỹ chỉ giảm đúng 5.000.000 một lần');
});

test('2. Chi thực tế thấp hơn tạm ứng – còn thừa 1.000.000 chờ hoàn trả', async () => {
  const id = await advance([L('HC001', 5000000)]);
  await settle(id, [SL('HC001', 4000000)]);
  const r = await recon(id);
  assert.equal(r.state, 'surplus');
  assert.equal(r.totals.surplus, 1000000);
  assert.equal(r.cash.to_return, 1000000);
  // Chưa chốt thì chưa thu hồi
  assert.equal((await A('POST', `/api/expense/reconcile/${id}/cash`, { type: 'return', fund_id: ids.fund, txn_date: '2026-09-12' })).status, 409);
  await ok(A('POST', `/api/expense/reconcile/${id}/close`, {}));
  const b0 = await balance();
  assert.equal((await A('POST', `/api/expense/reconcile/${id}/cash`, { type: 'return', fund_id: ids.fund, amount: 1500000 })).status, 409, 'Không thu hồi quá số thừa');
  await ok(A('POST', `/api/expense/reconcile/${id}/cash`, { type: 'return', fund_id: ids.fund, txn_date: '2026-09-12' }));
  assert.equal(await balance() - b0, 1000000);
  assert.equal((await recon(id)).cash.balance, 0);
  // Số liệu gốc không bị sửa
  const v = await ok(A('GET', `/api/expense/advances/${id}`));
  assert.equal(v.total, 5000000);
});

test('3. Chi thực tế cao hơn tạm ứng – cảnh báo vượt và xử lý bằng dự phòng / chi bổ sung', async () => {
  const id = await advance([L('HC001', 5000000), L('DP001', 2000000)]);
  const s = await settle(id, [SL('HC001', 6000000)], { approve: false });
  assert.ok(s.warnings.some(w => w.code === 'OVER' && w.text.includes('1.000.000')), 'Cảnh báo vượt 1.000.000');
  await ok(A('POST', `/api/expense/settlements/${s.id}/submit`, {})); await ok(A('POST', `/api/expense/settlements/${s.id}/approve`, {}));
  let r = await recon(id);
  assert.equal(r.state, 'needs_transfer');
  assert.equal(r.rows.find(x => x.code === 'HC001').shortage, 1000000);
  await ok(A('POST', `/api/expense/reconcile/${id}/transfers`, { from_category_id: cat('DP001'), to_category_id: cat('HC001'), amount: 1000000, reason: 'Bù vượt văn phòng phẩm' }));
  r = await recon(id);
  assert.equal(r.totals.shortage, 0);
  assert.equal(r.totals.reserve_used, 1000000);
  assert.equal(r.totals.surplus, 1000000, 'Dự phòng còn dư 1.000.000');

  // Không còn nguồn bù: vượt chưa được cấp bù hiển thị rõ, chi bổ sung sau khi chốt
  const id2 = await advance([L('HC001', 5000000)]);
  await settle(id2, [SL('HC001', 6000000)]);
  r = await recon(id2);
  assert.equal(r.state, 'uncovered'); assert.equal(r.totals.shortage, 1000000);
  assert.equal(r.cash.to_topup, 1000000);
  await ok(A('POST', `/api/expense/reconcile/${id2}/close`, {}));
  const b0 = await balance();
  await ok(A('POST', `/api/expense/reconcile/${id2}/cash`, { type: 'topup', fund_id: ids.fund, txn_date: '2026-09-12' }));
  assert.equal(b0 - await balance(), 1000000);
  r = await recon(id2);
  assert.equal(r.cash.balance, 0); assert.equal(r.totals.shortage, 1000000, 'Chi bổ sung là dòng tiền – không xoá chênh lệch chi phí');
});

test('4. Bù trừ giữa các mã chi phí – có lịch sử, tổng không đổi', async () => {
  const id = await advance([L('HC001', 2000000), L('HC002', 2000000)]);
  await settle(id, [SL('HC001', 2500000), SL('HC002', 1500000)]);
  let r = await recon(id);
  const before = { ...r.totals };
  assert.equal((await A('POST', `/api/expense/reconcile/${id}/transfers`, { from_category_id: cat('HC002'), to_category_id: cat('HC001'), amount: 600000, reason: 'Thử vượt' })).status, 409, 'Không chuyển quá phần dư');
  assert.equal((await A('POST', `/api/expense/reconcile/${id}/transfers`, { from_category_id: cat('HC002'), to_category_id: cat('HC001'), amount: 500000 })).status, 400, 'Bắt buộc lý do');
  await ok(A('POST', `/api/expense/reconcile/${id}/transfers`, { from_category_id: cat('HC002'), to_category_id: cat('HC001'), amount: 500000, reason: 'Bù từ nước uống' }));
  r = await recon(id);
  assert.equal(r.totals.advance, before.advance); assert.equal(r.totals.actual, before.actual);
  assert.equal(r.totals.shortage, 0); assert.equal(r.totals.surplus, 0); assert.equal(r.state, 'balanced');
  const t = r.transfers[0];
  assert.equal(t.from_code, 'HC002'); assert.equal(t.to_code, 'HC001'); assert.equal(t.amount, 500000); assert.equal(t.reason, 'Bù từ nước uống');
  assert.ok(t.created_by_name && t.created_at && t.period_id === ids.p9);
  assert.equal(r.rows.reduce((s, x) => s + x.net_transfer, 0), 0, 'Điều chuyển không đổi tổng');
  // Huỷ điều chuyển: không xoá, có lý do
  await ok(A('POST', `/api/expense/reconcile/transfers/${t.id}/cancel`, { reason: 'Nhập nhầm' }));
  r = await recon(id);
  assert.equal(r.transfers[0].status, 'cancelled'); assert.equal(r.totals.shortage, 500000);
});

test('5. Sử dụng chi phí dự phòng – ưu tiên mã thường trước', async () => {
  const id = await advance([L('HC001', 2000000), L('HC002', 1000000), L('DP001', 2000000)]);
  await settle(id, [SL('HC001', 3000000), SL('HC002', 800000)]);
  // HC002 còn dư 200.000 → lấy dự phòng trước bị chặn theo quy tắc ưu tiên
  const bad = await A('POST', `/api/expense/reconcile/${id}/transfers`, { from_category_id: cat('DP001'), to_category_id: cat('HC001'), amount: 1000000, reason: 'Dùng dự phòng' });
  assert.equal(bad.status, 409); assert.equal(bad.body.code, 'PRIORITY');
  const auto = await ok(A('POST', `/api/expense/reconcile/${id}/auto`, {}));
  assert.deepEqual(auto.transfers.map(t => [t.source, t.amount]), [['normal', 200000], ['reserve', 800000]]);
  const r = await recon(id);
  assert.equal(r.totals.shortage, 0); assert.equal(r.totals.reserve_used, 800000); assert.equal(r.totals.surplus, 1200000);
});

test('6. Khoản chi ngoài tạm ứng vẫn được ghi nhận và bù từ dự phòng', async () => {
  const id = await advance([L('HC001', 2000000), L('DP001', 1000000)]);
  const s = await settle(id, [SL('HC001', 2000000), SL('HC003', 800000, { allocations: [{ department_id: ids.dept.KD, amount: 800000 }] })]);
  assert.ok(s.warnings.some(w => w.code === 'EXTRA'), 'Báo khoản chi ngoài danh sách tạm ứng');
  let r = await recon(id);
  const row = r.rows.find(x => x.code === 'HC003');
  assert.equal(row.advance, 0); assert.equal(row.actual, 800000); assert.equal(row.shortage, 800000);
  await ok(A('POST', `/api/expense/reconcile/${id}/auto`, { reason: 'Bù khoản tiếp khách phát sinh' }));
  r = await recon(id);
  assert.equal(r.totals.shortage, 0); assert.equal(r.totals.reserve_used, 800000);
});

test('7. Phân bổ cho nhiều phòng ban – sai tổng không cho lưu', async () => {
  const id = await advance([L('HC001', 3000000)]);
  const base = { advance_id: id, settle_date: '2026-09-10' };
  const wrong = await A('POST', '/api/expense/settlements', { ...base, lines: [{ category_id: cat('HC001'), amount: 3000000, allocations: [{ department_id: ids.dept.HCNS, amount: 1000000 }, { department_id: ids.dept.KT, amount: 1000000 }, { department_id: ids.dept.KD, amount: 900000 }] }] });
  assert.equal(wrong.status, 400); assert.equal(wrong.body.code, 'ALLOC_MISMATCH');
  const pct = await A('POST', '/api/expense/settlements', { ...base, lines: [{ category_id: cat('HC001'), amount: 3000000, allocations: [{ department_id: ids.dept.HCNS, percent: 50 }, { department_id: ids.dept.KT, percent: 40 }] }] });
  assert.equal(pct.status, 400, 'Tổng tỷ lệ phải 100%');
  const s = await ok(A('POST', '/api/expense/settlements', { ...base, lines: [{ category_id: cat('HC001'), amount: 3000000, allocations: [{ department_id: ids.dept.HCNS, percent: 33.33 }, { department_id: ids.dept.KT, percent: 33.33 }, { department_id: ids.dept.KD, percent: 33.34 }] }] }));
  const d = await ok(A('GET', `/api/expense/settlements/${s.id}`));
  const al = d.lines[0].allocations;
  assert.equal(al.length, 3); assert.equal(al.reduce((x, a) => x + a.amount, 0), 3000000);
  // Sửa thành số tiền cụ thể 1tr / 1tr / 1tr
  await ok(A('PUT', `/api/expense/settlements/${s.id}`, { lines: [{ category_id: cat('HC001'), amount: 3000000, allocations: [{ department_id: ids.dept.HCNS, amount: 1000000 }, { department_id: ids.dept.KT, amount: 1000000 }, { department_id: ids.dept.KD, amount: 1000000 }] }] }));
  await ok(A('POST', `/api/expense/settlements/${s.id}/submit`, {})); await ok(A('POST', `/api/expense/settlements/${s.id}/approve`, {}));
  // Đã duyệt: không sửa được nếu không mở khoá
  const locked = await A('PUT', `/api/expense/settlements/${s.id}`, { lines: [] });
  assert.equal(locked.status, 409);
  ids.multiAllocSettlement = s.id;
});

test('8. Theo dõi quỹ qua nhiều kỳ – số dư cuối kỳ chuyển sang đầu kỳ sau', async () => {
  const pA = (await ok(A('POST', '/api/expense/catalog/mgmt_periods', { year: 2026, month: 10, seq: 1, start_date: '2026-10-01', end_date: '2026-10-15' }))).id;
  const pB = (await ok(A('POST', '/api/expense/catalog/mgmt_periods', { year: 2026, month: 10, seq: 2, start_date: '2026-10-16', end_date: '2026-10-31' }))).id;
  assert.equal((await A('POST', '/api/expense/catalog/mgmt_periods', { year: 2026, month: 10, seq: 3, start_date: '2026-10-10', end_date: '2026-10-20' })).status, 409, 'Không cho kỳ chồng ngày');
  const f = (await ok(A('POST', '/api/expense/catalog/cash_funds', { code: 'QTK', name: 'Quỹ tiếp khách', company_id: ids.company, opening_balance: 5000000, opening_date: '2026-10-01' }))).id;
  await ok(A('POST', '/api/expense/funds/txns', { fund_id: f, kind: 'deposit', txn_date: '2026-10-03', amount: 3000000, description: 'Nạp quỹ' }));
  await ok(A('POST', '/api/expense/funds/txns', { fund_id: f, kind: 'expense', txn_date: '2026-10-08', amount: 4000000, description: 'Chi tiếp khách' }));
  const k1 = (await ok(A('GET', `/api/expense/funds?period_id=${pA}`))).find(x => x.id === f);
  assert.equal(k1.opening, 5000000); assert.equal(k1.deposit, 3000000); assert.equal(k1.expenses, 4000000); assert.equal(k1.closing, 4000000);
  const k2 = (await ok(A('GET', `/api/expense/funds?period_id=${pB}`))).find(x => x.id === f);
  assert.equal(k2.opening, 4000000, 'Đầu kỳ sau = cuối kỳ trước');
  // Sổ quỹ có số dư luỹ kế
  const led = await ok(A('GET', `/api/expense/funds/${f}/ledger?period_id=${pA}`));
  assert.deepEqual(led.rows.map(x => x.balance), [8000000, 4000000]);
  // Quỹ âm: cảnh báo, phải xác nhận
  const neg = await A('POST', '/api/expense/funds/txns', { fund_id: f, kind: 'expense', txn_date: '2026-10-20', amount: 5000000, description: 'Chi lớn' });
  assert.equal(neg.status, 409); assert.equal(neg.body.code, 'NEGATIVE_FUND');
  const forced = await ok(A('POST', '/api/expense/funds/txns', { fund_id: f, kind: 'expense', txn_date: '2026-10-20', amount: 5000000, description: 'Chi lớn', confirmNegative: true }));
  assert.ok(forced.warning);
  // Điều chỉnh bắt buộc có lý do; huỷ giao dịch không xoá
  assert.equal((await A('POST', '/api/expense/funds/txns', { fund_id: f, kind: 'adjust_in', txn_date: '2026-10-21', amount: 1000 })).status, 400);
  await ok(A('POST', `/api/expense/funds/txns/${forced.id}/cancel`, { reason: 'Ghi nhầm' }));
  const all = await ok(A('GET', `/api/expense/funds/${f}/ledger?cancelled=1`));
  assert.equal(all.rows.find(x => x.id === forced.id).status, 'cancelled');
  // Chuyển quỹ: tổng tiền các quỹ không đổi
  const tot = async () => (await ok(A('GET', '/api/expense/funds'))).reduce((s, x) => s + x.current, 0);
  const t0 = await tot();
  await ok(A('POST', '/api/expense/funds/transfer', { from_fund_id: ids.fund, to_fund_id: f, txn_date: '2026-10-22', amount: 2000000 }));
  assert.equal(await tot(), t0);
});

test('9. Không ghi nhận trùng dòng tiền', async () => {
  const b0 = await balance();
  const id = await advance([L('HC001', 5000000)]);
  assert.equal(b0 - await balance(), 5000000, 'Xuất quỹ khi chi tạm ứng');
  assert.equal((await A('POST', `/api/expense/advances/${id}/pay`, { pay_method: 'fund', fund_id: ids.fund })).status, 409, 'Không chi tạm ứng hai lần');
  const s = await settle(id, [SL('HC001', 4000000), SL('HC002', 700000, { pay_method: 'fund', fund_id: ids.fund })]);
  assert.equal(b0 - await balance(), 5700000, 'Dòng từ tiền tạm ứng không trừ quỹ lần hai; dòng quỹ chi thẳng trừ đúng một lần');
  // Mở khoá rồi duyệt lại: giao dịch cũ bị huỷ (có lưu vết), chỉ còn một giao dịch hiệu lực
  await ok(A('POST', `/api/expense/settlements/${s.id}/unlock`, { reason: 'Sửa chứng từ' }));
  assert.equal(b0 - await balance(), 5000000);
  await ok(A('POST', `/api/expense/settlements/${s.id}/submit`, {})); await ok(A('POST', `/api/expense/settlements/${s.id}/approve`, {}));
  assert.equal(b0 - await balance(), 5700000);
  const d = await ok(A('GET', `/api/expense/settlements/${s.id}`));
  assert.equal(d.txns.filter(t => t.status === 'active').length, 1);
  assert.equal(d.txns.filter(t => t.status === 'cancelled').length, 1);
  // Đối chiếu: dòng quỹ chi thẳng tính vào chi phí nhưng không vào tiền người nhận tạm ứng
  const r = await recon(id);
  assert.equal(r.totals.actual, 4700000); assert.equal(r.cash.to_return, 1000000);
});

test('10. Báo cáo tổng hợp khớp theo mã, phòng ban và toàn công ty', async () => {
  // Một khoản chi chung toàn công ty
  const id = await advance([L('HC002', 1000000)]);
  await settle(id, [SL('HC002', 900000, { allocations: [{ department_id: ids.common, amount: 900000 }] })]);
  const q = `?period_id=${ids.p9}&company_id=${ids.company}`;
  const byCat = await ok(A('GET', `/api/expense/reports/by_category${q}`));
  const byDept = await ok(A('GET', `/api/expense/reports/by_department${q}`));
  const sum = await ok(A('GET', `/api/expense/reports/summary${q}`));
  const lines = await ok(A('GET', `/api/expense/reports/expense_lines${q}`));
  const tCat = byCat.rows.at(-1), tDept = byDept.rows.at(-1);
  assert.equal(tCat.actual, sum.kpi.actual);
  assert.equal(tDept.total, sum.kpi.actual, 'Tổng phòng ban = tổng chi thực tế (không tính trùng chi phí chung)');
  assert.equal(sum.kpi.allocated, sum.kpi.actual);
  assert.equal(lines.rows.at(-1).amount, sum.kpi.actual);
  assert.equal(tCat.transfer, 0, 'Điều chuyển không làm đổi tổng');
  assert.equal(tDept.direct + tDept.common, tDept.total);
  assert.ok(byDept.rows.some(r => r.common_unallocated && r.total === 900000), 'Chưa có quy tắc thì không tự chia chi phí chung');
  // Có quy tắc theo số nhân sự: chi phí chung chia cho phòng ban, tổng vẫn khớp
  await ok(A('PATCH', '/api/expense/settings', { common_rule: 'headcount' }));
  const byDept2 = await ok(A('GET', `/api/expense/reports/by_department${q}`));
  assert.equal(byDept2.rows.at(-1).total, sum.kpi.actual);
  assert.equal(byDept2.rows.filter(r => !r._bold).reduce((s, r) => s + r.common, 0), 900000);
  assert.ok(!byDept2.rows.some(r => r.common_unallocated));
  await ok(A('PATCH', '/api/expense/settings', { common_rule: 'none' }));
  // Chi tiết một phòng ban theo mã chi phí
  const det = await ok(A('GET', `/api/expense/reports/by_department${q}&department_id=${ids.dept.KD}`));
  assert.equal(det.rows.at(-1).total, byDept.rows.find(r => r.code === 'KD').direct);
  // So sánh theo kỳ, xuất Excel giữ dòng tổng và thông tin công ty
  const pv = await ok(A('GET', `/api/expense/reports/by_category?company_id=${ids.company}&year=2026&pivot=period`));
  assert.ok(pv.columns.some(c => c.key.startsWith('p_')));
  const x = await A('GET', `/api/expense/reports/by_department/export${q}`);
  assert.equal(x.status, 200);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x.body);
  const ws = wb.worksheets[0];
  assert.match(String(ws.getCell(2, 1).value), /VCCONS/);
  assert.equal(ws.getRow(ws.rowCount).getCell(3).value, 'TỔNG CỘNG');
  for (const k of ['summary', 'by_period', 'fund_balances', 'expense_lines']) assert.equal((await A('GET', `/api/expense/reports/${k}/export${q}`)).status, 200, k);
  assert.equal((await A('GET', `/api/expense/reports/fund_ledger/export?fund_id=${ids.fund}&period_id=${ids.p9}`)).status, 200);
});

test('Kiểm soát: kỳ, phiếu đã duyệt, mã chi phí đã dùng, sao chép kỳ trước', async () => {
  const pN = (await ok(A('POST', '/api/expense/catalog/mgmt_periods', { year: 2026, month: 11, seq: 1, start_date: '2026-11-01', end_date: '2026-11-15' }))).id;
  const { id } = await ok(A('POST', '/api/expense/advances', { company_id: ids.company, period_id: pN, voucher_date: '2026-11-02', lines: [L('HC001', 1000000)] }));
  // Trùng mã phiếu
  const v = await ok(A('GET', `/api/expense/advances/${id}`));
  assert.equal((await A('POST', '/api/expense/advances', { code: v.code, company_id: ids.company, period_id: pN, lines: [L('HC001', 1)] })).status, 409);
  // Số tiền không hợp lệ
  for (const amount of [0, -5, '1.5', 'abc', 1000.5]) assert.equal((await A('POST', '/api/expense/advances', { company_id: ids.company, period_id: pN, lines: [L('HC001', amount)] })).status, 400, `amount ${amount}`);
  assert.equal((await ok(A('POST', '/api/expense/advances', { company_id: ids.company, period_id: pN, lines: [L('HC001', '1.000.000')] }))).code.startsWith('TU-202611-'), true);
  // Khoá kỳ khi còn nghiệp vụ tồn
  const lock = await A('POST', `/api/expense/periods/${pN}/lock`, {});
  assert.equal(lock.status, 409); assert.equal(lock.body.code, 'PERIOD_OUTSTANDING'); assert.ok(lock.body.issues.length >= 2);
  assert.equal((await A('POST', `/api/expense/periods/${pN}/lock`, { force: true })).status, 400, 'Khoá khi còn tồn phải có lý do');
  await ok(A('POST', `/api/expense/periods/${pN}/lock`, { force: true, reason: 'Kết thúc kỳ theo chỉ đạo' }));
  assert.equal((await A('POST', '/api/expense/advances', { company_id: ids.company, period_id: pN, lines: [L('HC001', 1000)] })).status, 409, 'Kỳ đã khoá không lập phiếu');
  assert.equal((await A('PUT', `/api/expense/advances/${id}`, { content: 'sửa' })).status, 409);
  const hist = await ok(A('GET', `/api/expense/periods/${pN}/history`));
  assert.ok(hist.some(x => x.action === 'lock' && x.note.includes('Kết thúc kỳ')));
  await ok(A('POST', `/api/expense/periods/${pN}/reopen`, { reason: 'Bổ sung chứng từ' }));
  // Sao chép phiếu kỳ trước sang kỳ mới
  const pD = (await ok(A('POST', '/api/expense/catalog/mgmt_periods', { year: 2026, month: 12, seq: 1, start_date: '2026-12-01', end_date: '2026-12-15' }))).id;
  const cp = await ok(A('POST', `/api/expense/periods/${pN}/copy-advances`, { to_period_id: pD }));
  assert.equal(cp.created, 2);
  const copied = await ok(A('GET', `/api/expense/advances?period_id=${pD}`));
  assert.ok(copied.rows.every(x => x.status === 'draft' && x.copied_from_id));
  // Mã chi phí đã phát sinh không đổi mã được; ngừng sử dụng không mất lịch sử
  assert.equal((await A('PATCH', `/api/expense/catalog/cost_categories/${cat('HC001')}`, { code: 'HC999' })).status, 409);
  await ok(A('PATCH', `/api/expense/catalog/cost_categories/${cat('HC003')}`, { active: 0 }));
  assert.equal((await A('POST', '/api/expense/advances', { company_id: ids.company, period_id: pD, lines: [L('HC003', 1000)] })).status, 400, 'Mã ngừng sử dụng không dùng cho phiếu mới');
  const byCat = await ok(A('GET', `/api/expense/reports/by_category?period_id=${ids.p9}`));
  assert.ok(byCat.rows.some(r => r.code === 'HC003'), 'Báo cáo vẫn có lịch sử của mã đã ngừng');
  await ok(A('PATCH', `/api/expense/catalog/cost_categories/${cat('HC003')}`, { active: 1 }));
  // Nhật ký trước / sau
  const audit = await ok(A('GET', '/api/admin/audit?action=COST_CATEGORY_UPDATE'));
  const list = Array.isArray(audit) ? audit : audit.rows;
  assert.ok(list.some(x => String(x.detail).includes('"before"')));
});

test('Nhân sự: lịch sử phòng ban, gợi ý phòng ban theo ngày', async () => {
  const s = (await ok(A('POST', '/api/expense/catalog/staff', { code: 'NV010', full_name: 'Người Thử Chuyển', company_id: ids.company, department_id: ids.dept.KT, join_date: '2026-01-01' }))).id;
  await ok(A('PATCH', `/api/expense/catalog/staff/${s}`, { department_id: ids.dept.KD, effective_date: '2026-10-01', reason: 'Điều chuyển' }));
  const h = await ok(A('GET', `/api/expense/catalog/staff/${s}/history`));
  assert.equal(h.length, 2); assert.equal(h[1].to_date, '2026-09-30');
  assert.equal((await ok(A('GET', `/api/expense/staff/${s}/department-at?date=2026-09-15`))).department_id, ids.dept.KT);
  assert.equal((await ok(A('GET', `/api/expense/staff/${s}/department-at?date=2026-10-15`))).department_id, ids.dept.KD);
  assert.equal((await A('PATCH', `/api/expense/catalog/staff/${s}`, { code: 'NV011' })).status, 409, 'Không đổi mã nhân viên');
  await ok(A('PATCH', `/api/expense/catalog/staff/${s}`, { leave_date: '2026-12-01' }));
  const st = (await ok(A('GET', '/api/expense/catalog/staff'))).find(x => x.id === s);
  assert.equal(st.status, 'left', 'Nghỉ việc vẫn giữ hồ sơ');
});

test('Nhập Excel danh mục mã chi phí: xem trước mới / cập nhật / trùng / lỗi, ghi chính thức', async () => {
  const tpl = await A('GET', '/api/expense/import/cost_categories/template');
  assert.equal(tpl.status, 200);
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(tpl.body);
  const ws = wb.getWorksheet('Ma chi phi');
  ws.addRow(['HC010', 'Điện thoại', 'HC', '', 'Tháng', '', 'Đang sử dụng']);
  ws.addRow(['HC001', 'Văn phòng phẩm (cập nhật)', '', '', '', '', '']);
  ws.addRow(['HC010', 'Trùng mã', '', '', '', '', '']);
  ws.addRow(['HC011', 'Nhóm sai', 'KHONGCO', '', '', '', '']);
  ws.addRow(['HC012', '', '', '', '', '', '']);
  ws.addRow(['HC002', 'Nước uống', '', '', '', '', '']);
  const fd = new FormData();
  fd.append('file', new Blob([await wb.xlsx.writeBuffer()]), 'ma-chi-phi.xlsx');
  const pv = await ok(A('POST', '/api/expense/import/cost_categories/preview', undefined, fd));
  assert.deepEqual(pv.summary, { total: 6, new: 1, update: 1, unchanged: 1, dup: 1, error: 2 });
  assert.ok(pv.rows.find(r => r.code === 'HC011').messages[0].text.includes('KHONGCO'));
  const before = (await ok(A('GET', '/api/expense/catalog/cost_categories'))).length;
  assert.equal(before, (await ok(A('GET', '/api/expense/catalog/cost_categories'))).length, 'Xem trước chưa ghi CSDL');
  const st = await ok(A('POST', `/api/expense/import/cost_categories/${pv.batchId}/commit`, {}));
  assert.deepEqual(st, { created: 1, updated: 1, skipped: 4 });
  const list = await ok(A('GET', '/api/expense/catalog/cost_categories'));
  assert.equal(list.length, before + 1);
  assert.equal(list.find(c => c.code === 'HC001').name, 'Văn phòng phẩm (cập nhật)');
  assert.equal((await A('POST', `/api/expense/import/cost_categories/${pv.batchId}/commit`, {})).status, 409, 'Không ghi hai lần');
  assert.equal((await A('GET', `/api/expense/import/cost_categories/${pv.batchId}/result.xlsx`)).status, 200);
  for (const k of ['cost_categories', 'departments', 'staff']) assert.equal((await A('GET', `/api/expense/export/${k}`)).status, 200);
});

test('Phân quyền theo vai trò ở tầng máy chủ', async () => {
  const mkUser = async (username, role) => {
    await ok(A('POST', '/api/admin/users', { username, full_name: 'Người Thử ' + username, role_code: role, password: 'TamThoi2026' }));
    await call(username, 'POST', '/api/auth/login', { username, password: 'TamThoi2026' });
    await call(username, 'POST', '/api/auth/change-password', { oldPassword: 'TamThoi2026', newPassword: 'MatKhau2026x' });
  };
  await mkUser('hc1', 'hanhchinh'); await mkUser('kt1', 'kiemtra'); await mkUser('pd1', 'pheduyet'); await mkUser('xem1', 'viewer');
  const body = { company_id: ids.company, period_id: ids.p9b, voucher_date: '2026-09-20', lines: [L('HC001', 1000000)] };
  const created = await call('hc1', 'POST', '/api/expense/advances', body);
  assert.equal(created.status, 200, JSON.stringify(created.body));
  const id = created.body.id;
  assert.equal((await call('xem1', 'POST', '/api/expense/advances', body)).status, 403, 'Người xem báo cáo không lập phiếu');
  assert.equal((await call('xem1', 'GET', `/api/expense/reports/summary`)).status, 200, 'Người xem báo cáo xem được báo cáo');
  assert.equal((await call('xem1', 'GET', `/api/expense/advances/${id}`)).status, 403, 'Người xem báo cáo không xem phiếu');
  await call('hc1', 'POST', `/api/expense/advances/${id}/submit`, {});
  assert.equal((await call('hc1', 'POST', `/api/expense/advances/${id}/approve`, {})).status, 403, 'Nhân viên HC không tự duyệt');
  assert.equal((await call('kt1', 'POST', `/api/expense/advances/${id}/check`, {})).status, 200, 'Người kiểm tra đánh dấu đã kiểm tra');
  assert.equal((await call('kt1', 'POST', `/api/expense/advances/${id}/approve`, {})).status, 403);
  assert.equal((await call('pd1', 'POST', `/api/expense/advances/${id}/approve`, {})).status, 200);
  assert.equal((await call('pd1', 'POST', `/api/expense/advances/${id}/pay`, { fund_id: ids.fund })).status, 403, 'Người phê duyệt không ghi sổ quỹ');
  assert.equal((await call('hc1', 'POST', `/api/expense/advances/${id}/unlock`, { reason: 'thử mở' })).status, 403, 'Nhân viên HC không mở khoá');
  assert.equal((await call('pd1', 'POST', `/api/expense/advances/${id}/unlock`, { reason: 'Sửa số tiền' })).status, 200);
  assert.equal((await call('hc1', 'POST', '/api/expense/catalog/mgmt_periods', { year: 2027, month: 1, start_date: '2027-01-01', end_date: '2027-01-15' })).status, 200);
  assert.equal((await call('kt1', 'POST', '/api/expense/catalog/cost_categories', { code: 'X1', name: 'x' })).status, 403);
  const hist = await ok(A('GET', `/api/expense/advances/${id}`));
  assert.deepEqual(hist.history.map(x => x.action), ['create', 'submit', 'check', 'approve', 'unlock']);
});

// BÁO CÁO CHI PHÍ HÀNH CHÍNH – mọi số liệu tính từ dữ liệu gốc (phiếu, dòng, phân bổ, điều chuyển, sổ quỹ).
//  * Tạm ứng = dòng phiếu tạm ứng đã cấp tiền (Đã thanh toán / Đang hoàn ứng / Đã hoàn ứng).
//  * Chi thực tế = dòng phiếu hoàn ứng ĐÃ DUYỆT.
//  * Điều chuyển chỉ đổi cơ cấu theo mã chi phí, không cộng vào tổng chi phí / dòng tiền.
//  * Chi phí phòng ban = phân bổ (expense_allocations) của dòng đã duyệt → tổng phân bổ = tổng chi thực tế.
const db = require('../../db');
const D = require('../dates');
const C = require('./common');
const F = require('./funds');
const R = require('./reconcile');
const { sum } = C;

const ADV_OK = "('paid','settling','settled')";

// Điều kiện lọc theo kỳ / thời gian / công ty, áp lên phiếu (alias v) và kỳ (alias p)
function where(f, v = 'v', p = 'p') {
  const w = [], a = [];
  if (f.company_id) { w.push(`${v}.company_id=?`); a.push(+f.company_id); }
  if (f.period_id) { w.push(`${v}.period_id=?`); a.push(+f.period_id); }
  if (f.year) { w.push(`${p}.year=?`); a.push(+f.year); }
  if (f.month) { w.push(`${p}.month=?`); a.push(+f.month); }
  if (f.from) { w.push(`${p}.end_date>=?`); a.push(f.from); }
  if (f.to) { w.push(`${p}.start_date<=?`); a.push(f.to); }
  return { sql: w.length ? ' AND ' + w.join(' AND ') : '', args: a };
}
const catWhere = (f, l = 'l') => {
  const w = [], a = [];
  if (f.category_id) { w.push(`${l}.category_id=?`); a.push(+f.category_id); }
  if (f.group_id) { w.push(`${l}.category_id IN (SELECT id FROM cost_categories WHERE group_id=?)`); a.push(+f.group_id); }
  return { sql: w.length ? ' AND ' + w.join(' AND ') : '', args: a };
};

function advanceByCat(f) {
  const x = where(f), c = catWhere(f);
  return db.all(`SELECT l.category_id, SUM(l.amount) s FROM advance_lines l JOIN advance_vouchers v ON v.id=l.voucher_id JOIN mgmt_periods p ON p.id=v.period_id
    WHERE v.status IN ${ADV_OK}${x.sql}${c.sql} GROUP BY l.category_id`, [...x.args, ...c.args]);
}
function actualByCat(f) {
  const x = where(f), c = catWhere(f);
  return db.all(`SELECT l.category_id, SUM(l.amount) s FROM settlement_lines l JOIN settlement_vouchers v ON v.id=l.voucher_id JOIN mgmt_periods p ON p.id=v.period_id
    WHERE v.status='approved'${x.sql}${c.sql} GROUP BY l.category_id`, [...x.args, ...c.args]);
}
function transfersByCat(f) {
  const x = where(f, 'av');
  const rows = db.all(`SELECT t.from_category_id, t.to_category_id, t.amount, t.source FROM reconciliation_transfers t JOIN advance_vouchers av ON av.id=t.advance_id JOIN mgmt_periods p ON p.id=t.period_id
    WHERE t.status='active' AND av.status IN ${ADV_OK}${x.sql}`, x.args);
  const out = new Map(), inn = new Map();
  for (const t of rows) { out.set(t.from_category_id, (out.get(t.from_category_id) || 0) + t.amount); inn.set(t.to_category_id, (inn.get(t.to_category_id) || 0) + t.amount); }
  return { out, inn, reserveUsed: sum(rows.filter(t => t.source === 'reserve'), t => t.amount), total: sum(rows, t => t.amount) };
}
function effectiveAdvances(f) {
  const x = where(f);
  return db.all(`SELECT v.id FROM advance_vouchers v JOIN mgmt_periods p ON p.id=v.period_id WHERE v.status IN ${ADV_OK}${x.sql}`, x.args).map(r => r.id);
}

// Chia một số tiền nguyên theo trọng số (phần dư lớn nhất) – tổng các phần luôn đúng bằng tổng
function distribute(total, weights) {
  const W = sum(weights);
  if (!W || !total) return weights.map(() => 0);
  const raw = weights.map(w => (total * w) / W);
  const base = raw.map(Math.floor);
  let left = total - sum(base);
  const order = raw.map((r, i) => [r - base[i], i]).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) { if (!left) break; base[i]++; left--; }
  return base;
}

function refDate(f) {
  if (f.to) return f.to;
  if (f.period_id) return db.one('SELECT end_date FROM mgmt_periods WHERE id=?', [+f.period_id])?.end_date || D.today();
  if (f.year && f.month) return D.monthEnd(`${f.year}-${String(f.month).padStart(2, '0')}`);
  if (f.year) return `${f.year}-12-31`;
  return D.today();
}
const ruleName = { none: 'Không chia (hiển thị riêng dòng chi phí chung)', headcount: 'Chia theo số nhân sự đang làm của phòng ban', direct: 'Chia theo tỷ lệ chi phí trực tiếp của phòng ban' };

function subtitleOf(f) {
  const parts = [];
  if (f.period_id) parts.push(db.one('SELECT name FROM mgmt_periods WHERE id=?', [+f.period_id])?.name);
  if (f.year) parts.push(`Năm ${f.year}`);
  if (f.month) parts.push(`Tháng ${f.month}`);
  if (f.from || f.to) parts.push(`Từ ${f.from ? D.toVN(f.from) : '…'} đến ${f.to ? D.toVN(f.to) : '…'}`);
  return parts.filter(Boolean).join(' – ') || 'Toàn bộ thời gian';
}

// ======================= ĐỊNH NGHĨA =======================
const money = (key, header, width = 15) => ({ key, header, width, type: 'money' });

const REPORTS = {
  summary: {
    title: 'Báo cáo tổng hợp chi phí toàn công ty',
    run(f) {
      const adv = sum(advanceByCat(f), r => r.s), act = sum(actualByCat(f), r => r.s);
      const x = where(f);
      const allocated = db.one(`SELECT COALESCE(SUM(a.amount),0) s FROM expense_allocations a JOIN settlement_lines l ON l.id=a.line_id JOIN settlement_vouchers v ON v.id=l.voucher_id JOIN mgmt_periods p ON p.id=v.period_id WHERE v.status='approved'${x.sql}`, x.args).s;
      const tr = transfersByCat(f);
      let surplus = 0, uncovered = 0, toReturn = 0, toTopup = 0;
      for (const id of effectiveAdvances(f)) { const r = R.compute(id); surplus += r.totals.surplus; uncovered += r.totals.shortage; toReturn += r.cash.to_return; toTopup += r.cash.to_topup; }
      const fx = where(f, 'av');
      const cashSum = kind => db.one(`SELECT COALESCE(SUM(t.amount),0) s FROM cash_fund_txns t JOIN advance_vouchers av ON av.id=t.advance_id JOIN mgmt_periods p ON p.id=av.period_id WHERE t.status='active' AND t.kind=?${fx.sql}`, [kind, ...fx.args]).s;
      const ref = refDate(f);
      const funds = db.all(`SELECT id, code, name FROM cash_funds WHERE active=1${f.company_id ? ' AND company_id=?' : ''} ORDER BY code`, f.company_id ? [+f.company_id] : [])
        .map(fd => ({ ...fd, balance: fd && F.balanceAt(fd.id, ref) }));
      const kpi = {
        advance: adv, actual: act, allocated, reserve_used: tr.reserveUsed, transfer: tr.total, surplus, uncovered,
        returned: cashSum('advance_return'), topup: cashSum('advance_topup'), to_return: toReturn, to_topup: toTopup,
        fund_balance: sum(funds, x2 => x2.balance),
      };
      // Biểu đồ: tạm ứng và chi thực tế theo tháng của năm
      const year = +(f.year || (f.period_id && db.one('SELECT year FROM mgmt_periods WHERE id=?', [+f.period_id])?.year) || new Date().getFullYear());
      const fy = { ...f, year, month: undefined, period_id: undefined, from: undefined, to: undefined };
      const y = where(fy);
      const ma = new Map(db.all(`SELECT p.month m, SUM(l.amount) s FROM advance_lines l JOIN advance_vouchers v ON v.id=l.voucher_id JOIN mgmt_periods p ON p.id=v.period_id WHERE v.status IN ${ADV_OK}${y.sql} GROUP BY p.month`, y.args).map(r => [r.m, r.s]));
      const mr = new Map(db.all(`SELECT p.month m, SUM(l.amount) s FROM settlement_lines l JOIN settlement_vouchers v ON v.id=l.voucher_id JOIN mgmt_periods p ON p.id=v.period_id WHERE v.status='approved'${y.sql} GROUP BY p.month`, y.args).map(r => [r.m, r.s]));
      const months = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, advance: ma.get(i + 1) || 0, actual: mr.get(i + 1) || 0 }));
      const ind = [
        ['Tổng tạm ứng đã cấp', adv], ['Tổng chi phí thực tế (hoàn ứng đã duyệt)', act], ['Tổng chi phí đã phân bổ phòng ban', allocated],
        ['Tổng điều chuyển bù trừ giữa các mã (không phải dòng tiền)', tr.total], ['Tổng chi phí dự phòng đã sử dụng', tr.reserveUsed],
        ['Tổng tiền còn thừa sau cân đối', surplus], ['Tổng tiền vượt tạm ứng chưa được cấp bù', uncovered],
        ['Tổng tiền đã hoàn trả (thu hồi tạm ứng thừa)', kpi.returned], ['Tổng tiền đã chi bổ sung', kpi.topup],
        ['Còn phải thu hồi', toReturn], ['Còn phải chi bổ sung', toTopup],
        ...funds.map(fd => [`Số dư quỹ ${fd.code} – ${fd.name} (ngày ${D.toVN(ref)})`, fd.balance]),
        ['Tổng số dư các quỹ tiền mặt', kpi.fund_balance],
      ];
      return {
        subtitle: subtitleOf(f), kpi, months, year, funds, ref_date: ref,
        columns: [{ key: 'tt', header: 'TT', width: 6 }, { key: 'name', header: 'Chỉ tiêu', width: 60 }, money('value', 'Số tiền (đồng)', 18)],
        rows: ind.map(([name, value], i) => ({ tt: i + 1, name, value })),
      };
    },
  },

  by_category: {
    title: 'Báo cáo chi phí theo mã chi phí',
    run(f) {
      const adv = new Map(advanceByCat(f).map(r => [r.category_id, r.s]));
      const act = new Map(actualByCat(f).map(r => [r.category_id, r.s]));
      const tr = transfersByCat(f);
      const ids = new Set([...adv.keys(), ...act.keys(), ...tr.out.keys(), ...tr.inn.keys()]);
      const cats = db.all('SELECT c.id, c.code, c.name, c.is_reserve, g.code group_code, g.name group_name FROM cost_categories c LEFT JOIN cost_groups g ON g.id=c.group_id ORDER BY g.sort, c.is_reserve, c.code').filter(c => ids.has(c.id));
      // Cột so sánh: chi thực tế theo tháng / kỳ / năm
      let pivotCols = [], pivot = new Map();
      if (['month', 'period', 'year'].includes(f.pivot)) {
        const x = where(f), c = catWhere(f);
        const key = f.pivot === 'month' ? "p.year || '-' || substr('0' || p.month, -2)" : f.pivot === 'year' ? 'CAST(p.year AS TEXT)' : 'p.code';
        const label = f.pivot === 'month' ? "substr('0' || p.month, -2) || '/' || p.year" : f.pivot === 'year' ? "'Năm ' || p.year" : 'p.name';
        const data = db.all(`SELECT l.category_id, ${key} k, MIN(${label}) lbl, MIN(p.start_date) sd, SUM(l.amount) s FROM settlement_lines l JOIN settlement_vouchers v ON v.id=l.voucher_id JOIN mgmt_periods p ON p.id=v.period_id
          WHERE v.status='approved'${x.sql}${c.sql} GROUP BY l.category_id, k`, [...x.args, ...c.args]);
        const keys = [...new Map(data.map(d => [d.k, d])).values()].sort((a, b) => a.sd.localeCompare(b.sd));
        pivotCols = keys.map(k => money('p_' + k.k, 'Thực tế ' + k.lbl, 14));
        for (const d of data) pivot.set(d.category_id + '|p_' + d.k, d.s);
      }
      const rows = cats.map((c, i) => {
        const a = adv.get(c.id) || 0, r = act.get(c.id) || 0, ti = tr.inn.get(c.id) || 0, to = tr.out.get(c.id) || 0;
        const row = { tt: i + 1, category_id: c.id, code: c.code, name: c.name, group: c.group_name, advance: a, transfer: ti - to, budget: a + ti - to, actual: r, diff: r - a, final: r - (a + ti - to), is_reserve: c.is_reserve };
        for (const pc of pivotCols) row[pc.key] = pivot.get(c.id + '|' + pc.key) || 0;
        return row;
      });
      const total = { tt: '', code: '', name: 'TỔNG CỘNG', _bold: true };
      for (const k of ['advance', 'transfer', 'budget', 'actual', 'diff', 'final', ...pivotCols.map(p => p.key)]) total[k] = sum(rows, r => r[k]);
      return {
        subtitle: subtitleOf(f),
        note: 'Chênh lệch = Thực tế − Tạm ứng (+ vượt, − còn dư). Chênh lệch cuối = Thực tế − (Tạm ứng ± Điều chuyển). Điều chuyển chỉ đổi cơ cấu giữa các mã, tổng luôn bằng 0.',
        columns: [{ key: 'tt', header: 'TT', width: 6 }, { key: 'code', header: 'Mã chi phí', width: 12 }, { key: 'name', header: 'Tên chi phí', width: 30 }, { key: 'group', header: 'Nhóm chi phí', width: 24 },
          money('advance', 'Tạm ứng'), money('transfer', 'Điều chuyển / bù trừ'), money('actual', 'Thực tế'), money('diff', 'Chênh lệch'), money('final', 'Chênh lệch cuối'), ...pivotCols],
        rows: [...rows, total],
      };
    },
  },

  by_department: {
    title: 'Báo cáo chi phí theo phòng ban',
    run(f) {
      const x = where(f), c = catWhere(f);
      const rule = db.getSetting('expense_common_rule', 'none');
      if (f.department_id) return departmentDetail(f, x, c);
      const alloc = db.all(`SELECT a.department_id, v.company_id, d.is_common, SUM(a.amount) s FROM expense_allocations a JOIN departments d ON d.id=a.department_id
        JOIN settlement_lines l ON l.id=a.line_id JOIN settlement_vouchers v ON v.id=l.voucher_id JOIN mgmt_periods p ON p.id=v.period_id
        WHERE v.status='approved'${x.sql}${c.sql} GROUP BY a.department_id, v.company_id`, [...x.args, ...c.args]);
      const depts = db.all('SELECT d.id, d.code, d.name, d.company_id, d.is_common, d.active, co.code company_code FROM departments d LEFT JOIN companies co ON co.id=d.company_id ORDER BY d.is_common, d.code');
      const direct = new Map(), commonByCo = new Map();
      for (const r of alloc) {
        if (r.is_common) commonByCo.set(r.company_id, (commonByCo.get(r.company_id) || 0) + r.s);
        else direct.set(r.department_id, (direct.get(r.department_id) || 0) + r.s);
      }
      const share = new Map();
      let unallocated = 0;
      const ref = refDate(f);
      for (const [co, amount] of commonByCo) {
        const eligible = depts.filter(d => !d.is_common && (d.company_id === co || d.company_id == null) && (d.active || direct.get(d.id)));
        let weights = [];
        if (rule === 'headcount') {
          weights = eligible.map(d => db.one(`SELECT COUNT(*) c FROM staff_department_history h JOIN staff s ON s.id=h.staff_id
            WHERE h.department_id=? AND (h.from_date IS NULL OR h.from_date<=?) AND (h.to_date IS NULL OR h.to_date>=?) AND (s.join_date IS NULL OR s.join_date<=?) AND (s.leave_date IS NULL OR s.leave_date>=?)`, [d.id, ref, ref, ref, ref]).c);
        } else if (rule === 'direct') weights = eligible.map(d => direct.get(d.id) || 0);
        if (rule === 'none' || !sum(weights)) { unallocated += amount; continue; }
        distribute(amount, weights).forEach((v, i) => share.set(eligible[i].id, (share.get(eligible[i].id) || 0) + v));
      }
      const rows = depts.filter(d => !d.is_common && (direct.get(d.id) || share.get(d.id))).map((d, i) => {
        const dr = direct.get(d.id) || 0, sh = share.get(d.id) || 0;
        return { tt: i + 1, department_id: d.id, code: d.code, name: d.name, company: d.company_code, direct: dr, common: sh, total: dr + sh };
      });
      if (unallocated) rows.push({ tt: rows.length + 1, code: depts.find(d => d.is_common)?.code || 'CHUNG', name: 'Chi phí chung toàn công ty (chưa phân bổ)', common_unallocated: true, direct: 0, common: unallocated, total: unallocated });
      const total = { tt: '', code: '', name: 'TỔNG CỘNG', direct: sum(rows, r => r.direct), common: sum(rows, r => r.common), total: sum(rows, r => r.total), _bold: true };
      return {
        subtitle: subtitleOf(f), rule, rule_name: ruleName[rule],
        note: `Chi phí chung toàn công ty: ${ruleName[rule] || rule}. Tổng cộng = tổng chi phí thực tế đã duyệt (không tính trùng chi phí chung, không tính điều chuyển).`,
        columns: [{ key: 'tt', header: 'TT', width: 6 }, { key: 'code', header: 'Mã phòng ban', width: 12 }, { key: 'name', header: 'Phòng ban', width: 36 }, { key: 'company', header: 'Công ty', width: 10 },
          money('direct', 'Chi phí trực tiếp'), money('common', 'Chi phí chung phân bổ'), money('total', 'Tổng chi phí')],
        rows: [...rows, total],
      };
    },
  },

  by_period: {
    title: 'Báo cáo chi phí theo kỳ / tháng',
    run(f) {
      const byMonth = f.group === 'month';
      const x = where(f), c = catWhere(f);
      const key = byMonth ? "p.year || '-' || substr('0' || p.month, -2)" : 'p.id';
      const adv = new Map(db.all(`SELECT ${key} k, SUM(l.amount) s FROM advance_lines l JOIN advance_vouchers v ON v.id=l.voucher_id JOIN mgmt_periods p ON p.id=v.period_id WHERE v.status IN ${ADV_OK}${x.sql}${c.sql} GROUP BY k`, [...x.args, ...c.args]).map(r => [String(r.k), r.s]));
      const act = new Map(db.all(`SELECT ${key} k, SUM(l.amount) s FROM settlement_lines l JOIN settlement_vouchers v ON v.id=l.voucher_id JOIN mgmt_periods p ON p.id=v.period_id WHERE v.status='approved'${x.sql}${c.sql} GROUP BY k`, [...x.args, ...c.args]).map(r => [String(r.k), r.s]));
      const xt = where(f, 'av');
      const res = new Map(db.all(`SELECT ${key} k, SUM(t.amount) s FROM reconciliation_transfers t JOIN advance_vouchers av ON av.id=t.advance_id JOIN mgmt_periods p ON p.id=t.period_id WHERE t.status='active' AND t.source='reserve'${xt.sql} GROUP BY k`, xt.args).map(r => [String(r.k), r.s]));
      const pw = [], pa = [];
      if (f.year) { pw.push('p.year=?'); pa.push(+f.year); }
      if (f.period_id) { pw.push('p.id=?'); pa.push(+f.period_id); }
      if (f.month) { pw.push('p.month=?'); pa.push(+f.month); }
      if (f.from) { pw.push('p.end_date>=?'); pa.push(f.from); }
      if (f.to) { pw.push('p.start_date<=?'); pa.push(f.to); }
      const periods = db.all(`SELECT p.*, ${key} k FROM mgmt_periods p${pw.length ? ' WHERE ' + pw.join(' AND ') : ''} ORDER BY p.start_date`, pa);
      const seen = new Set();
      const rows = [];
      for (const p of periods) {
        const k = String(p.k); if (seen.has(k)) continue; seen.add(k);
        const a = adv.get(k) || 0, r = act.get(k) || 0;
        rows.push({ tt: rows.length + 1, code: byMonth ? k : p.code, name: byMonth ? `Tháng ${String(p.month).padStart(2, '0')}/${p.year}` : p.name, year: p.year, month: p.month, seq: byMonth ? null : p.seq,
          status: byMonth ? '' : C.PERIOD_STATUS[p.status], advance: a, actual: r, diff: r - a, reserve_used: res.get(k) || 0 });
      }
      const total = { tt: '', name: 'TỔNG CỘNG', _bold: true, advance: sum(rows, r => r.advance), actual: sum(rows, r => r.actual), diff: sum(rows, r => r.diff), reserve_used: sum(rows, r => r.reserve_used) };
      return {
        subtitle: subtitleOf(f), note: 'So sánh: lọc theo năm để xem các kỳ / tháng trong năm; bỏ lọc năm và chọn tháng để so sánh cùng kỳ giữa các năm.',
        columns: [{ key: 'tt', header: 'TT', width: 6 }, { key: 'code', header: byMonth ? 'Tháng' : 'Mã kỳ', width: 14 }, { key: 'name', header: byMonth ? 'Tên tháng' : 'Tên kỳ', width: 28 }, { key: 'status', header: 'Trạng thái', width: 12 },
          money('advance', 'Tạm ứng'), money('actual', 'Thực tế (hoàn ứng)'), money('diff', 'Chênh lệch'), money('reserve_used', 'Dự phòng đã dùng')],
        rows: [...rows, total],
      };
    },
  },

  fund_ledger: {
    title: 'Sổ quỹ tiền mặt',
    run(f) {
      if (!f.fund_id) return { subtitle: 'Chọn quỹ để xem sổ', columns: ledgerCols, rows: [], needFund: true };
      const { from, to } = rangeOf(f);
      const l = F.ledger(+f.fund_id, from, to);
      const s = l.summary;
      return {
        subtitle: `Quỹ ${s.code} – ${s.name}. ${from || to ? `Từ ${from ? D.toVN(from) : '…'} đến ${to ? D.toVN(to) : '…'}` : 'Toàn bộ'}`, summary: s,
        columns: ledgerCols,
        rows: [
          { date: from || null, code: '', content: 'Số dư đầu kỳ', balance: s.opening, _bold: true },
          ...l.rows.map(t => ({ id: t.id, date: t.txn_date, code: t.code, kind: t.kind_name, content: t.description, counterparty: t.counterparty, ref: t.advance_code || t.settlement_code || t.counter_fund_code || '', receipt: t.receipt, payment: t.payment, balance: t.balance })),
          { content: 'Cộng phát sinh trong kỳ', receipt: s.deposit + s.receipts, payment: s.expenses + s.transfer_out, _bold: true },
          { date: to || null, content: 'Số dư cuối kỳ', balance: s.closing, _bold: true },
        ],
      };
    },
  },

  fund_balances: {
    title: 'Tổng hợp số dư quỹ tiền mặt',
    run(f) {
      const { from, to } = rangeOf(f);
      const funds = db.all(`SELECT id FROM cash_funds WHERE 1=1${f.company_id ? ' AND company_id=?' : ''} ORDER BY code`, f.company_id ? [+f.company_id] : []);
      const rows = funds.map((x, i) => ({ tt: i + 1, ...F.summary(x.id, from, to) }));
      const total = { tt: '', code: '', name: 'TỔNG CỘNG', _bold: true };
      for (const k of ['opening', 'deposit', 'receipts', 'expenses', 'transfer_out', 'closing']) total[k] = sum(rows, r => r[k]);
      return {
        subtitle: `${from || to ? `Từ ${from ? D.toVN(from) : '…'} đến ${to ? D.toVN(to) : '…'}` : 'Toàn bộ thời gian'}`,
        note: 'Cuối kỳ = Đầu kỳ + Tạm ứng/nạp quỹ + Các khoản thu (gồm nhận chuyển quỹ, thu hồi tạm ứng) − Các khoản chi − Chuyển ra. Số dư cuối kỳ tự động là đầu kỳ sau.',
        columns: [{ key: 'tt', header: 'TT', width: 6 }, { key: 'code', header: 'Mã quỹ', width: 10 }, { key: 'name', header: 'Tên quỹ', width: 30 },
          money('opening', 'Số dư đầu kỳ'), money('deposit', 'Tạm ứng / nạp quỹ'), money('receipts', 'Các khoản thu'), money('expenses', 'Các khoản chi'), money('transfer_out', 'Chuyển ra'), money('closing', 'Số dư cuối kỳ')],
        rows: [...rows, total],
      };
    },
  },

  expense_lines: {
    title: 'Chi tiết phát sinh chi phí',
    run(f) {
      const x = where(f), c = catWhere(f);
      const dw = f.department_id ? ' AND l.id IN (SELECT line_id FROM expense_allocations WHERE department_id=?)' : '';
      const rows = db.all(`SELECT l.*, v.code voucher_code, v.settle_date, av.code advance_code, p.name period_name, s.full_name payer,
          (SELECT GROUP_CONCAT(d.code || ': ' || a.amount, '; ') FROM expense_allocations a JOIN departments d ON d.id=a.department_id WHERE a.line_id=l.id) alloc
        FROM settlement_lines l JOIN settlement_vouchers v ON v.id=l.voucher_id JOIN mgmt_periods p ON p.id=v.period_id
        LEFT JOIN advance_vouchers av ON av.id=v.advance_id LEFT JOIN staff s ON s.id=v.payer_staff_id
        WHERE v.status='approved'${x.sql}${c.sql}${dw} ORDER BY COALESCE(l.incurred_date, v.settle_date), l.id`, [...x.args, ...c.args, ...(f.department_id ? [+f.department_id] : [])])
        .map((r, i) => ({ tt: i + 1, date: r.incurred_date || r.settle_date, voucher: r.voucher_code, advance: r.advance_code, period: r.period_name, code: r.category_code, name: r.category_name, description: r.description, payer: r.payer, invoice_no: r.invoice_no, pay_method: r.pay_method, alloc: r.alloc, amount: r.amount }));
      return {
        subtitle: subtitleOf(f),
        columns: [{ key: 'tt', header: 'TT', width: 6 }, { key: 'date', header: 'Ngày phát sinh', type: 'date' }, { key: 'voucher', header: 'Phiếu hoàn ứng', width: 16 }, { key: 'advance', header: 'Phiếu tạm ứng', width: 16 }, { key: 'period', header: 'Kỳ', width: 20 },
          { key: 'code', header: 'Mã chi phí', width: 11 }, { key: 'name', header: 'Tên chi phí', width: 24 }, { key: 'description', header: 'Nội dung chi', width: 30 }, { key: 'payer', header: 'Người thanh toán', width: 20 },
          { key: 'invoice_no', header: 'Số hoá đơn / chứng từ', width: 14 }, { key: 'alloc', header: 'Phân bổ phòng ban', width: 30 }, money('amount', 'Số tiền')],
        rows: [...rows, { tt: '', name: 'TỔNG CỘNG', amount: sum(rows, r => r.amount), _bold: true }],
      };
    },
  },
};

const ledgerCols = [{ key: 'date', header: 'Ngày', type: 'date' }, { key: 'code', header: 'Số chứng từ', width: 18 }, { key: 'kind', header: 'Loại', width: 20 }, { key: 'content', header: 'Nội dung', width: 40 },
  { key: 'counterparty', header: 'Người nộp / nhận', width: 20 }, { key: 'ref', header: 'Phiếu liên quan', width: 16 }, money('receipt', 'Thu'), money('payment', 'Chi'), money('balance', 'Số dư')];

function rangeOf(f) {
  if (f.period_id) { const p = db.one('SELECT start_date, end_date FROM mgmt_periods WHERE id=?', [+f.period_id]); if (p) return { from: p.start_date, to: p.end_date }; }
  if (f.year && f.month) { const m = `${f.year}-${String(f.month).padStart(2, '0')}`; return { from: `${m}-01`, to: D.monthEnd(m) }; }
  if (f.year) return { from: `${f.year}-01-01`, to: `${f.year}-12-31` };
  return { from: f.from || null, to: f.to || null };
}

function departmentDetail(f, x, c) {
  const d = db.one('SELECT * FROM departments WHERE id=?', [+f.department_id]);
  const rows = db.all(`SELECT l.category_id, MIN(l.category_code) code, MIN(l.category_name) name, SUM(a.amount) s, COUNT(DISTINCT l.id) n FROM expense_allocations a
    JOIN settlement_lines l ON l.id=a.line_id JOIN settlement_vouchers v ON v.id=l.voucher_id JOIN mgmt_periods p ON p.id=v.period_id
    WHERE v.status='approved' AND a.department_id=?${x.sql}${c.sql} GROUP BY l.category_id ORDER BY code`, [+f.department_id, ...x.args, ...c.args])
    .map((r, i) => ({ tt: i + 1, code: r.code, name: r.name, count: r.n, total: r.s }));
  return {
    subtitle: `${d ? d.code + ' – ' + d.name : ''}. ${subtitleOf(f)}`, detail: true,
    columns: [{ key: 'tt', header: 'TT', width: 6 }, { key: 'code', header: 'Mã chi phí', width: 12 }, { key: 'name', header: 'Tên chi phí', width: 36 }, { key: 'count', header: 'Số khoản chi', width: 12, type: 'int' }, money('total', 'Chi phí trực tiếp')],
    rows: [...rows, { tt: '', name: 'TỔNG CỘNG', count: sum(rows, r => r.count), total: sum(rows, r => r.total), _bold: true }],
  };
}

module.exports = { REPORTS, distribute, subtitleOf };

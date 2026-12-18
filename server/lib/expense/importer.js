// NHẬP / XUẤT EXCEL DANH MỤC: mã chi phí, phòng ban, nhân sự văn phòng.
// Quy trình: tải mẫu → tải file lên → XEM TRƯỚC (mới / cập nhật / không đổi / trùng mã trong file / lỗi, chưa ghi CSDL)
// → Ghi chính thức (một giao dịch: lỗi bất ngờ thì không ghi dòng nào) → tải file kết quả.
// Khoá nhận diện = mã. Không xoá dữ liệu cũ; ô trống khi cập nhật = giữ nguyên giá trị cũ.
const ExcelJS = require('exceljs');
const db = require('../../db');
const D = require('../dates');
const C = require('./common');
const K = require('./catalogs');
const { BizError } = C;

const norm = s => String(s ?? '').normalize('NFC').replace(/\*/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
function cellText(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map(t => t.text).join('').trim();
    if (v.text !== undefined) return String(v.text).trim();
    if (v.result !== undefined) return cellText(v.result);
    return '';
  }
  return typeof v === 'number' ? v : String(v).trim();
}
function yesNo(v, yes, no) {
  const s = norm(v);
  if (!s) return undefined;
  if (yes.map(norm).includes(s) || ['1', 'x', 'có', 'co', 'true', 'yes'].includes(s)) return 1;
  if (no.map(norm).includes(s) || ['0', 'không', 'khong', 'false', 'no'].includes(s)) return 0;
  return null; // không hiểu
}
const byCode = (table, v) => (v ? db.one(`SELECT id FROM ${table} WHERE code=?`, [String(v).trim()]) : null);

// ---------- ĐỊNH NGHĨA TỪNG LOẠI ----------
const KINDS = {
  cost_categories: {
    title: 'Danh mục mã chi phí', sheet: 'Ma chi phi', table: 'cost_categories', save: K.saveCategory,
    columns: [
      { key: 'code', header: 'Mã chi phí', required: true, width: 14 },
      { key: 'name', header: 'Tên chi phí', required: true, width: 34 },
      { key: 'group', header: 'Nhóm chi phí', width: 22, hint: 'Mã hoặc tên nhóm (sheet "Nhom chi phi")' },
      { key: 'description', header: 'Mô tả/diễn giải', width: 40 },
      { key: 'unit', header: 'Đơn vị tính', width: 12 },
      { key: 'is_reserve', header: 'Chi phí dự phòng', width: 14, hint: 'x = là mã chi phí dự phòng' },
      { key: 'active', header: 'Trạng thái', width: 16, hint: 'Đang sử dụng / Ngừng sử dụng' },
    ],
    exportRows: () => db.all('SELECT c.*, g.code group_code FROM cost_categories c LEFT JOIN cost_groups g ON g.id=c.group_id ORDER BY c.code')
      .map(r => ({ code: r.code, name: r.name, group: r.group_code, description: r.description, unit: r.unit, is_reserve: r.is_reserve ? 'x' : '', active: r.active ? 'Đang sử dụng' : 'Ngừng sử dụng' })),
    convert(raw, msgs) {
      const d = { code: raw.code, name: raw.name || undefined, description: raw.description || undefined, unit: raw.unit || undefined };
      if (raw.group) {
        const g = db.one('SELECT id FROM cost_groups WHERE code=? OR name=?', [raw.group, raw.group]);
        if (!g) msgs.push({ level: 'error', text: `Nhóm chi phí "${raw.group}" không có trong danh mục nhóm.` }); else d.group_id = g.id;
      }
      const a = yesNo(raw.active, ['Đang sử dụng', 'Hoạt động'], ['Ngừng sử dụng', 'Ngừng']);
      if (a === null) msgs.push({ level: 'error', text: `Trạng thái "${raw.active}" không hợp lệ (Đang sử dụng / Ngừng sử dụng).` }); else if (a !== undefined) d.active = a;
      const r = yesNo(raw.is_reserve, ['Dự phòng'], []);
      if (r === null) msgs.push({ level: 'error', text: `Cột "Chi phí dự phòng" chỉ nhận x / Có / Không.` }); else if (r !== undefined) d.is_reserve = r;
      return d;
    },
  },
  departments: {
    title: 'Danh mục phòng ban', sheet: 'Phong ban', table: 'departments', save: K.saveDepartment,
    columns: [
      { key: 'code', header: 'Mã phòng ban', required: true, width: 14 },
      { key: 'name', header: 'Tên phòng ban', required: true, width: 34 },
      { key: 'company', header: 'Công ty trực thuộc', width: 14, hint: 'Mã công ty' },
      { key: 'manager', header: 'Người phụ trách', width: 16, hint: 'Mã nhân viên' },
      { key: 'is_common', header: 'Chi phí chung toàn công ty', width: 16, hint: 'x = dòng "chi phí chung", không phải phòng ban thật' },
      { key: 'active', header: 'Trạng thái', width: 16, hint: 'Hoạt động / Ngừng sử dụng' },
    ],
    exportRows: () => db.all('SELECT d.*, c.code company_code, s.code manager_code FROM departments d LEFT JOIN companies c ON c.id=d.company_id LEFT JOIN staff s ON s.id=d.manager_staff_id ORDER BY d.code')
      .map(r => ({ code: r.code, name: r.name, company: r.company_code, manager: r.manager_code, is_common: r.is_common ? 'x' : '', active: r.active ? 'Hoạt động' : 'Ngừng sử dụng' })),
    convert(raw, msgs) {
      const d = { code: raw.code, name: raw.name || undefined };
      if (raw.company) { const c = byCode('companies', raw.company); if (!c) msgs.push({ level: 'error', text: `Công ty "${raw.company}" không tồn tại.` }); else d.company_id = c.id; }
      if (raw.manager) { const s = byCode('staff', raw.manager); if (!s) msgs.push({ level: 'warning', text: `Người phụ trách "${raw.manager}" chưa có trong danh mục nhân sự – bỏ qua ô này.` }); else d.manager_staff_id = s.id; }
      const a = yesNo(raw.active, ['Hoạt động', 'Đang sử dụng'], ['Ngừng sử dụng', 'Ngừng hoạt động']);
      if (a === null) msgs.push({ level: 'error', text: `Trạng thái "${raw.active}" không hợp lệ.` }); else if (a !== undefined) d.active = a;
      const cm = yesNo(raw.is_common, [], []);
      if (cm === null) msgs.push({ level: 'error', text: 'Cột "Chi phí chung toàn công ty" chỉ nhận x / Có / Không.' }); else if (cm !== undefined) d.is_common = cm;
      return d;
    },
  },
  staff: {
    title: 'Danh mục nhân sự', sheet: 'Nhan su', table: 'staff', save: K.saveStaff,
    columns: [
      { key: 'code', header: 'Mã nhân viên', required: true, width: 14 },
      { key: 'full_name', header: 'Họ và tên', required: true, width: 26 },
      { key: 'company', header: 'Công ty', width: 12, hint: 'Mã công ty' },
      { key: 'department', header: 'Phòng ban', width: 14, hint: 'Mã phòng ban' },
      { key: 'title', header: 'Chức danh', width: 20 },
      { key: 'join_date', header: 'Ngày vào làm', width: 13, type: 'date', hint: 'dd/mm/yyyy' },
      { key: 'leave_date', header: 'Ngày nghỉ việc', width: 13, type: 'date', hint: 'dd/mm/yyyy (nếu có)' },
      { key: 'status', header: 'Trạng thái làm việc', width: 16, hint: 'Đang làm việc / Đã nghỉ việc' },
    ],
    exportRows: () => db.all('SELECT s.*, c.code company_code, d.code dept_code FROM staff s LEFT JOIN companies c ON c.id=s.company_id LEFT JOIN departments d ON d.id=s.department_id ORDER BY s.code')
      .map(r => ({ code: r.code, full_name: r.full_name, company: r.company_code, department: r.dept_code, title: r.title, join_date: r.join_date, leave_date: r.leave_date, status: K.STAFF_STATUS[r.status] })),
    convert(raw, msgs) {
      const d = { code: raw.code, full_name: raw.full_name || undefined, title: raw.title || undefined };
      if (raw.company) { const c = byCode('companies', raw.company); if (!c) msgs.push({ level: 'error', text: `Công ty "${raw.company}" không tồn tại.` }); else d.company_id = c.id; }
      if (raw.department) { const x = byCode('departments', raw.department); if (!x) msgs.push({ level: 'error', text: `Phòng ban "${raw.department}" không tồn tại.` }); else d.department_id = x.id; }
      for (const k of ['join_date', 'leave_date']) {
        if (raw[k] === '' || raw[k] === undefined) continue;
        const p = D.parseDate(raw[k]);
        if (!p.ok || !p.value) msgs.push({ level: 'error', text: `${k === 'join_date' ? 'Ngày vào làm' : 'Ngày nghỉ việc'} "${raw[k] instanceof Date ? raw[k].toISOString().slice(0, 10) : raw[k]}" không hợp lệ.` });
        else d[k] = p.value;
      }
      if (raw.status) {
        const s = norm(raw.status);
        if (['đang làm việc', 'dang lam viec', 'working'].includes(s)) d.status = 'working';
        else if (['đã nghỉ việc', 'da nghi viec', 'nghỉ việc', 'left'].includes(s)) d.status = 'left';
        else msgs.push({ level: 'error', text: `Trạng thái làm việc "${raw.status}" không hợp lệ.` });
      }
      if (d.leave_date && !d.status) d.status = 'left';
      return d;
    },
  },
};
const kindOf = k => { const x = KINDS[k]; if (!x) throw new BizError('Loại danh mục không hỗ trợ nhập Excel.', 404); return x; };

// ---------- MẪU + XUẤT ----------
async function workbook(kind, withData) {
  const K2 = kindOf(kind);
  const wb = new ExcelJS.Workbook(); wb.creator = 'VCCONS HCNS';
  const ws = wb.addWorksheet(K2.sheet, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = K2.columns.map(c => ({ header: c.header + (c.required ? ' *' : ''), key: c.key, width: c.width }));
  ws.getRow(1).eachCell(cell => { cell.font = { bold: true, color: { argb: 'FFFFFFFF' } }; cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F5FAD' } }; cell.alignment = { wrapText: true, vertical: 'middle' }; });
  ws.getRow(1).height = 30;
  if (withData) for (const r of K2.exportRows()) {
    const row = ws.addRow(K2.columns.map(c => (c.type === 'date' && r[c.key] ? new Date(r[c.key] + 'T00:00:00Z') : r[c.key] ?? null)));
    K2.columns.forEach((c, i) => { if (c.type === 'date') row.getCell(i + 1).numFmt = 'dd/mm/yyyy'; });
  }
  K2.columns.forEach((c, i) => { ws.getColumn(i + 1).numFmt = c.type === 'date' ? 'dd/mm/yyyy' : '@'; });
  const g = wb.addWorksheet('Huong dan');
  g.columns = [{ header: 'Cột', key: 'h', width: 28 }, { header: 'Bắt buộc', key: 'r', width: 10 }, { header: 'Ghi chú', key: 'n', width: 70 }];
  for (const c of K2.columns) g.addRow({ h: c.header, r: c.required ? 'Có' : '', n: c.hint || '' });
  g.addRow({});
  g.addRow({ h: 'Quy tắc', n: 'Mã là khoá nhận diện: mã chưa có → tạo mới; mã đã có → cập nhật các ô có giá trị (ô trống giữ nguyên). Không xoá dữ liệu cũ.' });
  g.getRow(1).font = { bold: true };
  // Sheet tham chiếu
  const ref = (name, rows, cols) => { const s = wb.addWorksheet(name); s.columns = cols; for (const r of rows) s.addRow(r); s.getRow(1).font = { bold: true }; };
  const cc = [{ header: 'Mã', key: 'code', width: 14 }, { header: 'Tên', key: 'name', width: 50 }];
  if (kind === 'cost_categories') ref('Nhom chi phi', db.all('SELECT code, name FROM cost_groups ORDER BY sort, code'), cc);
  if (kind !== 'cost_categories') ref('Cong ty', db.all('SELECT code, name FROM companies WHERE active=1 ORDER BY code'), cc);
  if (kind === 'staff') ref('Phong ban', db.all('SELECT code, name FROM departments WHERE active=1 ORDER BY code'), cc);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// ---------- XEM TRƯỚC ----------
async function preview(req, kind, buffer, fileName) {
  const K2 = kindOf(kind);
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buffer); } catch { throw new BizError('File không phải Excel .xlsx hợp lệ.'); }
  const ws = wb.getWorksheet(K2.sheet) || wb.worksheets[0];
  if (!ws) throw new BizError('File không có sheet dữ liệu.');
  // Dòng tiêu đề: dòng đầu tiên (trong 10 dòng) có đủ các cột bắt buộc
  let headerRow = 0; const colIdx = {};
  for (let r = 1; r <= Math.min(10, ws.rowCount) && !headerRow; r++) {
    const map = {};
    ws.getRow(r).eachCell((cell, c) => { const t = norm(cellText(cell.value)); for (const col of K2.columns) if (norm(col.header) === t) map[col.key] = c; });
    if (K2.columns.filter(c => c.required).every(c => map[c.key])) { headerRow = r; Object.assign(colIdx, map); }
  }
  if (!headerRow) throw new BizError(`Không tìm thấy dòng tiêu đề có đủ cột bắt buộc: ${K2.columns.filter(c => c.required).map(c => c.header).join(', ')}. Hãy dùng file mẫu.`);
  const rows = [], seen = new Map();
  for (let r = headerRow + 1; r <= ws.rowCount; r++) {
    const raw = {};
    for (const c of K2.columns) raw[c.key] = colIdx[c.key] ? cellText(ws.getRow(r).getCell(colIdx[c.key]).value) : '';
    if (K2.columns.every(c => raw[c.key] === '' || raw[c.key] === null)) continue;
    const msgs = [];
    let action, data = {};
    const code = String(raw.code || '').trim().toUpperCase();
    raw.code = code;
    try { if (!code) throw new BizError('Thiếu mã.'); K.normCode(code, 'danh mục'); } catch (e) { msgs.push({ level: 'error', text: e.message }); }
    if (!msgs.length && seen.has(code)) {
      action = 'dup';
      msgs.push({ level: 'warning', text: `Trùng mã ${code} với dòng ${seen.get(code)} trong file – dòng này bị bỏ qua.` });
    } else {
      if (code) seen.set(code, r);
      if (!msgs.length) data = K2.convert(raw, msgs);
      const cur = code ? db.one(`SELECT * FROM ${K2.table} WHERE code=?`, [code]) : null;
      const nameKey = kind === 'staff' ? 'full_name' : 'name';
      if (msgs.some(m => m.level === 'error')) action = 'error';
      else if (!cur) {
        if (!data[nameKey]) { msgs.push({ level: 'error', text: 'Mã mới phải có tên.' }); action = 'error'; } else action = 'new';
      } else {
        const changed = Object.entries(data).filter(([k, v]) => k !== 'code' && v !== undefined && String(v ?? '') !== String(cur[k] ?? ''));
        action = changed.length ? 'update' : 'unchanged';
        if (changed.length) msgs.push({ level: 'info', text: 'Cập nhật: ' + changed.map(([k, v]) => `${k}: "${cur[k] ?? ''}" → "${v ?? ''}"`).join('; ') });
        data.id = cur.id;
      }
    }
    const status = action === 'error' ? 'error' : msgs.some(m => m.level === 'warning') ? 'warning' : 'ok';
    rows.push({ row_no: r, raw, data, action, status, messages: msgs });
  }
  if (!rows.length) throw new BizError('File không có dòng dữ liệu.');
  const count = a => rows.filter(x => x.action === a).length;
  const summary = { total: rows.length, new: count('new'), update: count('update'), unchanged: count('unchanged'), dup: count('dup'), error: count('error') };
  const id = db.tx(() => {
    const bid = db.insert('import_batches', { file_name: fileName, sheet_name: `expense:${kind}`, mapping: JSON.stringify({ headerRow, colIdx }), options: '{}', status: 'preview', total: summary.total, valid: summary.new + summary.update, warnings: summary.dup, errors: summary.error, duplicates: summary.dup, summary: JSON.stringify(summary), created_by: req.user.id });
    for (const x of rows) db.insert('import_rows', { batch_id: bid, row_no: x.row_no, data: JSON.stringify(x.data), raw: JSON.stringify(x.raw), status: x.status, action: x.action, messages: JSON.stringify(x.messages) });
    return bid;
  });
  C.auditChange(req, 'EXPENSE_IMPORT_PREVIEW', 'import_batches', id, null, { kind, fileName, ...summary });
  return { batchId: id, summary, rows: rows.map(x => ({ row_no: x.row_no, action: x.action, status: x.status, code: x.raw.code, name: x.raw.name || x.raw.full_name, messages: x.messages })) };
}

function getBatch(kind, id) {
  const b = db.one('SELECT * FROM import_batches WHERE id=? AND sheet_name=?', [+id, `expense:${kind}`]);
  if (!b) throw new BizError('Không tìm thấy lượt nhập.', 404);
  return b;
}

// ---------- GHI CHÍNH THỨC ----------
function commit(req, kind, batchId) {
  const K2 = kindOf(kind);
  const b = getBatch(kind, batchId);
  if (b.status !== 'preview') throw new BizError('Lượt nhập đã được ghi hoặc đã huỷ.', 409);
  const stats = { created: 0, updated: 0, skipped: 0 };
  db.tx(() => {
    for (const r of db.all('SELECT * FROM import_rows WHERE batch_id=? ORDER BY row_no', [b.id])) {
      if (!['new', 'update'].includes(r.action)) { stats.skipped++; continue; }
      const { id, ...data } = JSON.parse(r.data);
      try {
        if (r.action === 'new') { const x = K2.save(req, null, data); db.run('UPDATE import_rows SET record_id=? WHERE id=?', [x.id, r.id]); stats.created++; }
        else { delete data.code; K2.save(req, id, { ...data, reason: 'Nhập Excel' }); stats.updated++; }
      } catch (e) {
        throw new BizError(`Dòng ${r.row_no}: ${e.message} – không ghi dòng nào, hãy sửa file và nhập lại.`, e.status || 400);
      }
    }
    db.update('import_batches', b.id, { status: 'committed', committed_at: C.now(), summary: JSON.stringify({ ...JSON.parse(b.summary || '{}'), stats }) });
  });
  C.auditChange(req, 'EXPENSE_IMPORT_COMMIT', 'import_batches', b.id, null, { kind, ...stats });
  return stats;
}

async function resultFile(kind, batchId) {
  const b = getBatch(kind, batchId);
  const K2 = kindOf(kind);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Ket qua');
  const AC = { new: 'Tạo mới', update: 'Cập nhật', unchanged: 'Không thay đổi', dup: 'Trùng mã trong file – bỏ qua', error: 'Lỗi – không nhập' };
  ws.columns = [{ header: 'Dòng Excel', key: 'row', width: 10 }, { header: 'Kết quả', key: 'ac', width: 26 }, ...K2.columns.map(c => ({ header: c.header, key: c.key, width: c.width })), { header: 'Thông báo', key: 'msg', width: 80 }];
  for (const r of db.all('SELECT * FROM import_rows WHERE batch_id=? ORDER BY row_no', [b.id])) {
    const raw = JSON.parse(r.raw || '{}');
    const row = ws.addRow({ row: r.row_no, ac: AC[r.action] || r.action, ...Object.fromEntries(K2.columns.map(c => [c.key, raw[c.key] instanceof Date ? raw[c.key] : typeof raw[c.key] === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(raw[c.key]) ? raw[c.key].slice(0, 10) : raw[c.key]])), msg: JSON.parse(r.messages || '[]').map(m => `[${m.level === 'error' ? 'LỖI' : m.level === 'warning' ? 'CẢNH BÁO' : 'TT'}] ${m.text}`).join('\n') });
    const fill = r.action === 'error' ? 'FFF8D0D0' : r.action === 'dup' ? 'FFFFF0C0' : r.action === 'new' ? 'FFD8F0D8' : r.action === 'update' ? 'FFD8E6F8' : null;
    if (fill) row.getCell('ac').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
    row.getCell('msg').alignment = { wrapText: true, vertical: 'top' };
  }
  ws.getRow(1).font = { bold: true };
  return Buffer.from(await wb.xlsx.writeBuffer());
}

module.exports = { KINDS, workbook, preview, commit, resultFile, getBatch };

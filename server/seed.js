// Dữ liệu khởi tạo: quyền, vai trò, công ty, cấu hình mặc định, danh mục nền phân hệ chi phí, tài khoản quản trị
const db = require('./db');
const { hashPassword } = require('./lib/security');

const PERMISSIONS = {
  // ---- Hệ thống ----
  'catalog.view': 'Xem danh mục công ty',
  'catalog.manage': 'Quản lý danh mục công ty',
  'user.manage': 'Quản lý tài khoản & phân quyền',
  'settings.manage': 'Quản lý cấu hình hệ thống',
  'audit.view': 'Xem nhật ký thao tác',
  'backup.run': 'Sao lưu dữ liệu',
  // ---- Phân hệ chi phí hành chính ----
  'expense.view': 'Chi phí HC: xem phiếu tạm ứng, hoàn ứng, đối chiếu, sổ quỹ',
  'expense.catalog': 'Chi phí HC: quản lý danh mục mã chi phí, phòng ban, nhân sự, quỹ, kỳ',
  'expense.create': 'Chi phí HC: lập / sửa phiếu tạm ứng, hoàn ứng, phân bổ phòng ban',
  'expense.check': 'Chi phí HC: kiểm tra, đối chiếu, điều chuyển / cân đối chi phí, chốt quyết toán',
  'expense.approve': 'Chi phí HC: duyệt / từ chối phiếu, duyệt kỳ',
  'expense.unlock': 'Chi phí HC: mở khoá phiếu / kỳ đã duyệt hoặc đã khoá, đóng kỳ khi còn tồn',
  'fund.manage': 'Chi phí HC: ghi sổ quỹ (nạp, chi, thu hồi, chi bổ sung, chuyển quỹ, điều chỉnh)',
  'expense.report': 'Chi phí HC: xem và xuất báo cáo chi phí, dashboard chi phí',
};

// Danh mục nền của phân hệ chi phí (cấu hình bắt buộc, không phải dữ liệu mẫu)
const COST_GROUPS = [['HC', 'Chi phí hành chính văn phòng', 1], ['TK', 'Chi phí tiếp khách, đối ngoại', 2], ['DP', 'Chi phí dự phòng', 99]];
const RESERVE_CATEGORY = { code: 'DP001', name: 'CHI PHÍ DỰ PHÒNG', group: 'DP', description: 'Dùng để cân đối, bù cho mã chi phí khác khi chi thực tế vượt tạm ứng' };
const COMMON_DEPARTMENT = { code: 'CHUNG', name: 'Chi phí chung toàn công ty' };

const ROLES = {
  admin: { name: 'Quản trị hệ thống', perms: Object.keys(PERMISSIONS) },
  hanhchinh: { name: 'Nhân viên Hành chính', perms: ['catalog.view', 'expense.view', 'expense.catalog', 'expense.create', 'fund.manage', 'expense.report'] },
  kiemtra: { name: 'Người kiểm tra chi phí', perms: ['catalog.view', 'expense.view', 'expense.check', 'expense.report'] },
  pheduyet: { name: 'Người phê duyệt chi phí', perms: ['catalog.view', 'expense.view', 'expense.approve', 'expense.unlock', 'expense.report'] },
  viewer: { name: 'Người xem báo cáo', perms: ['expense.report'] },
};

// Công ty trong nhóm (sửa / thêm trong Danh mục → Công ty)
const COMPANIES = [
  ['VCC', 'CÔNG TY CỔ PHẦN VCCONS'],
  ['HTG', 'CÔNG TY CỔ PHẦN ĐẦU TƯ VÀ XÂY DỰNG HẠ TẦNG HTG'],
  ['ALP', 'CÔNG TY CỔ PHẦN XÂY LẮP VÀ THƯƠNG MẠI ALPHA'],
  ['XLT', 'CÔNG TY CỔ PHẦN THƯƠNG MẠI VÀ DỊCH VỤ XLT'],
  ['GPN', 'CÔNG TY CỔ PHẦN GẠCH KHÔNG NUNG PHÚ NGHĨA'],
  ['TTPC', 'CÔNG TY CỔ PHẦN TTPC VIỆT NAM'],
];

const DEFAULT_SETTINGS = {
  // Chi phí hành chính – cách chia "Chi phí chung toàn công ty" cho phòng ban trong báo cáo:
  // none = không chia (hiện riêng dòng chi phí chung) | headcount = theo số nhân sự đang làm | direct = theo tỷ lệ chi phí trực tiếp
  expense_common_rule: 'none',
};

function seed({ adminPassword } = {}) {
  db.tx(() => {
    for (const [code, r] of Object.entries(ROLES)) {
      db.run('INSERT INTO roles(code,name) VALUES(?,?) ON CONFLICT(code) DO UPDATE SET name=excluded.name', [code, r.name]);
      // Chỉ gán quyền mặc định khi vai trò chưa có quyền nào (không ghi đè chỉnh sửa của quản trị)
      const has = db.one('SELECT COUNT(*) c FROM role_permissions WHERE role_code=?', [code]).c;
      if (!has) for (const p of r.perms) db.run('INSERT OR IGNORE INTO role_permissions VALUES(?,?)', [code, p]);
    }
    // Quản trị luôn có toàn bộ quyền
    for (const p of Object.keys(PERMISSIONS)) db.run('INSERT OR IGNORE INTO role_permissions VALUES(?,?)', ['admin', p]);
    for (const [code, name] of COMPANIES) db.run('INSERT OR IGNORE INTO companies(code,name) VALUES(?,?)', [code, name]);
    for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) db.run('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)', [k, JSON.stringify(v)]);
    for (const [code, name, sort] of COST_GROUPS) db.run('INSERT OR IGNORE INTO cost_groups(code,name,sort) VALUES(?,?,?)', [code, name, sort]);
    if (!db.one('SELECT 1 FROM cost_categories WHERE is_reserve=1 LIMIT 1')) {
      const g = db.one('SELECT id FROM cost_groups WHERE code=?', [RESERVE_CATEGORY.group]);
      db.run('INSERT OR IGNORE INTO cost_categories(code,name,group_id,description,is_reserve) VALUES(?,?,?,?,1)', [RESERVE_CATEGORY.code, RESERVE_CATEGORY.name, g?.id, RESERVE_CATEGORY.description]);
    }
    if (!db.one('SELECT 1 FROM departments WHERE is_common=1 LIMIT 1')) {
      db.run('INSERT OR IGNORE INTO departments(code,name,is_common) VALUES(?,?,1)', [COMMON_DEPARTMENT.code, COMMON_DEPARTMENT.name]);
    }
    if (!db.one("SELECT id FROM users WHERE role_code='admin' LIMIT 1")) {
      const pw = adminPassword || process.env.ADMIN_PASSWORD || 'Admin@123';
      db.insert('users', { username: 'admin', full_name: 'Quản trị hệ thống', password_hash: hashPassword(pw), role_code: 'admin', must_change_password: 1 });
      console.log('[KHỞI TẠO] Tài khoản quản trị: admin / ' + (adminPassword || process.env.ADMIN_PASSWORD ? '(mật khẩu đã cấu hình)' : 'Admin@123') + ' – bắt buộc đổi mật khẩu khi đăng nhập lần đầu.');
    }
  });
}

module.exports = { seed, PERMISSIONS, ROLES };

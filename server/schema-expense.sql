-- =====================================================================
-- PHÂN HỆ HÀNH CHÍNH – GIAI ĐOẠN 1: QUẢN LÝ CHI PHÍ HÀNH CHÍNH (SQLite)
-- Nạp sau schema.sql (phần lõi: companies, users, roles, audit_logs, import_batches, sequences, settings).
-- Nguyên tắc:
--  * Tiền lưu INTEGER (đồng, không số lẻ) – không dùng số thực.
--  * Dữ liệu gốc (phiếu, dòng, giao dịch quỹ, điều chuyển) không bị ghi đè: huỷ = đổi trạng thái + lý do.
--  * Số tổng hợp (tổng phiếu, số dư quỹ, đối chiếu) tính từ dữ liệu gốc; bảng expense_reconciliations chỉ lưu
--    ảnh chụp lúc chốt để tra cứu, không dùng làm nguồn tính.
--  * Mã chi phí / tên chi phí được chép vào dòng phiếu (snapshot) để đổi danh mục không làm đổi lịch sử.
-- =====================================================================

-- ---------- PHÒNG BAN ----------
CREATE TABLE IF NOT EXISTS departments (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  company_id INTEGER REFERENCES companies(id),
  manager_staff_id INTEGER,                      -- người phụ trách (staff.id)
  is_common INTEGER NOT NULL DEFAULT 0,          -- 1 = "Chi phí chung toàn công ty" (không phải phòng ban thật)
  active INTEGER NOT NULL DEFAULT 1,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), created_by INTEGER,
  updated_at TEXT, updated_by INTEGER
);

-- ---------- NHÂN SỰ VĂN PHÒNG (dữ liệu nền cho phân bổ chi phí; nền tảng module hồ sơ nhân sự sau này) ----------
CREATE TABLE IF NOT EXISTS staff (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,      -- Mã nhân viên – khoá nhận diện duy nhất
  full_name TEXT NOT NULL,
  company_id INTEGER REFERENCES companies(id),
  department_id INTEGER REFERENCES departments(id), -- phòng ban HIỆN TẠI (lịch sử: staff_department_history)
  title TEXT,                                    -- chức danh
  join_date TEXT,
  leave_date TEXT,
  status TEXT NOT NULL DEFAULT 'working',        -- working | left
  phone TEXT, email TEXT,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), created_by INTEGER,
  updated_at TEXT, updated_by INTEGER
);
CREATE INDEX IF NOT EXISTS ix_staff_dept ON staff(department_id);

-- Lịch sử công ty / phòng ban / chức danh: báo cáo kỳ trước không bị sai khi nhân sự chuyển phòng
CREATE TABLE IF NOT EXISTS staff_department_history (
  id INTEGER PRIMARY KEY,
  staff_id INTEGER NOT NULL REFERENCES staff(id),
  company_id INTEGER REFERENCES companies(id),
  department_id INTEGER REFERENCES departments(id),
  title TEXT,
  from_date TEXT,
  to_date TEXT,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), created_by INTEGER
);
CREATE INDEX IF NOT EXISTS ix_sdh_staff ON staff_department_history(staff_id);

-- ---------- DANH MỤC CHI PHÍ ----------
CREATE TABLE IF NOT EXISTS cost_groups (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS cost_categories (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  group_id INTEGER REFERENCES cost_groups(id),
  description TEXT,
  unit TEXT,
  is_reserve INTEGER NOT NULL DEFAULT 0,         -- 1 = CHI PHÍ DỰ PHÒNG (dùng để cân đối)
  active INTEGER NOT NULL DEFAULT 1,             -- 0 = ngừng sử dụng (không xoá, lịch sử giữ nguyên)
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), created_by INTEGER,
  updated_at TEXT, updated_by INTEGER
);

-- ---------- KỲ QUẢN LÝ ----------
CREATE TABLE IF NOT EXISTS mgmt_periods (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,      -- VD 2026-09-K1
  year INTEGER NOT NULL,
  month INTEGER NOT NULL,
  seq INTEGER NOT NULL DEFAULT 1,                -- kỳ thứ mấy trong tháng (không giới hạn 2)
  name TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',           -- open (Đang lập) | pending (Chờ duyệt) | approved (Đã duyệt) | locked (Đã khoá)
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), created_by INTEGER,
  approved_by INTEGER, approved_at TEXT,
  locked_by INTEGER, locked_at TEXT, lock_reason TEXT,
  CHECK (start_date <= end_date)
);
CREATE INDEX IF NOT EXISTS ix_period_dates ON mgmt_periods(start_date, end_date);

-- ---------- QUỸ TIỀN MẶT ----------
CREATE TABLE IF NOT EXISTS cash_funds (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  company_id INTEGER REFERENCES companies(id),
  keeper_staff_id INTEGER REFERENCES staff(id),
  opening_balance INTEGER NOT NULL DEFAULT 0,    -- số dư ban đầu khi đưa quỹ vào phần mềm
  opening_date TEXT NOT NULL,                    -- ngày của số dư ban đầu; giao dịch phải từ ngày này
  active INTEGER NOT NULL DEFAULT 1,
  note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), created_by INTEGER,
  updated_at TEXT, updated_by INTEGER
);

-- ---------- PHIẾU TẠM ỨNG ----------
CREATE TABLE IF NOT EXISTS advance_vouchers (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  period_id INTEGER NOT NULL REFERENCES mgmt_periods(id),
  requester_staff_id INTEGER REFERENCES staff(id),
  receiver_staff_id INTEGER REFERENCES staff(id),
  voucher_date TEXT NOT NULL,
  pay_request_date TEXT,
  content TEXT,
  status TEXT NOT NULL DEFAULT 'draft',          -- draft | pending | approved | paid | settling | settled | cancelled
  fund_id INTEGER REFERENCES cash_funds(id),     -- quỹ đã xuất tiền tạm ứng (NULL = chuyển khoản / nguồn khác)
  pay_method TEXT,                               -- fund | bank
  paid_date TEXT,
  note TEXT,
  copied_from_id INTEGER REFERENCES advance_vouchers(id),
  cancel_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), created_by INTEGER,
  updated_at TEXT, updated_by INTEGER,
  checked_by INTEGER, checked_at TEXT,
  approved_by INTEGER, approved_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_adv_period ON advance_vouchers(period_id, company_id);

CREATE TABLE IF NOT EXISTS advance_lines (
  id INTEGER PRIMARY KEY,
  voucher_id INTEGER NOT NULL REFERENCES advance_vouchers(id),
  line_no INTEGER NOT NULL,
  category_id INTEGER NOT NULL REFERENCES cost_categories(id),
  category_code TEXT NOT NULL,                   -- snapshot
  category_name TEXT NOT NULL,                   -- snapshot
  amount INTEGER NOT NULL CHECK (amount > 0),
  description TEXT,
  note TEXT
);
CREATE INDEX IF NOT EXISTS ix_advl_voucher ON advance_lines(voucher_id);
CREATE INDEX IF NOT EXISTS ix_advl_cat ON advance_lines(category_id);

-- ---------- PHIẾU HOÀN ỨNG ----------
CREATE TABLE IF NOT EXISTS settlement_vouchers (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  period_id INTEGER NOT NULL REFERENCES mgmt_periods(id),
  advance_id INTEGER REFERENCES advance_vouchers(id), -- NULL = chi phí không qua tạm ứng
  payer_staff_id INTEGER REFERENCES staff(id),
  settle_date TEXT NOT NULL,
  content TEXT,
  status TEXT NOT NULL DEFAULT 'draft',          -- draft | pending | approved | cancelled
  reimburse_txn_id INTEGER,                      -- giao dịch quỹ trả lại người thanh toán (dòng 'personal')
  note TEXT,
  cancel_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), created_by INTEGER,
  updated_at TEXT, updated_by INTEGER,
  checked_by INTEGER, checked_at TEXT,
  approved_by INTEGER, approved_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_stl_period ON settlement_vouchers(period_id, company_id);
CREATE INDEX IF NOT EXISTS ix_stl_adv ON settlement_vouchers(advance_id);

CREATE TABLE IF NOT EXISTS settlement_lines (
  id INTEGER PRIMARY KEY,
  voucher_id INTEGER NOT NULL REFERENCES settlement_vouchers(id),
  line_no INTEGER NOT NULL,
  category_id INTEGER NOT NULL REFERENCES cost_categories(id),
  category_code TEXT NOT NULL,
  category_name TEXT NOT NULL,
  advance_line_id INTEGER REFERENCES advance_lines(id), -- dòng tạm ứng tương ứng (NULL = phát sinh ngoài tạm ứng)
  description TEXT,
  amount INTEGER NOT NULL CHECK (amount > 0),
  incurred_date TEXT,
  pay_method TEXT NOT NULL DEFAULT 'advance',    -- advance (từ tiền tạm ứng) | fund (quỹ chi thẳng) | bank | personal (người thanh toán tự chi, chờ hoàn lại)
  fund_id INTEGER REFERENCES cash_funds(id),     -- bắt buộc khi pay_method = fund
  invoice_no TEXT,
  staff_id INTEGER REFERENCES staff(id),         -- nhân sự liên quan
  note TEXT
);
CREATE INDEX IF NOT EXISTS ix_stll_voucher ON settlement_lines(voucher_id);
CREATE INDEX IF NOT EXISTS ix_stll_cat ON settlement_lines(category_id);

-- Phân bổ chi phí của một dòng hoàn ứng cho một hoặc nhiều phòng ban. Tổng = số tiền dòng (kiểm tra khi lưu).
CREATE TABLE IF NOT EXISTS expense_allocations (
  id INTEGER PRIMARY KEY,
  line_id INTEGER NOT NULL REFERENCES settlement_lines(id),
  department_id INTEGER NOT NULL REFERENCES departments(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  percent_bp INTEGER,                            -- tỷ lệ nhập theo phần trăm (×100: 3333 = 33,33%), chỉ để hiển thị
  note TEXT
);
CREATE INDEX IF NOT EXISTS ix_alloc_line ON expense_allocations(line_id);
CREATE INDEX IF NOT EXISTS ix_alloc_dept ON expense_allocations(department_id);

-- ---------- ĐIỀU CHUYỂN / BÙ TRỪ GIỮA CÁC MÃ CHI PHÍ (không phải dòng tiền) ----------
CREATE TABLE IF NOT EXISTS reconciliation_transfers (
  id INTEGER PRIMARY KEY,
  advance_id INTEGER NOT NULL REFERENCES advance_vouchers(id),
  period_id INTEGER NOT NULL REFERENCES mgmt_periods(id),
  from_category_id INTEGER NOT NULL REFERENCES cost_categories(id),
  to_category_id INTEGER NOT NULL REFERENCES cost_categories(id),
  amount INTEGER NOT NULL CHECK (amount > 0),
  source TEXT NOT NULL,                          -- normal (phần dư mã thường) | reserve (chi phí dự phòng)
  reason TEXT NOT NULL,
  auto INTEGER NOT NULL DEFAULT 0,               -- 1 = tạo bằng "Cân đối tự động"
  status TEXT NOT NULL DEFAULT 'active',         -- active | cancelled
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), created_by INTEGER,
  cancelled_at TEXT, cancelled_by INTEGER, cancel_reason TEXT,
  CHECK (from_category_id <> to_category_id)
);
CREATE INDEX IF NOT EXISTS ix_rtf_adv ON reconciliation_transfers(advance_id);

-- Ảnh chụp kết quả quyết toán một phiếu tạm ứng tại thời điểm chốt (dữ liệu tổng hợp – không phải nguồn tính)
CREATE TABLE IF NOT EXISTS expense_reconciliations (
  id INTEGER PRIMARY KEY,
  advance_id INTEGER NOT NULL REFERENCES advance_vouchers(id),
  period_id INTEGER NOT NULL REFERENCES mgmt_periods(id),
  total_advance INTEGER NOT NULL,
  total_actual INTEGER NOT NULL,
  total_transfer INTEGER NOT NULL,
  reserve_used INTEGER NOT NULL,
  surplus INTEGER NOT NULL,                      -- còn thừa sau cân đối (≥ 0)
  uncovered INTEGER NOT NULL,                    -- vượt chưa được cấp bù (≥ 0)
  cash_balance INTEGER NOT NULL,                 -- >0: người nhận tạm ứng phải hoàn trả; <0: công ty phải chi bổ sung
  snapshot TEXT,                                 -- JSON bảng đối chiếu
  status TEXT NOT NULL DEFAULT 'closed',         -- closed | reopened
  closed_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), closed_by INTEGER,
  reopened_at TEXT, reopened_by INTEGER, reopen_reason TEXT
);
CREATE INDEX IF NOT EXISTS ix_rec_adv ON expense_reconciliations(advance_id);

-- ---------- SỔ QUỸ ----------
CREATE TABLE IF NOT EXISTS cash_fund_txns (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,      -- PT-/PC-<quỹ>-<năm>-<số>
  fund_id INTEGER NOT NULL REFERENCES cash_funds(id),
  txn_date TEXT NOT NULL,
  period_id INTEGER REFERENCES mgmt_periods(id), -- kỳ chứa ngày giao dịch (nếu có)
  kind TEXT NOT NULL,                            -- deposit | receipt | expense | advance_out | advance_return | advance_topup | reimburse | adjust_in | adjust_out | transfer_in | transfer_out
  direction INTEGER NOT NULL CHECK (direction IN (1, -1)), -- 1 = thu (vào quỹ), -1 = chi (ra khỏi quỹ)
  amount INTEGER NOT NULL CHECK (amount > 0),
  description TEXT,
  advance_id INTEGER REFERENCES advance_vouchers(id),
  settlement_id INTEGER REFERENCES settlement_vouchers(id),
  settlement_line_id INTEGER REFERENCES settlement_lines(id),
  counter_fund_id INTEGER REFERENCES cash_funds(id),
  transfer_group TEXT,                           -- hai vế chuyển quỹ dùng chung mã nhóm
  counterparty TEXT,                             -- người nộp / người nhận
  status TEXT NOT NULL DEFAULT 'active',         -- active | cancelled
  cancel_reason TEXT, cancelled_at TEXT, cancelled_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')), created_by INTEGER
);
CREATE INDEX IF NOT EXISTS ix_cft_fund ON cash_fund_txns(fund_id, txn_date);
CREATE INDEX IF NOT EXISTS ix_cft_adv ON cash_fund_txns(advance_id);
CREATE INDEX IF NOT EXISTS ix_cft_stl ON cash_fund_txns(settlement_id);
-- Một dòng hoàn ứng chi thẳng từ quỹ chỉ có tối đa MỘT giao dịch quỹ còn hiệu lực (chống ghi trùng dòng tiền)
CREATE UNIQUE INDEX IF NOT EXISTS ux_cft_line ON cash_fund_txns(settlement_line_id) WHERE status = 'active' AND settlement_line_id IS NOT NULL;
-- Một phiếu tạm ứng chỉ xuất quỹ MỘT lần
CREATE UNIQUE INDEX IF NOT EXISTS ux_cft_adv_out ON cash_fund_txns(advance_id) WHERE status = 'active' AND kind = 'advance_out';

-- ---------- LỊCH SỬ PHÊ DUYỆT (dùng chung cho mọi loại phiếu / kỳ) ----------
CREATE TABLE IF NOT EXISTS approval_history (
  id INTEGER PRIMARY KEY,
  entity TEXT NOT NULL,                          -- advance | settlement | period | reconciliation | fund_txn
  entity_id INTEGER NOT NULL,
  action TEXT NOT NULL,                          -- create | submit | check | approve | reject | pay | unpay | unlock | cancel | close | reopen | lock
  from_status TEXT, to_status TEXT,
  note TEXT,
  user_id INTEGER, username TEXT,
  at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS ix_apph_entity ON approval_history(entity, entity_id);

-- ---------- FILE ĐÍNH KÈM (chứng từ) – lưu mã hoá như tài liệu nhân sự ----------
CREATE TABLE IF NOT EXISTS attachments (
  id INTEGER PRIMARY KEY,
  entity TEXT NOT NULL,                          -- settlement | settlement_line | advance | fund_txn
  entity_id INTEGER NOT NULL,
  file_name TEXT NOT NULL,
  stored_name TEXT NOT NULL,
  mime TEXT, size INTEGER, sha256 TEXT,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'valid',          -- valid | deleted
  uploaded_by INTEGER,
  uploaded_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS ix_att_entity ON attachments(entity, entity_id);

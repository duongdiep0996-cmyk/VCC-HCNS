-- =====================================================================
-- CSDL PHẦN MỀM HÀNH CHÍNH – NHÂN SỰ NỘI BỘ VCCONS (SQLite) – PHẦN LÕI
-- Dùng chung cho mọi phân hệ: công ty, tài khoản, vai trò, quyền, phiên, nhật ký, nhập Excel, cấu hình.
-- Mỗi phân hệ có file schema riêng nạp sau file này (schema-expense.sql: chi phí hành chính).
-- Nguyên tắc: không ghi đè lịch sử; mọi thay đổi ghi nhật ký.
-- =====================================================================
PRAGMA foreign_keys = ON;

-- ---------- DANH MỤC CÔNG TY ----------
CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  short_name TEXT,
  tax_code TEXT,
  address TEXT,
  representative TEXT,
  rep_title TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

-- Bộ đếm cấp mã tự tăng (số phiếu, mã chứng từ...)
CREATE TABLE IF NOT EXISTS sequences (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);

-- ---------- TÀI KHOẢN, VAI TRÒ, QUYỀN ----------
CREATE TABLE IF NOT EXISTS roles (
  code TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT
);
CREATE TABLE IF NOT EXISTS role_permissions (
  role_code TEXT NOT NULL REFERENCES roles(code),
  permission TEXT NOT NULL,
  PRIMARY KEY (role_code, permission)
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role_code TEXT NOT NULL REFERENCES roles(code),
  active INTEGER NOT NULL DEFAULT 1,
  must_change_password INTEGER NOT NULL DEFAULT 1,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
-- Quyền bổ sung / thu hồi riêng cho từng tài khoản
CREATE TABLE IF NOT EXISTS user_permissions (
  user_id INTEGER NOT NULL REFERENCES users(id),
  permission TEXT NOT NULL,
  allow INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (user_id, permission)
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  expires_at TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT
);

-- ---------- NHẬT KÝ THAO TÁC ----------
CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY,
  user_id INTEGER,
  username TEXT,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id TEXT,
  detail TEXT,
  ip TEXT,
  at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);
CREATE INDEX IF NOT EXISTS ix_audit_at ON audit_logs(at);

-- ---------- NHẬP EXCEL (lô xem trước → ghi) ----------
CREATE TABLE IF NOT EXISTS import_batches (
  id INTEGER PRIMARY KEY,
  file_name TEXT,
  sheet_name TEXT,                               -- '<phân hệ>:<loại>', ví dụ expense:cost_categories
  mapping TEXT,                                  -- JSON ánh xạ cột
  options TEXT,
  status TEXT NOT NULL DEFAULT 'preview',        -- preview | committed | cancelled
  total INTEGER, valid INTEGER, warnings INTEGER, errors INTEGER, duplicates INTEGER,
  summary TEXT,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  committed_at TEXT
);
CREATE TABLE IF NOT EXISTS import_rows (
  id INTEGER PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES import_batches(id),
  row_no INTEGER,
  data TEXT,                                     -- JSON dữ liệu đã chuẩn hoá
  raw TEXT,                                      -- JSON dữ liệu gốc
  status TEXT,                                   -- ok | warning | error
  action TEXT,                                   -- new | update | skip | error
  messages TEXT,                                 -- JSON danh sách thông báo
  record_id INTEGER                              -- id bản ghi đã tạo khi ghi
);
CREATE INDEX IF NOT EXISTS ix_ir_batch ON import_rows(batch_id);

-- ---------- CẤU HÌNH ----------
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

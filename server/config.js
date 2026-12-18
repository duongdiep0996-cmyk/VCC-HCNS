// Cấu hình hệ thống - đọc từ file .env (nếu có) và biến môi trường
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');

function loadEnv() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}
loadEnv();

const DATA_DIR = path.resolve(ROOT, process.env.DATA_DIR || 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

// Khoá mã hoá tài liệu (AES-256). Nếu chưa cấu hình, tự sinh và lưu vào data/.secret-key
// QUAN TRỌNG: sao lưu khoá này tách biệt với dữ liệu. Mất khoá = không mở được chứng từ đính kèm và bản sao lưu.
function getMasterKey() {
  if (process.env.MASTER_KEY) {
    const k = Buffer.from(process.env.MASTER_KEY, 'base64');
    if (k.length !== 32) throw new Error('MASTER_KEY phải là 32 byte dạng base64');
    return k;
  }
  const keyFile = path.join(DATA_DIR, '.secret-key');
  if (!fs.existsSync(keyFile)) {
    fs.writeFileSync(keyFile, crypto.randomBytes(32).toString('base64'), { mode: 0o600 });
    console.warn('[CẢNH BÁO] Đã tự sinh khoá mã hoá tại', keyFile, '- hãy sao lưu khoá này ở nơi an toàn.');
  }
  return Buffer.from(fs.readFileSync(keyFile, 'utf8').trim(), 'base64');
}

module.exports = {
  ROOT,
  DATA_DIR,
  DB_FILE: path.join(DATA_DIR, 'vccons-hcns.db'),
  UPLOAD_DIR: path.join(DATA_DIR, 'uploads'),
  BACKUP_DIR: process.env.BACKUP_DIR ? path.resolve(ROOT, process.env.BACKUP_DIR) : path.join(DATA_DIR, 'backups'),
  PORT: parseInt(process.env.PORT || '3200', 10),
  HOST: process.env.HOST || '0.0.0.0',
  // Địa chỉ công khai (ví dụ https://hcns.doanphuthai.com) – chỉ để in khi khởi động và kiểm tra cấu hình HTTPS
  PUBLIC_URL: (process.env.PUBLIC_URL || '').replace(/\/+$/, ''),
  SESSION_HOURS: parseInt(process.env.SESSION_HOURS || '10', 10),
  COOKIE_SECURE: process.env.COOKIE_SECURE === '1',      // bật =1 khi chạy HTTPS
  // Chạy sau proxy (Cloudflare Tunnel, Caddy, Nginx) để lấy đúng IP người dùng từ X-Forwarded-For:
  //   loopback = chỉ tin proxy chạy trên CHÍNH máy này (cloudflared cùng máy – khuyến nghị); 1 = tin 1 lớp proxy bất kỳ
  TRUST_PROXY: process.env.TRUST_PROXY === 'loopback' ? 'loopback' : process.env.TRUST_PROXY === '1' ? 1 : false,
  BACKUP_HOUR: parseInt(process.env.BACKUP_HOUR || '2', 10), // giờ sao lưu tự động hằng ngày
  BACKUP_KEEP_DAYS: parseInt(process.env.BACKUP_KEEP_DAYS || '30', 10),
  // bản sao thứ 2 của các bản sao lưu (ví dụ thư mục OneDrive) – để trống thì không dùng
  BACKUP_MIRROR_DIR: process.env.BACKUP_MIRROR_DIR ? path.resolve(ROOT, process.env.BACKUP_MIRROR_DIR) : '',
  BACKUP_MIRROR_KEEP_DAYS: parseInt(process.env.BACKUP_MIRROR_KEEP_DAYS || '7', 10),
  MAX_UPLOAD_MB: parseInt(process.env.MAX_UPLOAD_MB || '15', 10),
  MASTER_KEY: getMasterKey(),
};

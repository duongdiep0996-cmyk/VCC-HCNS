// Đặt lại mật khẩu tài khoản quản trị (khi quên mật khẩu). Chạy trên máy chủ:
//   node scripts/reset-admin.js MatKhauMoi123
const db = require('../server/db');
const { seed } = require('../server/seed');
const { hashPassword, passwordPolicy } = require('../server/lib/security');
const pw = process.argv[2];
if (!pw) { console.log('Cách dùng: node scripts/reset-admin.js <mật khẩu mới>'); process.exit(1); }
const err = passwordPolicy(pw); if (err) { console.log(err); process.exit(1); }
db.open(); seed();
const u = db.one("SELECT id FROM users WHERE username='admin'");
db.run('UPDATE users SET password_hash=?, active=1, failed_attempts=0, locked_until=NULL, must_change_password=1 WHERE id=?', [hashPassword(pw), u.id]);
db.run('DELETE FROM sessions WHERE user_id=?', [u.id]);
db.run("INSERT INTO audit_logs(action, entity, entity_id, detail) VALUES('RESET_ADMIN','user',?, 'Đặt lại mật khẩu admin bằng dòng lệnh')", [String(u.id)]);
console.log('Đã đặt lại mật khẩu cho tài khoản admin. Lần đăng nhập tới sẽ phải đổi mật khẩu.');

// KIỂM THỬ CHẠY SAU CLOUDFLARE TUNNEL (HTTPS + proxy cùng máy) – chạy: npm test
// Giả lập cấu hình .env khi đưa lên Internet: COOKIE_SECURE=1, TRUST_PROXY=loopback. CSDL tạm.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'vhr-proxy-'));
process.env.DATA_DIR = TMP;
process.env.BACKUP_DIR = path.join(TMP, 'backups');
process.env.BACKUP_MIRROR_DIR = '';
process.env.ADMIN_PASSWORD = 'Khoitao123';
process.env.COOKIE_SECURE = '1';
process.env.TRUST_PROXY = 'loopback';
const { createApp } = require('../server/index');
const db = require('../server/db');

let server, base;
const post = (url, body, headers = {}) =>
  fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'vhr', ...headers }, body: JSON.stringify(body) });

test.before(async () => {
  const app = createApp();
  await new Promise(r => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server?.close(); try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {} });

test('HTTPS: cookie phiên có cờ Secure, có HSTS và upgrade-insecure-requests', async () => {
  const r = await post('/api/auth/login', { username: 'admin', password: 'Khoitao123' });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('set-cookie'), /;\s*Secure/i);
  assert.match(r.headers.get('set-cookie'), /HttpOnly/i);
  assert.match(r.headers.get('strict-transport-security') || '', /max-age=\d+/);
  assert.match(r.headers.get('content-security-policy') || '', /upgrade-insecure-requests/);
});

test('TRUST_PROXY=loopback: lấy IP người dùng từ X-Forwarded-For do cloudflared (cùng máy) gửi', async () => {
  await post('/api/auth/login', { username: 'khong-co', password: 'sai' }, { 'X-Forwarded-For': '203.0.113.45' });
  const row = db.one("SELECT ip FROM audit_logs WHERE action='LOGIN_FAIL' ORDER BY id DESC LIMIT 1");
  assert.equal(row.ip, '203.0.113.45');
});

test('Giới hạn đăng nhập sai tính theo IP thật: người này bị chặn không làm khoá người khác', async () => {
  let last;
  for (let i = 0; i < 21; i++) last = await post('/api/auth/login', { username: 'khong-co', password: 'sai' }, { 'X-Forwarded-For': '198.51.100.7' });
  assert.equal(last.status, 429, 'IP nhập sai quá 20 lần trong 15 phút phải bị chặn tạm');
  const other = await post('/api/auth/login', { username: 'khong-co', password: 'sai' }, { 'X-Forwarded-For': '198.51.100.8' });
  assert.equal(other.status, 401, 'IP khác vẫn được thử (chỉ báo sai mật khẩu)');
});

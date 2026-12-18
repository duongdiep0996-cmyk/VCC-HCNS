// KIỂM THỬ PHÂN TRANG API – chạy: npm test
// Dùng CSDL tạm (thư mục riêng), không ảnh hưởng dữ liệu thật.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'hcns-page-'));
process.env.DATA_DIR = TMP;
process.env.BACKUP_DIR = path.join(TMP, 'backups');
process.env.BACKUP_MIRROR_DIR = path.join(TMP, 'mirror');
process.env.ADMIN_PASSWORD = 'Khoitao123';
const { createApp } = require('../server/index');

let server, base, cookie = '';
async function A(method, url, body) {
  const headers = { 'X-Requested-With': 'vhr' };
  if (cookie) headers.Cookie = cookie;
  let payload;
  if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch(base + url, { method, headers, body: payload });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  return { status: r.status, body: (r.headers.get('content-type') || '').includes('json') ? await r.json() : null };
}

test.before(async () => {
  const app = createApp();
  await new Promise(r => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
  await A('POST', '/api/auth/login', { username: 'admin', password: 'Khoitao123' });
  await A('POST', '/api/auth/change-password', { oldPassword: 'Khoitao123', newPassword: 'MatKhau2026' });
});
test.after(() => { server?.close(); try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {} });

test('Danh mục công ty: có page/size thì phân trang, không có thì giữ dạng mảng; thêm / sửa', async () => {
  const arr = (await A('GET', '/api/catalog/companies')).body;
  assert.ok(Array.isArray(arr)); assert.equal(arr.length, 6);
  const pg = (await A('GET', '/api/catalog/companies?page=1&size=4')).body;
  assert.equal(pg.total, 6); assert.equal(pg.totalPages, 2); assert.equal(pg.rows.length, 4);
  const q = (await A('GET', '/api/catalog/companies?page=1&size=10&q=htg')).body;
  assert.equal(q.total, 1); assert.equal(q.rows[0].code, 'HTG');
  const c = await A('POST', '/api/catalog/companies', { code: 'thu', name: 'Công ty Thử' });
  assert.equal(c.status, 200);
  assert.equal((await A('POST', '/api/catalog/companies', { code: 'THU', name: 'Trùng' })).status, 409);
  assert.equal((await A('PATCH', `/api/catalog/companies/${c.body.id}`, { name: '' })).status, 400);
  assert.equal((await A('PATCH', `/api/catalog/companies/${c.body.id}`, { short_name: 'Thử' })).status, 200);
});

test('Tài khoản, nhật ký: phân trang; vai trò không tồn tại bị từ chối', async () => {
  const users = (await A('GET', '/api/admin/users?page=1&size=10')).body;
  assert.equal(users.total, 1); assert.equal(users.rows[0].username, 'admin');
  const audit = (await A('GET', '/api/admin/audit?page=1&size=2')).body;
  assert.equal(audit.size, 2); assert.equal(audit.rows.length, 2); assert.ok(audit.totalPages >= 2);
  const bad = await A('POST', '/api/admin/users', { username: 'nguoithu', full_name: 'Người Thử', role_code: 'khongco', password: 'TamThoi2026' });
  assert.equal(bad.status, 400);
});

test('Không còn API của phần mềm hồ sơ công nhân', async () => {
  for (const url of ['/api/employees', '/api/dashboard', '/api/reports', '/api/contracts', '/api/catalog/projects']) {
    assert.equal((await A('GET', url)).status, 404, url);
  }
});

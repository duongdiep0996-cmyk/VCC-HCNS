// KIỂM THỬ PHỤC VỤ GIAO DIỆN (React, frontend/dist) – chạy: npm test
// Cần bản build đã commit ở frontend/dist. Dùng CSDL tạm, không ảnh hưởng dữ liệu thật.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'hcns-ui-'));
process.env.DATA_DIR = TMP;
process.env.BACKUP_DIR = path.join(TMP, 'backups');
process.env.BACKUP_MIRROR_DIR = '';
process.env.ADMIN_PASSWORD = 'Khoitao123';
const { createApp } = require('../server/index');

const DIST = path.join(__dirname, '..', 'frontend', 'dist');
let server, base;
const get = (url) => fetch(base + url, { redirect: 'manual' });

test.before(async () => {
  const app = createApp();
  await new Promise(r => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { server?.close(); try { fs.rmSync(TMP, { recursive: true, force: true }); } catch {} });

test('Có bản build giao diện', () => {
  assert.ok(fs.existsSync(path.join(DIST, 'index.html')), 'thiếu frontend/dist/index.html – chạy: cd frontend && npm run build');
});

test('Trang gốc và mọi đường dẫn của router trả index.html (không cache)', async () => {
  const html = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');
  for (const url of ['/', '/expense', '/expense/advances/5', '/admin/users', '/login']) {
    const r = await get(url);
    assert.equal(r.status, 200, url);
    assert.match(r.headers.get('content-type'), /text\/html/, url);
    assert.match(r.headers.get('cache-control') || '', /no-cache/, url);
    assert.equal(await r.text(), html, url);
  }
});

test('File tĩnh: assets cache lâu, thiếu file thì 404 (không trả nhầm index.html); icon, manifest', async () => {
  const asset = fs.readdirSync(path.join(DIST, 'assets')).find(f => f.endsWith('.js'));
  let r = await get('/assets/' + asset);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('cache-control') || '', /max-age=2592000/);
  assert.match(r.headers.get('content-type'), /javascript/);
  r = await get('/assets/khong-co-file-nay.js');
  assert.equal(r.status, 404);
  for (const [url, type] of [['/img/icon.svg', /svg/], ['/manifest.webmanifest', /manifest|json/]]) {
    r = await get(url);
    assert.equal(r.status, 200, url);
    assert.match(r.headers.get('content-type') || '', type, url);
  }
});

test('API không bị router giao diện nuốt mất', async () => {
  let r = await get('/api/khong-co');
  assert.equal(r.status, 401); // chưa đăng nhập: chặn trước khi tìm API
  r = await get('/api/auth/me');
  assert.match(r.headers.get('content-type') || '', /json/);
});

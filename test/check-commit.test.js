// KIỂM THỬ QUY TẮC COMMIT (scripts/check-commit.js – git hook pre-commit) – chạy: npm test
const test = require('node:test');
const assert = require('node:assert/strict');
const { checkFiles } = require('../scripts/check-commit');

const errs = (files) => checkFiles(files).errors;

test('Chặn dữ liệu thật và bí mật theo đường dẫn', () => {
  for (const p of ['.env', 'server/.env', '.env.production', 'data/vccons-hcns.db', 'data/uploads/a.bin', 'data-test/x', 'backup/vccons-hcns.db-wal',
    'data/.secret-key', 'certs/server.pem', '.cloudflared/abc.json', 'DATA NHAN CONG.xlsx', 'tools/node/node.exe', 'frontend/node_modules/x/index.js',
    'server.log', 'frontend/tsconfig.tsbuildinfo', '.claude/settings.local.json', 'frontend/public/__test-import.xlsx']) {
    assert.ok(errs([{ path: p }]).length > 0, `phải chặn ${p}`);
  }
  for (const p of ['.env.example', 'server/index.js', 'docs/02-CAI-DAT-VA-TRIEN-KHAI.md', 'test/expense.test.js', 'frontend/dist/index.html']) {
    assert.deepEqual(errs([{ path: p }]), [], `không chặn ${p}`);
  }
});

test('Chặn bí mật trong nội dung thêm mới (khoá, token Cloudflare / GitHub, đường dẫn tạm của AI)', () => {
  const key = 'A'.repeat(43) + '=';
  assert.ok(errs([{ path: 'README.md', added: `+MASTER_KEY=${key}` }]).length);
  assert.ok(errs([{ path: 'docs/x.md', added: '+cloudflared.exe service install eyJhIjoi' + 'x'.repeat(60) }]).length);
  assert.ok(errs([{ path: 'a.js', added: '+const t = "ghp_' + 'a'.repeat(36) + '"' }]).length);
  assert.ok(errs([{ path: 'a.key.txt', added: '+-----BEGIN RSA PRIVATE KEY-----' }]).length);
  assert.ok(errs([{ path: '.claude/launch.json', added: '+"C:\\\\Users\\\\ADMINI~1\\\\AppData\\\\Local\\\\Temp\\\\claude\\\\x\\\\ui.js"' }]).length);
  // Ví dụ trong tài liệu không phải bí mật
  assert.deepEqual(errs([{ path: 'docs/06.md', added: '+MASTER_KEY=<chuỗi vừa tạo>\n+cloudflared.exe service install <TOKEN>' }]), []);
});

test('Sửa giao diện phải commit kèm frontend/dist', () => {
  assert.ok(errs([{ path: 'frontend/src/pages/EmployeesPage.tsx' }]).some((e) => /frontend\/dist/.test(e)));
  assert.ok(errs([{ path: 'frontend/public/js/ocr.js' }]).length);
  assert.deepEqual(errs([{ path: 'frontend/src/pages/EmployeesPage.tsx' }, { path: 'frontend/dist/index.html' }]), []);
  assert.deepEqual(errs([{ path: 'server/routes/expense.js' }, { path: 'docs/05-GIAO-DIEN.md' }]), []);
});

test('Chặn file lớn (trừ bản build), nhắc cập nhật tài liệu khi sửa API', () => {
  assert.ok(errs([{ path: 'scan.pdf', size: 8 * 1024 * 1024 }]).length);
  assert.deepEqual(errs([{ path: 'frontend/dist/assets/index.js', size: 8 * 1024 * 1024 }]), []);
  assert.equal(checkFiles([{ path: 'server/routes/reports.js' }]).warnings.length, 1);
  assert.equal(checkFiles([{ path: 'server/routes/reports.js' }, { path: 'docs/04-KIEM-THU.md' }]).warnings.length, 0);
});
